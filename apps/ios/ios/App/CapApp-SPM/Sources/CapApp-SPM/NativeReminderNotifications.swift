import AssistantCore
import CryptoKit
import Foundation
import Security
import UIKit
import UserNotifications

/// App-owned category and durable custody are available before the web view launches.
public final class NativeReminderNotifications: NSObject, UNUserNotificationCenterDelegate {
    public static let shared = NativeReminderNotifications()
    static let category = "LIFESTREAM_REMINDER_V1"
    static let acknowledge = "LIFESTREAM_REMINDER_ACK"
    static let dismiss = "LIFESTREAM_REMINDER_DISMISS"
    private let center = UNUserNotificationCenter.current()
    private let service = "org.lifestream.assistant.reminders.v1"
    private var foregroundHints: [ReminderScope:Set<String>] = [:]
    private var token: Data?
    var deviceToken: Data? { token }
    var backgroundWork: (@MainActor (ReminderScope, Date) async -> Bool)?
    var wake: (() -> Void)?
    var currentScope: (() -> ReminderScope?)?

    public func start() {
        center.delegate = self
        let action = UNNotificationAction(identifier: Self.acknowledge, title: "Acknowledge", options: [.authenticationRequired])
        let dismiss = UNNotificationAction(identifier: Self.dismiss, title: "Dismiss", options: [.authenticationRequired])
        let category = UNNotificationCategory(identifier: Self.category, actions: [action, dismiss], intentIdentifiers: [], options: [.customDismissAction])
        center.getNotificationCategories { [center] old in
            center.setNotificationCategories(Set(old.filter { $0.identifier != Self.category }).union([category]))
        }
    }
    public func registered(_ value: Data) { token = value; wake?() }
    public func registrationFailed() { token = nil; wake?() }
    public func handleRemote(_ info: [AnyHashable: Any], completion: @escaping (Bool) -> Void) {
        guard let (kind,key) = ReminderOccurrence.push(info) else { completion(false); return }
        wake?()
        if kind == .resolved, let state = try? ledger(), let scope = state.remoteOwner(for:key) {
            reconcileIfAwake(scope,completion:completion)
        } else { completion(false) }
    }
    private func reconcileIfAwake(_ scope: ReminderScope, completion: @escaping (Bool) -> Void) {
        guard let work = backgroundWork else { completion(false); return }
        Task { @MainActor in
            guard UIApplication.shared.applicationState != .active else { completion(false); return }
            var finished = false
            func finish(_ changed: Bool) { if !finished { finished = true; completion(changed) } }
            let deadline = Date().addingTimeInterval(18)
            let timeout = Task { @MainActor in
                try? await Task.sleep(nanoseconds:18_000_000_000)
                if !Task.isCancelled { finish(false) }
            }
            let changed = await work(scope,deadline)
            timeout.cancel()
            finish(changed)
        }
    }
    public func handle(_ response: UNNotificationResponse, completion: @escaping () -> Void = {}) {
        guard response.notification.request.content.categoryIdentifier == Self.category,
              let (kind, key) = managed(response.notification.request), kind == .reminder,
              [Self.acknowledge, Self.dismiss, UNNotificationDismissActionIdentifier].contains(response.actionIdentifier) else { wake?(); completion(); return }
        var bound: ReminderScope?
        do {
            try change { ledger in
                if response.notification.request.trigger is UNPushNotificationTrigger {
                    bound = try ledger.dismissRemote(key)
                } else if let local = response.notification.request.content.userInfo["localScope"] as? String {
                    bound = ledger.partitions.keys.first { self.tag($0) == local }
                    if let bound { try ledger.dismiss(key, scope:bound) }
                }
            }
        } catch { completion(); return }
        wake?()
        if let bound { reconcileIfAwake(bound) { _ in completion() } } else { completion() }
    }
    public func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {
        DispatchQueue.main.async { self.handle(response, completion:completionHandler) }
    }
    public func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        DispatchQueue.main.async {
            guard let (kind,key) = self.managed(notification.request), kind == .reminder,
                  let scope = self.currentScope?(), let ledger = try? self.ledger() else {
                self.wake?(); completionHandler([]); return
            }
            let remote = notification.request.trigger is UNPushNotificationTrigger
            let part = ledger.partitions[scope]
            if remote && ledger.registeredScope == scope && ledger.remoteOwner(for:key) == scope && part?.active.contains(key) != true {
                // APS arrived before the foreground poll. After that poll, present only
                // confirmed active keys even when another renderer holds the card lease.
                self.foregroundHints[scope,default:[]].insert(key)
            }
            guard self.belongs(notification.request, to:scope, ledger:ledger),
                  part?.active.contains(key) == true, part?.pendingDismiss.contains(key) != true,
                  !remote || (part?.presentedRemote.contains(key) != true && part?.issued.contains(key) != true) else {
                self.wake?(); completionHandler([]); return
            }
            if remote { try? self.change { $0.partitions[scope,default:.init()].presentedRemote.insert(key) } }
            self.wake?(); completionHandler([.banner,.list,.sound])
        }
    }
    var environment: String? {
        guard let env = Bundle.main.object(forInfoDictionaryKey: "LifestreamReminderAPNSEnvironment") as? String,
              ["sandbox","production"].contains(env) else { return nil }
        return env
    }
    func settings() async -> String {
        switch (await center.notificationSettings()).authorizationStatus {
        case .authorized: return "authorized"
        case .provisional: return "provisional"
        case .ephemeral: return "ephemeral"
        case .denied: return "denied"
        case .notDetermined: return "notDetermined"
        @unknown default: return "unavailable"
        }
    }
    func ask() async throws -> Bool { try await center.requestAuthorization(options: [.alert,.sound]) }
    func registerForPush() { if environment != nil { UIApplication.shared.registerForRemoteNotifications() } }
    private func query(_ name: String) -> [String: Any] {
        [kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:service,kSecAttrAccount as String:name,kSecAttrSynchronizable as String:false]
    }
    private func read(_ name: String) throws -> Data? {
        var q = query(name); q[kSecReturnData as String] = true
        var out: CFTypeRef?
        let code = SecItemCopyMatching(q as CFDictionary, &out)
        if code == errSecItemNotFound { return nil }
        guard code == errSecSuccess, let data = out as? Data else { throw ReminderFailure.unavailable }
        return data
    }
    private func insert(_ name: String, _ data: Data) -> OSStatus {
        var q = query(name)
        q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        q[kSecValueData as String] = data
        return SecItemAdd(q as CFDictionary,nil)
    }
    func clientID() throws -> UUID {
        if let bytes = try read("client") {
            guard let id = UUID(uuidString: String(decoding:bytes,as:UTF8.self)) else { throw ReminderFailure.invalid }
            return id
        }
        let id = UUID(), result = insert("client", Data(id.uuidString.lowercased().utf8))
        if result == errSecDuplicateItem { return try clientID() }
        guard result == errSecSuccess else { throw ReminderFailure.unavailable }
        return id
    }
    func ledger() throws -> ReminderLedger {
        guard let data = try read("ledger") else { return ReminderLedger() }
        return try JSONDecoder().decode(ReminderLedger.self,from:data)
    }
    // All callers serialize read/modify/write on main, including cold notification responses.
    func change(_ edit: (inout ReminderLedger) throws -> Void) throws {
        var value = try ledger()
        let before = value
        try edit(&value)
        guard value != before else { return }
        let data = try JSONEncoder().encode(value)
        let result = SecItemUpdate(query("ledger") as CFDictionary,[kSecValueData as String:data] as CFDictionary)
        guard result == errSecSuccess || (result == errSecItemNotFound && insert("ledger",data) == errSecSuccess) else { throw ReminderFailure.unavailable }
    }
    private func tag(_ scope: ReminderScope) -> String {
        let bytes = [scope.origin, scope.owner.uuidString, scope.endpoint.uuidString, scope.assistant.uuidString].joined(separator:"\n")
        return SHA256.hash(data:Data(bytes.utf8)).map { String(format:"%02x",$0) }.joined()
    }
    private func managed(_ request: UNNotificationRequest) -> (ReminderOccurrence.Kind,String)? {
        let info = request.content.userInfo
        guard let payload = ReminderOccurrence.push(info) else { return nil }
        if request.trigger is UNPushNotificationTrigger { return payload }
        guard request.identifier.hasPrefix("lifestream.reminder."), info["localScope"] is String else { return nil }
        return payload
    }
    private func belongs(_ request: UNNotificationRequest, to scope: ReminderScope, ledger: ReminderLedger) -> Bool {
        if request.trigger is UNPushNotificationTrigger, let (_,key) = managed(request) { return ledger.remoteOwner(for:key) == scope }
        return request.content.userInfo["localScope"] as? String == tag(scope)
    }
    @MainActor func reconcile(_ snapshot: ReminderSnapshot, scope: ReminderScope, localFallback: Bool, previous: ReminderLedger, allowHints: Bool = true, current: @MainActor () -> Bool) async throws {
        let delivered = await center.deliveredNotifications().map(\.request)
        let pending = await center.pendingNotificationRequests()
        guard current() else { throw ReminderFailure.stale }
        let ledger = try ledger()
        func entries(_ requests: [UNNotificationRequest]) -> [ReminderCleanup.Entry] {
            requests.compactMap { request in
                guard let (_,key) = managed(request) else { return nil }
                let owned = belongs(request,to:scope,ledger:ledger) || belongs(request,to:scope,ledger:previous)
                return .init(identifier:request.identifier,key:key,owned:owned)
            }
        }
        let cleanup = ReminderCleanup(snapshot:snapshot,delivered:entries(delivered),pending:entries(pending))
        if !cleanup.deliveredIDs.isEmpty { center.removeDeliveredNotifications(withIdentifiers:cleanup.deliveredIDs) }
        if !cleanup.pendingIDs.isEmpty { center.removePendingNotificationRequests(withIdentifiers:cleanup.pendingIDs) }
        let existing = cleanup.existingKeys
        try change { $0.partitions[scope,default:.init()].retiring.formIntersection(existing) }
        let hints = allowHints && ledger.enabled(for:scope) ? (foregroundHints.removeValue(forKey:scope) ?? []).intersection(snapshot.activeKeys) : []
        let localKeys = localFallback ? Set(snapshot.cards.filter { !$0.delivered }.map(\.key)) : []
        for key in hints.union(localKeys).subtracting(existing) {
            guard current() else { throw ReminderFailure.stale }
            let state = try self.ledger().partitions[scope]
            guard state?.issued.contains(key) != true && state?.pendingDismiss.contains(key) != true && state?.presentedRemote.contains(key) != true else { continue }
            let tag = tag(scope), content = UNMutableNotificationContent()
            content.title = "Lifestream reminder"; content.body = "Open Lifestream to review your reminder."
            content.categoryIdentifier = Self.category; content.sound = .default
            content.userInfo = ["lifestream":["version":1,"kind":"reminder","key":key],"localScope":tag]
            let request = UNNotificationRequest(identifier:"lifestream.reminder."+tag+"."+key,content:content,trigger:nil)
            try await center.add(request)
            guard current() else {
                // Only withdraw this exact app-owned request. A later scope's
                // notifications may already be present on this installation.
                center.removePendingNotificationRequests(withIdentifiers:[request.identifier])
                center.removeDeliveredNotifications(withIdentifiers:[request.identifier])
                throw ReminderFailure.stale
            }
            try change { $0.partitions[scope,default:.init()].issued.insert(key) }
        }
    }
}
