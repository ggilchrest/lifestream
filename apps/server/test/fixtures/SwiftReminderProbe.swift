import Foundation
#if os(Linux)
import Glibc
#else
import Darwin
#endif

@main struct NativeReminderProbe {
    static func emit(_ object: [String: Any]) throws {
        let data = try JSONSerialization.data(withJSONObject: object)
        FileHandle.standardOutput.write(data)
        FileHandle.standardOutput.write(Data([10]))
    }

    static func main() async throws {
        let args = CommandLine.arguments
        let api = ReminderAPI(assistant: UUID(uuidString: args[1])!, client: UUID(uuidString: args[2])!) { path, body in
            try emit(["path": path, "body": body])
            guard let line = readLine(),
                  let reply = try JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any],
                  let status = reply["status"] as? Int, let text = reply["text"] as? String else { throw ReminderFailure.invalid }
            return ReminderHTTPReply(status, Data(text.utf8))
        }
        switch args[3] {
        case "register":
            let first = try await api.device()
            guard !first.registered, first.provider == .unavailable else { throw ReminderFailure.invalid }
            let registered = try await api.device(.register(token: Data(repeating: 42, count: 32), environment: "sandbox", topic: "org.example.fixture"))
            guard registered.registered, registered.revision == 1 else { throw ReminderFailure.invalid }
        case "dismiss":
            let key = args[4], initial = try await api.display()
            guard initial.cards.contains(where: { $0.key == key }), initial.activeKeys.contains(key) else { throw ReminderFailure.invalid }
            let rendered = try await api.display(.shown(key))
            guard rendered.cards.contains(where: { $0.key == key && $0.delivered }), rendered.activeKeys.contains(key) else { throw ReminderFailure.invalid }
            let scope = ReminderScope(origin:"https://fixture.invalid", owner:UUID(), endpoint:UUID(), assistant:UUID(uuidString:args[1])!)
            var ledger = ReminderLedger(); ledger.reconcile(rendered, scope:scope)
            try ledger.dismiss(key,scope:scope)
            let recovered = try JSONDecoder().decode(ReminderLedger.self, from: JSONEncoder().encode(ledger))
            guard recovered.partitions[scope]?.pendingDismiss.contains(key) == true else { throw ReminderFailure.invalid }
            let result = try await api.display(.dismiss(key))
            guard !result.activeKeys.contains(key) else { throw ReminderFailure.invalid }
            ledger.reconcile(result,scope:scope)
            guard ledger.partitions[scope]?.pendingDismiss.isEmpty == true else { throw ReminderFailure.invalid }
        case "empty":
            let snapshot = try await api.display()
            guard snapshot.cards.isEmpty, snapshot.activeKeys.isEmpty else { throw ReminderFailure.invalid }
        default: throw ReminderFailure.invalid
        }
        try emit(["done":true])
    }
}
