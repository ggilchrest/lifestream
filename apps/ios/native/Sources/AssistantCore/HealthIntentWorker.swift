// SPDX-License-Identifier: Apache-2.0
import Foundation

/// A single serial-queue worker per application. External ports must return on
/// the same queue. The network may finish after a new choice or a scope change.
public final class HealthIntentWorker {
    public enum Reply { case success(HealthPreferenceReceipt), transient, conflict, rejected(String) }
    public typealias Send = (HealthIntentScope, HealthIntentOperation?, @escaping (Reply) -> Void) -> Void
    public typealias Feed = (HealthIntentScope, HealthIntentRecord, HealthPreferenceReceipt) -> Void
    private let journal: HealthIntentJournal
    private let authorized: (HealthIntentScope) -> Bool
    private let send: Send
    private let confirmed: Feed
    private let fence: (HealthIntentScope) -> Void
    private let retry: (HealthIntentScope) -> Void
    private var flights: [HealthIntentScope: UUID] = [:]
    public var changed: (HealthIntentScope) -> Void = { _ in }

    public init(journal: HealthIntentJournal, authorized: @escaping (HealthIntentScope) -> Bool,
                send: @escaping Send, confirmed: @escaping Feed, fence: @escaping (HealthIntentScope) -> Void,
                retry: @escaping (HealthIntentScope) -> Void) {
        self.journal = journal; self.authorized = authorized; self.send = send
        self.confirmed = confirmed; self.fence = fence; self.retry = retry
    }

    public func invalidate() { flights.removeAll() }

    /// Save before submission and never wait for an SDK, a receipt, or a read.
    public func set(_ enabled: Bool, scope: HealthIntentScope) throws -> HealthIntentRecord {
        guard authorized(scope) else { throw HealthIntentJournal.Failure.invalid }
        let previous = try journal.read(scope)
        let saved = try journal.set(enabled, scope: scope)
        if previous.pending != saved.pending {
            flights[scope] = nil
            fence(scope)
        }
        wake(scope)
        return saved
    }

    public func wake(_ scope: HealthIntentScope) {
        guard authorized(scope), flights[scope] == nil, let row = try? journal.read(scope) else { return }
        let id = UUID()
        flights[scope] = id
        func current() -> Bool {
            self.flights[scope] == id && self.authorized(scope)
        }
        func complete(_ result: Reply, conflictRead: Bool) {
            guard current() else { return }
            switch result {
            case .conflict where row.pending?.revision != nil && !conflictRead:
                // Read the winner. Never rebase or replay a stale operation at a higher revision.
                guard let operation = row.pending?.id, (try? self.journal.markConflict(scope, operation: operation)) != nil else { break }
                self.send(scope, nil) { complete($0, conflictRead: true) }
                return
            case .success(let receipt):
                do {
                    if let pending = row.pending, pending.revision == nil {
                        _ = try self.journal.seed(scope, operation: pending.id, receipt: receipt)
                        self.flights[scope] = nil
                        self.wake(scope)
                        return
                    }
                    if conflictRead, let revision = row.pending?.revision, receipt.revision < revision {
                        throw HealthIntentJournal.Failure.obsolete
                    }
                    let updated = try self.journal.accept(scope, sequence: row.sequence, operation: row.pending?.id,
                                                          desired: receipt.requested, effective: receipt.effective,
                                                          revision: receipt.revision, conflict: conflictRead)
                    self.flights[scope] = nil
                    if !updated.canCollect || receipt.feed != .ready { self.fence(scope) }
                    self.confirmed(scope, updated, receipt)
                    if updated != row { self.changed(scope) }
                    if receipt.feed == .preparing { self.retry(scope) }
                    return
                } catch { break }
            case .rejected(let reason):
                self.flights[scope] = nil
                self.fence(scope)
                if (try? self.journal.needsAction(scope, sequence: row.sequence, reason: reason)) != nil { self.changed(scope) }
                return
            default: break
            }
            self.flights[scope] = nil
            self.retry(scope)
        }
        send(scope, row.pending?.revision == nil || row.conflictRead ? nil : row.pending) { complete($0, conflictRead: row.conflictRead) }
    }
}
