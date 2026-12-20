// SPDX-License-Identifier: Apache-2.0
import Foundation
import CryptoKit

/// This journal contains settings and operation receipts only. The original Health
/// outbox remains the sole owner of record delivery, saved plans and query anchors.
public struct HealthIntentScope: Codable, Equatable, Hashable {
    public let origin: String
    public let owner: UUID
    public let endpoint: UUID
    public let assistant: UUID

    public init(origin: String, owner: UUID, endpoint: UUID, assistant: UUID) {
        self.origin = origin
        self.owner = owner
        self.endpoint = endpoint
        self.assistant = assistant
    }
}

public struct HealthIntentOperation: Codable, Equatable {
    public let id: UUID
    public let sequence: Int
    public let enabled: Bool
    public fileprivate(set) var revision: Int?
}

public struct HealthIntentRecord: Codable, Equatable {
    public let scope: HealthIntentScope
    public fileprivate(set) var sequence = 0
    public fileprivate(set) var pending: HealthIntentOperation?
    public fileprivate(set) var conflictRead = false
    public fileprivate(set) var desired: Bool?
    public fileprivate(set) var effective: Bool?
    public fileprivate(set) var serverRevision = 0
    public fileprivate(set) var seeded = false
    public fileprivate(set) var reason: String?
    /// Preserve the exact initial dates for the sharing anchor when no prior plan exists.
    public fileprivate(set) var firstEnabledAt: Date?
    public var canCollect: Bool { desired == true && effective == true && pending == nil && reason == nil }

    public var response: [String: Any] {
        let state = reason != nil ? "actionRequired" : (pending != nil || effective == nil ? "pending" : "ready")
        var result: [String: Any] = ["state": state, "desiredEnabled": desired as Any? ?? NSNull(),
                                     "effectiveEnabled": effective as Any? ?? NSNull(), "revision": serverRevision]
        if let reason { result["reason"] = reason }
        return result
    }
}

/// All calls from the application run on the main queue, including completion
/// handlers. Replacement is atomic and the new state is published only after writing.
public final class HealthIntentJournal {
    private struct Document: Codable {
        let version: Int
        let record: HealthIntentRecord
    }
    public enum Failure: Error { case invalid, capacity, obsolete }
    private let directory: URL

    public init(directory: URL) { self.directory = directory }

    private func partition(origin: String, owner: UUID, endpoint: UUID) -> URL {
        // Length-framed origin and two fixed-length, canonical UUIDs.
        let input = Data("\(origin.utf8.count):\(origin)\(owner.uuidString)\(endpoint.uuidString)".utf8)
        let name = SHA256.hash(data: input).map { String(format:"%02x",$0) }.joined()
        return directory.appendingPathComponent(name, isDirectory:true)
    }
    private func file(_ scope: HealthIntentScope) -> URL {
        partition(origin:scope.origin,owner:scope.owner,endpoint:scope.endpoint)
            .appendingPathComponent(scope.assistant.uuidString.lowercased()+".json")
    }

    public func records(origin: String, owner: UUID, endpoint: UUID, assistants: Set<UUID>) throws -> [HealthIntentRecord] {
        let folder = partition(origin:origin,owner:owner,endpoint:endpoint)
        let names: Set<String>
        do { names = Set(try FileManager.default.contentsOfDirectory(atPath:folder.path)) }
        catch let error as CocoaError where error.code == .fileReadNoSuchFile { return [] }
        return try assistants.compactMap { id in
            guard names.contains(id.uuidString.lowercased()+".json") else { return nil }
            return try read(HealthIntentScope(origin:origin,owner:owner,endpoint:endpoint,assistant:id))
        }
    }

