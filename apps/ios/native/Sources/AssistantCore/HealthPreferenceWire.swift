// SPDX-License-Identifier: Apache-2.0
import Foundation
import CoreFoundation

public struct HealthPreferenceReceipt: Equatable {
    public enum Feed: String { case off, preparing, ready, blocked }
    public struct Source: Equatable {
        public let enrollment: UUID
        public let namespace: UUID
        public let revision: Int
        public let categories: [String]
    }
    public let requested: Bool
    public let effective: Bool
    public let revision: Int
    public let feed: Feed
    public let source: Source?

    private static func integer(_ raw: Any?, minimum: Int) -> Int? {
        guard let n = raw as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID(),
              let i = Int(exactly: n.doubleValue), n.compare(NSNumber(value:i)) == .orderedSame, (minimum...9_007_199_254_740_991).contains(i) else { return nil }
        return i
    }
    private static func boolean(_ raw: Any?) -> Bool? {
        guard let n = raw as? NSNumber, CFGetTypeID(n) == CFBooleanGetTypeID() else { return nil }
        return n.boolValue
    }

    public static func parse(_ data: Data) throws -> Self {
        guard data.count <= 4096, let obj = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let requested = boolean(obj["requested"]), let effective = boolean(obj["effective"]),
              let revision = integer(obj["revision"], minimum: 0), let feed = Feed(rawValue: obj["feed"] as? String ?? ""),
              obj["source"] != nil else { throw HealthIntentJournal.Failure.invalid }
        var source: Source?
        if !(obj["source"] is NSNull) {
            guard let src = obj["source"] as? [String: Any],
                  let enrollment = UUID(uuidString: src["enrollmentId"] as? String ?? ""),
                  let ns = UUID(uuidString: src["sourceNamespace"] as? String ?? ""),
                  let rev = integer(src["revision"], minimum: 1), let cats = src["categories"] as? [String],
                  Set(cats).count == cats.count,
                  Set(cats).isSubset(of: ["SleepSegment","heartRate","restingHeartRate","respiratoryRate","hrvSDNN"])
            else { throw HealthIntentJournal.Failure.invalid }
            source = Source(enrollment: enrollment, namespace: ns, revision: rev, categories: cats.sorted())
        }
        guard feed != .ready || (source?.categories.isEmpty == false) else { throw HealthIntentJournal.Failure.invalid }
        return Self(requested: requested, effective: effective, revision: revision, feed: feed, source: source)
    }

    public static func request(assistant: UUID, operation: HealthIntentOperation?) throws -> String {
        var object: [String: Any] = ["operation":"phoneHealthPreference", "action":"status", "assistantId":assistant.uuidString.lowercased()]
        if let operation {
            guard let rev = operation.revision, rev > 0 else { throw HealthIntentJournal.Failure.invalid }
            object["action"] = "set"
            object["revision"] = rev
            object["requestId"] = operation.id.uuidString.lowercased()
            object["enabled"] = operation.enabled
        }
        return String(decoding: try JSONSerialization.data(withJSONObject: object, options: .sortedKeys), as: UTF8.self)
    }
}
