// SPDX-License-Identifier: Apache-2.0
#if os(iOS)
import Foundation
import AssistantCore
import HealthKit
import UIKit

/// Process-owned. The bundled bridge supplies the selected Assistant, never the
/// authenticated principal, device binding, destination or enrollment.
final class NativeHealthPreference {
    private unowned let transport: NativeTransport
    private weak var source: NativeCalendarSourceOwner?
    private let journal: HealthIntentJournal
    private struct Identity: Equatable {
        let origin: String, owner: UUID, session: UUID, endpoint: UUID, assistants: Set<UUID>, epoch: Int
        let expires: Date?
        let policy: String, contextReference: String
    }
    private var identity: Identity?
    private var contextJob: UUID?
    private var nextContextRead = Date.distantPast
    private var retries: [HealthIntentScope: DispatchWorkItem] = [:]
    private var feed: (HealthIntentScope, HealthPreferenceReceipt.Source)?
    private var recentlyConfirmed: [HealthIntentScope: HealthPreferenceReceipt] = [:]
    private var reasons: [HealthIntentScope: String] = [:]
    private var explicitPrompt: (HealthIntentScope, Int)?
    private var probe: UUID?
    private var authorizationChecked = false
    private var protected: Bool { UIApplication.shared.isProtectedDataAvailable }
    static let changed = Notification.Name("LifestreamHealthSharingIntentChanged")
    init(transport: NativeTransport, source: NativeCalendarSourceOwner, file: URL) {
        self.transport = transport; self.source = source; self.journal = HealthIntentJournal(directory: file)
        source.managesHealthIntent = true
        source.managedProblem = { [weak self] plan, blocked in
            guard let self, let (scope,descriptor) = self.feed, self.authorized(scope),
                  descriptor.enrollment == plan.enrollment, descriptor.revision == plan.revision else { return }
            if blocked && self.reasons[scope] == nil { self.reasons[scope] = "feed_blocked" }
            else if !blocked && self.reasons[scope] == "feed_blocked" { self.reasons[scope] = nil }
            else { return }
            NotificationCenter.default.post(name: Self.changed, object: nil)
        }
        source.managedHealthAllowed = { [weak self] plan in
            guard let self, let (scope,descriptor) = self.feed, self.authorizationChecked, self.authorized(scope) else { return false }
            return scope.owner == plan.owner && scope.origin == plan.origin && scope.endpoint == plan.endpoint &&
                descriptor.enrollment == plan.enrollment && descriptor.namespace == plan.namespace && descriptor.revision == plan.revision
        }
    }
    private lazy var worker: HealthIntentWorker = {
        let value = HealthIntentWorker(journal: journal, authorized: { [weak self] in self?.authorized($0) == true },
            send: { [weak self] scope, operation, done in
                guard let self else { done(.transient); return }
                self.transport.healthPreferenceRequest(scope:scope,operation:operation,done:done)
            }, confirmed: { [weak self] scope, row, receipt in self?.apply(scope, row, receipt) },
               fence: { [weak self] scope in self?.fence(scope) }, retry: { [weak self] scope in self?.retry(scope) })
        value.changed = { _ in NotificationCenter.default.post(name: Self.changed, object: nil) }
        return value
    }()
    private func authorized(_ scope: HealthIntentScope) -> Bool {
        guard protected, let id = identity, id.expires.map({ $0 > Date() }) ?? true,
              id.epoch == transport.epoch, transport.effectiveIsSelf, id.contextReference == transport.healthPreferenceContextReference,
              (id.policy == "personalApp" ? transport.personalAppPendingState().state : transport.pendingLockState().state) == "none",
              let owner = transport.currentEffectiveOwner, UUID(uuidString: owner.principal) == id.owner,
              UUID(uuidString: owner.session) == id.session, transport.endpoint?.absoluteString == id.origin else { return false }
        return scope.origin == id.origin && scope.owner == id.owner && scope.endpoint == id.endpoint && id.assistants.contains(scope.assistant)
    }
    /// Retire the cached private binding as soon as another authenticated app
    /// request observes withdrawal, endpoint replacement, or Assistant removal.
    func observe(path: String, status: Int, data: Data) {
        guard let id = identity, status == 200,
              ["/api/runtime/v1/session-context", "/api/runtime/v1/audience/personal-session","/api/admin/v1/assistants"].contains(path) else { return }
        let obj = (try? JSONSerialization.jsonObject(with:data)) as? [String:Any]
        switch path {
        case "/api/runtime/v1/session-context":
            let e = obj?["endpoint"] as? [String:Any]
            if !NativeCalendarContext.bool(obj?["ended"], false) || e?["ownership"] as? String != "personal" ||
                e?["privacyClass"] as? String != "personal" || e?["endpointClass"] as? String != "personalCompanion" ||
                UUID(uuidString:e?["endpointId"] as? String ?? "") != id.endpoint { authorityChanged() }
        case "/api/runtime/v1/audience/personal-session":
            var access = PersonalSessionAccess()
            let owner = transport.currentEffectiveOwner
            if !access.observe(status:200,data:data,ticket:0,expectedPrincipal:owner?.principal,expectedSession:owner?.session) { invalidate() }
        default:
            let list = (obj?["assistants"] as? [[String:Any]])?.compactMap { UUID(uuidString:$0["assistantId"] as? String ?? "") }
            if list.map(Set.init) != id.assistants { authorityChanged() }
        }
    }
    func authorityChanged() {
        let hadBinding = identity != nil
        invalidate()
        if hadBinding { DispatchQueue.main.async { [weak self] in self?.opportunity() } }
    }
    func invalidate() {
        contextJob = nil; identity = nil; worker.invalidate()
        if let scope = feed?.0 { fence(scope) }
        probe = nil; explicitPrompt = nil; recentlyConfirmed.removeAll(); reasons.removeAll()
        retries.values.forEach { $0.cancel() }; retries.removeAll()
    }
    private func fence(_ scope: HealthIntentScope) {
        recentlyConfirmed[scope] = nil; reasons[scope] = nil
        guard feed?.0 == scope else { return }
        feed = nil; probe = nil; authorizationChecked = false
        source?.setManagedFeed(nil)
    }
    private func retry(_ scope: HealthIntentScope) {
        guard retries[scope] == nil, authorized(scope) else { return }
        let work = DispatchWorkItem { [weak self] in
            guard let self else { return }; self.retries[scope] = nil
            if self.authorized(scope) { self.worker.wake(scope) }
        }
        retries[scope] = work; DispatchQueue.main.asyncAfter(deadline: .now()+15, execute: work)
    }