    public func read(_ scope: HealthIntentScope) throws -> HealthIntentRecord {
        do {
            let bytes = try Data(contentsOf: file(scope))
            guard bytes.count <= 8192 else { throw Failure.capacity }
            let document = try JSONDecoder().decode(Document.self, from:bytes)
            let row = document.record
            guard document.version == 1, row.scope == scope, (0...9_007_199_254_740_991).contains(row.sequence),
                  (0...9_007_199_254_740_991).contains(row.serverRevision),
                  !row.conflictRead || row.pending?.revision != nil,
                  row.pending == nil || (row.pending?.sequence == row.sequence && row.pending?.enabled == row.desired)
            else { throw Failure.invalid }
            return row
        } catch let error as CocoaError where error.code == .fileReadNoSuchFile { return HealthIntentRecord(scope:scope) }
    }

    private func update(_ scope: HealthIntentScope, _ change: (inout HealthIntentRecord) throws -> Void) throws -> HealthIntentRecord {
        var row = try read(scope)
        let old = row
        try change(&row)
        if old == row { return row }
        let target = file(scope)
        var folder = target.deletingLastPathComponent()
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        #if os(iOS)
        var flags = URLResourceValues()
        flags.isExcludedFromBackup = true
        try folder.setResourceValues(flags)
        let options: Data.WritingOptions = [.atomic, .completeFileProtection]
        #else
        let options: Data.WritingOptions = [.atomic]
        #endif
        try JSONEncoder().encode(Document(version:1,record:row)).write(to:target,options:options)
        return row
    }

    @discardableResult public func set(_ enabled: Bool, scope: HealthIntentScope, now: Date = Date()) throws -> HealthIntentRecord {
        try update(scope) { row in
            if row.reason == nil && (row.pending?.enabled == enabled ||
                row.pending == nil && row.seeded && row.desired == enabled && row.effective == enabled) { return }
            guard row.sequence < 9_007_199_254_740_991 else { throw Failure.capacity }
            row.sequence += 1
            let high = max(row.serverRevision, row.pending?.revision ?? 0)
            guard high < 9_007_199_254_740_991 else { throw Failure.capacity }
            row.conflictRead = false
            row.pending = HealthIntentOperation(id: UUID(), sequence: row.sequence, enabled: enabled, revision: row.seeded ? high + 1 : nil)
            row.desired = enabled
            row.reason = nil
            if enabled && row.firstEnabledAt == nil { row.firstEnabledAt = now }
        }
    }

    public func markConflict(_ scope: HealthIntentScope, operation: UUID) throws {
        _ = try update(scope) { row in
            guard row.pending?.id == operation, row.pending?.revision != nil else { throw Failure.obsolete }
            row.conflictRead = true
        }
    }

    /// A fresh installation can save a local choice offline. Reserve its immutable
    /// wire revision exactly once, after the first authenticated status arrives.
    public func seed(_ scope: HealthIntentScope, operation: UUID, receipt: HealthPreferenceReceipt) throws -> HealthIntentRecord {
        try update(scope) { row in
            guard row.pending?.id == operation, row.pending?.revision == nil, !row.seeded,
                  receipt.revision < 9_007_199_254_740_991 else { throw Failure.obsolete }
            row.seeded = true
            row.serverRevision = receipt.revision
            row.effective = receipt.effective
            row.pending?.revision = receipt.revision + 1
        }
    }

    @discardableResult public func accept(_ scope: HealthIntentScope, sequence: Int, operation: UUID?,
                                          desired: Bool, effective: Bool, revision: Int, conflict: Bool = false, now: Date = Date()) throws -> HealthIntentRecord {
        try update(scope) { row in
            guard row.sequence == sequence, row.pending?.id == operation, revision >= row.serverRevision,
                  operation == nil || conflict || (row.pending?.enabled == desired && row.pending?.revision == revision) else { throw Failure.obsolete }
            row.pending = nil
            row.conflictRead = false
            row.desired = desired
            row.effective = effective
            row.serverRevision = revision
            row.seeded = true
            row.reason = nil
            if desired && row.firstEnabledAt == nil { row.firstEnabledAt = now }
        }
    }

    @discardableResult public func needsAction(_ scope: HealthIntentScope, sequence: Int, reason: String) throws -> HealthIntentRecord {
        try update(scope) { row in
            guard row.sequence == sequence, !reason.isEmpty, reason.utf8.count <= 64 else { throw Failure.obsolete }
            row.reason = reason
        }
    }
}
