import AssistantCore
import Foundation

/// Native transport owns auth, cookies and CSRF. The page supplies only the currently selected
/// assistant and logical endpoint. The endpoint is independently checked against the server.
@MainActor final class NativeReminderClient {
    private let notifications = NativeReminderNotifications.shared
    private let transport: NativeTransport
    private let allowed: () -> Bool
    private(set) var scope: ReminderScope?
    private var generation = 0
    private var admitted = false
    private var occupied = false
    private let topic: String?
    private var lastCards = Set<String>()
    private var lastRegistered: (ReminderScope, Data, String, String)?
    private var provider = "unknown"
    private var registerAfter = Date.distantPast
    private var nextStatus = Date.distantPast
    var wake: (() -> Void)?
    init(transport: NativeTransport, topic: String? = Bundle.main.bundleIdentifier, allowed: @escaping () -> Bool) {
        self.transport = transport; self.topic = topic; self.allowed = allowed
        notifications.backgroundWork = { [weak self] scope,deadline in
            guard let self else { return false }
            return await self.background(scope,deadline:deadline)
        }
        notifications.wake = { [weak self] in self?.wake?() }
        notifications.currentScope = { [weak self] in self?.validScope() }
    }
    func invalidate() {
        generation += 1; admitted = false; scope = nil; lastCards.removeAll(); lastRegistered = nil; registerAfter = .distantPast; nextStatus = .distantPast; provider = "unknown"
    }
    private func validScope() -> ReminderScope? {
        guard admitted, let scope, allowed(), transport.effectiveIsSelf, let owner = transport.currentEffectiveOwner,
              UUID(uuidString:owner.principal) == scope.owner, transport.endpoint?.absoluteString == scope.origin else { return nil }
        return scope
    }
    private func read(_ path: String, body: [String:Any]? = nil) async throws -> ReminderHTTPReply {
        let payload = try body.map { String(decoding:try JSONSerialization.data(withJSONObject:$0),as:UTF8.self) }
        return try await withCheckedThrowingContinuation { continuation in
            transport.request(path, method:body == nil ? "GET" : "POST", body:payload, internalReminder:true, maxBytes:2*1024*1024) { result in
                continuation.resume(with:result.map { ReminderHTTPReply($0.1.statusCode,$0.0) })
            }
        }
    }
    private func requireEndpoint(_ endpoint: UUID) async throws {
        let reply = try await read("/api/runtime/v1/session-context")
        guard reply.status == 200, let json = try JSONSerialization.jsonObject(with:reply.data) as? [String:Any],
              json["ended"] as? Bool == false, let value = json["endpoint"] as? [String:Any],
              value["privacyClass"] as? String == "personal", value["ownership"] as? String == "personal",
              value["endpointClass"] as? String == "personalCompanion",
              UUID(uuidString:value["endpointId"] as? String ?? "") == endpoint else { throw ReminderFailure.stale }
    }
    // An OS-granted execution window may use an already authenticated transport only.
    // It never signs a user in, consumes private surface text, schedules an alert or receipts a render.
    private func background(_ scope: ReminderScope, deadline: Date) async -> Bool {
        guard !occupied, let user = transport.currentEffectiveOwner, let session = UUID(uuidString:user.session) else { return false }
        let epoch = transport.epoch, ticket = generation
        func current() -> Bool {
            epoch == transport.epoch && ticket == generation && Date() < deadline && transport.effectiveIsSelf &&
                transport.endpoint?.absoluteString == scope.origin && transport.currentEffectiveOwner?.session == user.session &&
                UUID(uuidString:transport.currentEffectiveOwner?.principal ?? "") == scope.owner
        }
        guard current() else { return false }
        occupied = true
        defer { occupied = false }
        do {
            guard try await read("/api/auth/v1/user-context").status == 200, current() else { return false }
            try await requireEndpoint(scope.endpoint)
            guard current() else { return false }
            let response = try await read("/api/runtime/v1/audience/personal-session")
            var access = PersonalSessionAccess()
            guard current(), access.observe(status:response.status,data:response.data,ticket:access.generation,
                    expectedPrincipal:scope.owner.uuidString.lowercased(),expectedSession:session.uuidString.lowercased()),
                  access.policy == "personalApp", transport.personalAppPendingState().state == "none" else { return false }
            let api = ReminderAPI(assistant:scope.assistant,client:try notifications.clientID()) { [self] path,body in
                guard current() else { throw ReminderFailure.stale }
                let result = try await read(path,body:body)
                guard current() else { throw ReminderFailure.stale }
                return result
            }
            let before = try notifications.ledger()
            var snapshot = try await api.display()
            try notifications.change { $0.reconcile(snapshot,scope:scope) }
            if let key = try notifications.ledger().partitions[scope]?.pendingDismiss.sorted().first, snapshot.activeKeys.contains(key) {
                snapshot = try await api.display(.dismiss(key))
                try notifications.change { $0.reconcile(snapshot,scope:scope) }
            }
            try await notifications.reconcile(snapshot,scope:scope,localFallback:false,previous:before,allowHints:false,current:current)
            return current()
        } catch { return false }
    }
    func update(assistant: UUID, endpoint: UUID, operation: String, key: String?) async throws -> [String:Any] {
        guard !occupied, allowed(), transport.effectiveIsSelf, let identity = transport.currentEffectiveOwner,
              let principal = UUID(uuidString:identity.principal), let origin = transport.endpoint?.absoluteString else { throw ReminderFailure.unavailable }
        let desired = ReminderScope(origin:origin, owner:principal, endpoint:endpoint, assistant:assistant)
        if scope != desired { invalidate(); scope = desired }
        let ticket = generation, epoch = transport.epoch
        func current() -> Bool {
            ticket == generation && epoch == transport.epoch && validScope() == desired && transport.currentEffectiveOwner?.session == identity.session
        }
        occupied = true
        defer { occupied = false }
        // User intentions survive an offline endpoint check. A fresh successful self-bound
        // snapshot must authorize every discharge. Web actions require a previously leased card.
        if operation == "dismiss" {
            guard let key, lastCards.contains(key) else { throw ReminderFailure.invalid }
            try notifications.change { try $0.dismiss(key,scope:desired) }
        }
        if ["disable","revoke"].contains(operation) {
            try notifications.change { ledger in
                ledger.partitions[desired,default:.init()].revokePending = true
                if operation == "disable" { ledger.enable(false,for:desired) }
            }
        }
        do { try await requireEndpoint(endpoint) } catch {
            if ticket == generation { admitted = false }
            throw error
        }
        guard ticket == generation else { throw ReminderFailure.stale }
        admitted = true
        guard current() else { throw ReminderFailure.stale }
        let api = ReminderAPI(assistant:assistant,client:try notifications.clientID()) { [self] path, body in
            guard current() else { throw ReminderFailure.stale }
            let reply = try await read(path,body:body)
            guard current() else { throw ReminderFailure.stale }
            return reply
        }
        var permission = await notifications.settings()
        guard current() else { throw ReminderFailure.stale }
        if operation == "enable" {
            if permission == "notDetermined" { _ = try await notifications.ask(); permission = await notifications.settings() }
            guard current() else { throw ReminderFailure.stale }
            if ["authorized","provisional","ephemeral"].contains(permission) {
                try notifications.change { $0.enable(true,for:desired) }
            }
        }
        let allowedOS = ["authorized","provisional","ephemeral"].contains(permission)
        let state = try notifications.ledger()
        let enabled = state.enabled(for:desired)
        var revokeOutstanding = state.partitions[desired]?.revokePending == true || (!allowedOS && state.registeredScope == desired)
        if revokeOutstanding {
            do {
                let result = try await api.device(.unregister)
                provider = result.provider.rawValue
                lastRegistered = nil; registerAfter = .distantPast; nextStatus = .distantPast
                try notifications.change { ledger in
                    ledger.partitions[desired,default:.init()].revokePending = false
                    if ledger.registeredScope == desired { ledger.setRegistration(nil) }
                }
                revokeOutstanding = false
            } catch {
                guard current() else { throw ReminderFailure.stale }
                provider = "unavailable"
                try notifications.change { $0.partitions[desired,default:.init()].revokePending = true }
            }
            if operation == "revoke" || operation == "disable" {
                guard !revokeOutstanding else { throw ReminderFailure.unavailable }
                return ["permission":permission,"enabled":false,"provider":provider]
            }
        }
        var pushReady = false
        if enabled && allowedOS && !revokeOutstanding, let environment = notifications.environment, let topic {
            if notifications.deviceToken == nil && Date() >= registerAfter {
                registerAfter = Date().addingTimeInterval(60); notifications.registerForPush()
            }
            if let token = notifications.deviceToken {
                let registered = lastRegistered
                if registered?.0 != desired || registered?.1 != token || registered?.2 != environment || registered?.3 != topic || Date() >= nextStatus {
                    do {
                        let unchanged = registered?.0 == desired && registered?.1 == token && registered?.2 == environment && registered?.3 == topic
                        var result = try await api.device(unchanged ? nil : .register(token:token,environment:environment,topic:topic))
                        if unchanged && !result.registered { result = try await api.device(.register(token:token,environment:environment,topic:topic)) }
                        nextStatus = Date().addingTimeInterval(60)
                        provider = result.provider.rawValue
                        try notifications.change { ledger in
                            if let prior = ledger.registeredScope, prior != desired {
                                ledger.partitions[prior,default:.init()].revokePending = true
                            }
                            ledger.setRegistration(desired)
                        }
                        lastRegistered = (desired,token,environment,topic)
                    } catch { guard current() else { throw ReminderFailure.stale }; provider = "unavailable" }
                }
                pushReady = lastRegistered?.0 == desired && lastRegistered?.1 == token && lastRegistered?.2 == environment &&
                    lastRegistered?.3 == topic && provider == "configured" &&
                    notifications.deviceToken == token && notifications.environment == environment
            }
        }
        var snapshot: ReminderSnapshot
        if operation == "shown" {
            guard let key, lastCards.contains(key) else { throw ReminderFailure.invalid }
            snapshot = try await api.display(.shown(key))
        } else { snapshot = try await api.display() }
        func accept(_ value: ReminderSnapshot) throws {
            guard current() else { throw ReminderFailure.stale }
            try notifications.change { $0.reconcile(value,scope:desired) }
        }
        try accept(snapshot)
        for pending in (try notifications.ledger().partitions[desired]?.pendingDismiss ?? []).sorted().prefix(32) where snapshot.activeKeys.contains(pending) {
            snapshot = try await api.display(.dismiss(pending))
            try accept(snapshot)
        }
        // A registration result may refer to a token retired while display
        // or dismissal was in flight. Recheck before both fallback and publication.
        func stillRegistered() -> Bool {
            guard let saved = lastRegistered else { return false }
            return saved.0 == desired && saved.1 == notifications.deviceToken &&
                saved.2 == notifications.environment && saved.3 == topic
        }
        pushReady = pushReady && stillRegistered()
        try await notifications.reconcile(snapshot,scope:desired,localFallback:enabled && allowedOS && !pushReady,previous:state,current:current)
        guard current() else { throw ReminderFailure.stale }
        pushReady = pushReady && stillRegistered()
        lastCards.formIntersection(snapshot.activeKeys)
        lastCards.formUnion(snapshot.cards.map(\.key))
        let pending = try notifications.ledger().partitions[desired]?.pendingDismiss ?? []
        return ["activeKeys":Array(snapshot.activeKeys), "cards":snapshot.cards.filter{!pending.contains($0.key)}.map{["key":$0.key,"delivered":$0.delivered] as [String:Any]},
                "permission":permission, "enabled":enabled, "provider":provider, "pushReady":pushReady]
    }
}