    func opportunity(fromStatus: Bool = false) {
        guard protected, contextJob == nil, !fromStatus || Date() >= nextContextRead, let origin = transport.endpoint?.absoluteString else { return }
        let id = UUID(), epoch = transport.epoch
        nextContextRead = Date().addingTimeInterval(10)
        contextJob = id
        func current() -> Bool { self.contextJob == id && self.transport.epoch == epoch && self.protected }
        func read(_ path: String, _ done: @escaping ([String:Any], Data) -> Void) {
            transport.request(path, maxBytes: path.hasSuffix("/assistants") ? 1024*1024 : 65536) { [weak self] result in
                guard let self, current() else { return }
                guard case .success(let (data,http)) = result, http.statusCode == 200,
                      let obj = try? JSONSerialization.jsonObject(with: data) as? [String:Any] else {
                    self.contextJob = nil
                    return
                }
                done(obj, data)
            }
        }
        read("/api/auth/v1/user-context") { [self] _, bytes in
            guard let account = transport.currentEffectiveOwner, let owner = UUID(uuidString: account.principal),
                  let session = UUID(uuidString: account.session),
                  let auth = try? NativeCalendarContext.auth(bytes, human: owner, session: session) else { invalidate(); return }
            read("/api/runtime/v1/session-context") { [self] obj, data in
                guard let e = obj["endpoint"] as? [String:Any], e["endpointClass"] as? String == "personalCompanion",
                      e["ownership"] as? String == "personal", let endpoint = UUID(uuidString: e["endpointId"] as? String ?? ""),
                      (try? NativeCalendarContext.session(data, auth: auth, endpoint: endpoint, epoch: epoch)) != nil else { invalidate(); return }
                read("/api/runtime/v1/audience/personal-session") { [self] object, bytes in
                    var access = PersonalSessionAccess()
                    guard access.observe(status: 200, data: bytes, ticket: 0, expectedPrincipal: account.principal, expectedSession: account.session)
                        else { invalidate(); return }
                    let iso = ISO8601DateFormatter(); iso.formatOptions = [.withInternetDateTime,.withFractionalSeconds]
                    let expires = (object["expiresAt"] as? String).flatMap { iso.date(from: $0) ?? ISO8601DateFormatter().date(from: $0) }
                    read("/api/admin/v1/assistants") { [self] obj, _ in
                        guard let array = obj["assistants"] as? [[String:Any]], array.count <= 1024,
                              transport.currentEffectiveOwner?.session == account.session, transport.effectiveIsSelf else { invalidate(); return }
                        let assistants = Set(array.compactMap { UUID(uuidString: $0["assistantId"] as? String ?? "") })
                        let next = Identity(origin: origin, owner: owner, session: session, endpoint: endpoint, assistants: assistants, epoch: epoch, expires: expires, policy: access.policy ?? "", contextReference: auth.reference)
                        if identity != next { invalidate() }
                        identity = next; contextJob = nil
                        guard let rows = try? journal.records(origin: origin, owner: owner, endpoint: endpoint, assistants: assistants) else { return }
                        var scopes = Set(rows.map(\.scope))
                        // The renderer auto-selects the sole eligible Assistant on upgrade.
                        let selected = transport.rememberedHealthAssistant ?? (assistants.count == 1 ? assistants.first : nil)
                        if let assistant = selected, assistants.contains(assistant) {
                            scopes.insert(HealthIntentScope(origin: origin, owner: owner, endpoint: endpoint, assistant: assistant))
                        }
                        for scope in scopes where authorized(scope) { worker.wake(scope) }
                        NotificationCenter.default.post(name: Self.changed, object: nil)
                    }
                }
            }
        }
    }

