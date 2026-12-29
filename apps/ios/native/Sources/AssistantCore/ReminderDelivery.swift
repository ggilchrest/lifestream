import Foundation

public enum ReminderFailure: Error { case invalid, unavailable, stale }

public struct ReminderScope: Codable, Hashable {
    public let origin: String, owner: UUID, endpoint: UUID, assistant: UUID
    public init(origin: String, owner: UUID, endpoint: UUID, assistant: UUID) {
        self.origin = origin
        self.owner = owner
        self.endpoint = endpoint
        self.assistant = assistant
    }
}

public enum ReminderOccurrence {
    public static func valid(_ key: String) -> Bool {
        let parts = key.split(separator: "/", omittingEmptySubsequences: false)
        guard parts.count == 2, let id = UUID(uuidString: String(parts[0])),
              id.uuidString.lowercased() == parts[0], let revision = Int64(parts[1]),
              revision > 0, revision <= 9_007_199_254_740_991 else { return false }
        return String(revision) == parts[1]
    }

    public enum Kind: String { case reminder, resolved }
    public static func push(_ userInfo: [AnyHashable: Any]) -> (Kind, String)? {
        guard let value = userInfo["lifestream"] as? [String: Any], Set(value.keys) == ["version","kind","key"],
              let data = try? JSONSerialization.data(withJSONObject: value),
              let payload = try? JSONDecoder().decode(Payload.self, from: data), payload.version == 1,
              let kind = Kind(rawValue: payload.kind), valid(payload.key) else { return nil }
        return (kind, payload.key)
    }
    private struct Payload: Decodable { let version: Int, kind: String, key: String }
}

public struct ReminderSnapshot: Decodable {
    public struct Card: Decodable {
        public let key: String, delivered: Bool, disclosure: String
        // A phone displays a generic card. Never extract text from the A2UI surface.
        private let surface: [Surface]
        fileprivate var wellFormed: Bool {
            guard surface.count == 2, let update = surface[0].surfaceUpdate, let rendering = surface[1].beginRendering,
                  surface[0].beginRendering == nil, surface[1].surfaceUpdate == nil,
                  !update.surfaceId.isEmpty, update.surfaceId.count <= 160, update.surfaceId == rendering.surfaceId,
                  update.components.count == 1, let notice = update.components.first,
                  notice.id == rendering.root, !notice.id.isEmpty, notice.id.count <= 160,
                  rendering.catalogId == nil || rendering.catalogId == "https://a2ui.org/specification/v0_8/standard_catalog_definition.json"
            else { return false }
            // The native notification surface is a single generic notice. No
            // server text is displayed or decoded into an actionable control.
            return true
        }
        private struct Surface: Decodable {
            struct Update: Decodable {
                struct Component: Decodable { let id: String }
                let surfaceId: String, components: [Component]
            }
            struct Rendering: Decodable { let surfaceId: String, root: String, catalogId: String? }
            let surfaceUpdate: Update?, beginRendering: Rendering?
        }
    }
    public let activeKeys: Set<String>
    public let cards: [Card]
    private enum CodingKeys: String, CodingKey { case version, leaseMs, activeKeys, cards }
    public init(from decoder: Decoder) throws {
        let fields = try decoder.container(keyedBy: CodingKeys.self)
        // Older v1 hosts omitted both fields. A superseded or unknown reply
        // must never retire a locally pending dismissal or managed notification.
        if fields.contains(.version), try fields.decode(Int.self, forKey: .version) != 1 { throw ReminderFailure.invalid }
        if fields.contains(.leaseMs), try fields.decode(Double.self, forKey: .leaseMs) <= 0 { throw ReminderFailure.invalid }
        let keys = try fields.decode([String].self, forKey: .activeKeys)
        let cards = try fields.decode([Card].self, forKey: .cards)
        let active = Set(keys)
        guard keys.count <= 10_000, keys.count == active.count, keys.allSatisfy(ReminderOccurrence.valid),
              Set(cards.map(\.key)).count == cards.count,
              cards.allSatisfy({ active.contains($0.key) && ["generic","private"].contains($0.disclosure) && $0.wellFormed }) else { throw ReminderFailure.invalid }
        self.cards = cards
        self.activeKeys = active
    }
}

/// Input receipts have already been inspected for the app's notification namespace and owner.
public struct ReminderCleanup {
    public struct Entry {
        public let identifier: String, key: String, owned: Bool
        public init(identifier: String, key: String, owned: Bool) {
            self.identifier = identifier; self.key = key; self.owned = owned
        }
    }
    public let deliveredIDs: [String], pendingIDs: [String], existingKeys: Set<String>
    public init(snapshot: ReminderSnapshot, delivered: [Entry], pending: [Entry]) {
        let delivered = delivered.filter { $0.owned && ReminderOccurrence.valid($0.key) }
        let pending = pending.filter { $0.owned && ReminderOccurrence.valid($0.key) }
        existingKeys = Set((delivered + pending).map(\.key))
        deliveredIDs = delivered.filter { !snapshot.activeKeys.contains($0.key) }.map(\.identifier)
        pendingIDs = pending.filter { !snapshot.activeKeys.contains($0.key) }.map(\.identifier)
    }
}

public struct ReminderDeviceStatus: Decodable {
    public enum Provider: String, Decodable { case configured, unavailable }
    public let version: Int, registered: Bool, revision: Int, provider: Provider
    public static func parse(_ data: Data) throws -> Self {
        let status = try JSONDecoder().decode(Self.self, from: data)
        guard status.version == 1, status.revision >= 0 else { throw ReminderFailure.invalid }
        return status
    }
}