    static func unavailable(_ reason: String) -> [String:Any] {
        ["state":"unavailable", "desiredEnabled":NSNull(), "effectiveEnabled":NSNull(), "revision":0, "reason":reason]
    }
    func bridge(action: String, assistant: UUID, enabled: Bool?) -> [String:Any] {
        guard let id = identity else { opportunity(fromStatus: true); return Self.unavailable("private_context_required") }
        let scope = HealthIntentScope(origin: id.origin, owner: id.owner, endpoint: id.endpoint, assistant: assistant)
        guard authorized(scope) else { return Self.unavailable("scope_ineligible") }
        do {
            let row: HealthIntentRecord
            if action == "set", let enabled {
                row = try worker.set(enabled, scope: scope)
                explicitPrompt = enabled ? (scope, row.sequence) : nil
                NotificationCenter.default.post(name: Self.changed, object: nil)
            } else if action == "status" && enabled == nil {
                row = try journal.read(scope)
                if recentlyConfirmed[scope] == nil && retries[scope] == nil && row.reason == nil { worker.wake(scope) }
            } else { return Self.unavailable("invalid_request") }
            var response = row.response
            if let reason = reasons[scope] { response["reason"] = reason; response["state"] = "actionRequired" }
            return response
        } catch { return Self.unavailable("protected_storage_unavailable") }
    }

    private func apply(_ scope: HealthIntentScope, _ row: HealthIntentRecord, _ receipt: HealthPreferenceReceipt) {
        recentlyConfirmed[scope] = receipt
        if receipt.feed == .blocked && reasons[scope] != "feed_blocked" {
            reasons[scope] = "feed_blocked"
            NotificationCenter.default.post(name: Self.changed, object: nil)
        }
        guard row.canCollect, receipt.feed == .ready, let descriptor = receipt.source,
              let start = row.firstEnabledAt, authorized(scope) else { return }
        if let (other, original) = feed, other != scope, original == descriptor,
           authorized(other), (try? journal.read(other).canCollect) == true {
            // Multiple Assistants may use one phone source. A second receipt must
            // not replace its collector, reset its cursor, or open a second sheet.
            return
        }
        let same = feed?.0 == scope && feed?.1 == descriptor
        if !same { if let active = feed?.0 { fence(active) }; recentlyConfirmed[scope] = receipt; feed = (scope,descriptor); authorizationChecked = false }
        if probe != nil { return }
        let id = UUID(); probe = id
        let explicit = explicitPrompt?.0 == scope && explicitPrompt?.1 == row.sequence
        let types = Set(descriptor.categories.map { $0 == "SleepSegment" ? "sleep" : $0 })
        let health = HKHealthStore()
        func current() -> Bool { self.probe == id && self.authorized(scope) && self.feed?.0 == scope && self.feed?.1 == descriptor }
        func finish(_ reason: String?) {
            guard current() else { return }; self.probe = nil
            let changed = self.reasons[scope] != reason
            self.reasons[scope] = reason; self.authorizationChecked = reason == nil
            if reason == nil {
                self.source?.setManagedFeed(.init(origin: scope.origin, owner: scope.owner, endpoint: scope.endpoint,
                    namespace: descriptor.namespace, enrollment: descriptor.enrollment, revision: descriptor.revision,
                    categories: types, seed: start))
            } else { self.source?.setManagedFeed(nil) }
            if changed { NotificationCenter.default.post(name: Self.changed, object: nil) }
        }
        let sampleTypes = Set(types.compactMap(HealthKitSDK.sampleType))
        HealthIntentAuthorization.prepare(available: HKHealthStore.isHealthDataAvailable() && sampleTypes.count == types.count,
            current: current, explicitForegroundAction: { [weak self] in
                guard let self, explicit, self.explicitPrompt?.0 == scope, self.explicitPrompt?.1 == row.sequence,
                      UIApplication.shared.applicationState == .active else { return false }
                self.explicitPrompt = nil
                return true
            }, status: { done in
                health.getRequestStatusForAuthorization(toShare: [], read: sampleTypes) { status,error in
                    DispatchQueue.main.async {
                        if error != nil { done(.unknown) }
                        else if status == .unnecessary { done(.unnecessary) }
                        else { done(status == .shouldRequest ? .shouldRequest : .unknown) }
                    }
                }
            }, request: { done in
                health.requestAuthorization(toShare: [], read: sampleTypes) { ok,error in
                    DispatchQueue.main.async { done(ok && error == nil) }
                }
            }, completion:finish)
    }

    func permitsIngest(_ ticket: HealthCollectionTicket) -> Bool {
        guard let (scope, descriptor) = feed, scope.owner == ticket.humanId,
              descriptor.enrollment == ticket.enrollmentId, descriptor.namespace == UUID(uuidString:ticket.sourceNamespace),
              descriptor.revision == ticket.expectedPolicyRevision,
              descriptor.categories.contains(ticket.category == "sleep" ? "SleepSegment" : ticket.category),
              authorized(scope), authorizationChecked,
              let row = try? journal.read(scope) else { return false }
        return row.canCollect
    }
}
#endif