public struct ReminderLedger: Codable, Equatable {
    public struct Partition: Codable, Equatable {
        public var active = Set<String>()
        public var issued = Set<String>()
        public var presentedRemote = Set<String>()
        public var retiring = Set<String>()
        public var pendingDismiss = Set<String>()
        public var revokePending = false
        public init() {}
    }
    public var partitions: [ReminderScope: Partition] = [:]
    private struct Grant: Hashable, Codable { let origin: String, owner: UUID }
    private var enabledOwners = Set<Grant>()
    public func enabled(for scope: ReminderScope) -> Bool {
        enabledOwners.contains(Grant(origin:scope.origin, owner:scope.owner))
    }
    public mutating func enable(_ value: Bool, for scope: ReminderScope) {
        let grant = Grant(origin:scope.origin, owner:scope.owner)
        if value { enabledOwners.insert(grant) } else { enabledOwners.remove(grant) }
    }
    // Last confirmed registration is needed when an OS action cold-launches the process.
    public private(set) var registeredScope: ReminderScope?
    private var previousRegistration: ReminderScope?
    private var ambiguousRemoteOrigin = false
    public mutating func setRegistration(_ scope: ReminderScope?) {
        if let next = scope {
            if let prior = previousRegistration, prior != next { ambiguousRemoteOrigin = true }
            previousRegistration = next
        }
        registeredScope = scope
    }
    public func remoteOwner(for key: String) -> ReminderScope? {
        let known = partitions.filter { $0.value.active.contains(key) || $0.value.issued.contains(key) || $0.value.retiring.contains(key) || $0.value.pendingDismiss.contains(key) }
        if known.count == 1 { return known.first?.key }
        return known.isEmpty && !ambiguousRemoteOrigin ? registeredScope : nil
    }
    public init() {}
    /// An unknown APNs key after a rebind has no safe recipient. Neither an
    /// explicit action nor a background hint may assume the newest account.
    public mutating func dismissRemote(_ key: String) throws -> ReminderScope? {
        guard let scope = remoteOwner(for:key) else { return nil }
        try dismiss(key,scope:scope)
        return scope
    }
    public mutating func dismiss(_ key: String, scope: ReminderScope) throws {
        guard ReminderOccurrence.valid(key) else { throw ReminderFailure.invalid }
        partitions[scope, default: Partition()].pendingDismiss.insert(key)
    }
    public mutating func reconcile(_ snapshot: ReminderSnapshot, scope: ReminderScope) {
        let before = partitions[scope]?.active ?? []
        partitions[scope, default: Partition()].retiring.formUnion(before.subtracting(snapshot.activeKeys))
        partitions[scope]?.retiring.subtract(snapshot.activeKeys)
        partitions[scope]?.active = snapshot.activeKeys
        partitions[scope]?.presentedRemote.formIntersection(snapshot.activeKeys)
        partitions[scope]?.pendingDismiss.formIntersection(snapshot.activeKeys)
        partitions[scope]?.issued.formIntersection(snapshot.activeKeys)
    }
}

public struct ReminderHTTPReply {
    public let status: Int, data: Data
    public init(_ status: Int, _ data: Data) { self.status = status; self.data = data }
}

/// Transport is supplied by the authenticated app and fenced before and after every await.
public struct ReminderAPI {
    public typealias Post = (String, [String: Any]) async throws -> ReminderHTTPReply
    private let assistant: String, client: String
    private let post: Post
    public init(assistant: UUID, client: UUID, post: @escaping Post) {
        self.assistant = assistant.uuidString.lowercased()
        self.client = client.uuidString.lowercased()
        self.post = post
    }
    public enum Action { case shown(String), dismiss(String) }
    public func display(_ action: Action? = nil) async throws -> ReminderSnapshot {
        var body = ["assistantId":assistant, "clientId":client]
        if let action {
            let key: String, field: String
            switch action { case .shown(let k): key = k; field = "shown"; case .dismiss(let k): key = k; field = "dismiss" }
            guard ReminderOccurrence.valid(key) else { throw ReminderFailure.invalid }
            body[field] = key
        }
        let reply = try await post("/api/runtime/v1/reminder-display", body)
        guard reply.status == 200 else { throw ReminderFailure.unavailable }
        return try JSONDecoder().decode(ReminderSnapshot.self, from: reply.data)
    }
    public enum DeviceChange { case register(token: Data, environment: String, topic: String), unregister }
    public func device(_ change: DeviceChange? = nil) async throws -> ReminderDeviceStatus {
        let path = "/api/runtime/v1/reminder-device"
        let common: [String: Any] = ["version":1, "assistantId":assistant]
        func status() async throws -> ReminderDeviceStatus {
            let r = try await post(path, common.merging(["operation":"status"]) { _, n in n })
            guard r.status == 200 else { throw ReminderFailure.unavailable }
            return try ReminderDeviceStatus.parse(r.data)
        }
        var before = try await status()
        guard let change else { return before }
        for attempt in 0...1 {
            var body = common
            body["expectedRevision"] = before.revision
            switch change {
            case .unregister:
                if !before.registered { return before }
                body["operation"] = "unregister"
            case let .register(token, environment, topic):
                guard !token.isEmpty, ["sandbox","production"].contains(environment), !topic.isEmpty else { throw ReminderFailure.invalid }
                body["operation"] = "register"
                body["token"] = token.map { String(format:"%02x", $0) }.joined()
                body["environment"] = environment
                body["topic"] = topic
            }
            let reply = try await post(path, body)
            if reply.status == 409 && attempt == 0 { before = try await status(); continue }
            guard reply.status == 200 else { throw ReminderFailure.unavailable }
            let after = try ReminderDeviceStatus.parse(reply.data)
            guard after.revision >= before.revision, after.registered == (body["operation"] as? String == "register") else { throw ReminderFailure.invalid }
            return after
        }
        throw ReminderFailure.stale
    }
}
