import Foundation
import AssistantCore

let endpoint = readLine()!
final class ProbeStore: ConnectionStore {
    var value: SavedConnection?
    func load() throws -> SavedConnection? { value }
    func save(_ value: SavedConnection) throws { self.value = value }
}
let transport = NativeTransport(store: ProbeStore())
let audience = NativeAudience(transport: transport)
var reasons = [String](), diagnostics = [String]()
audience.onEnded = { reasons.append($0) }
audience.diagnostic = { event, code in diagnostics.append(event.rawValue + ":" + code.rawValue) }
func output(_ value: [String: Any]) {
    print(String(data: try! JSONSerialization.data(withJSONObject: value), encoding: .utf8)!)
    exit(0)
}

Task { @MainActor in
    do {
        try transport.configure(endpoint)
        _ = try await withCheckedThrowingContinuation { (c: CheckedContinuation<[String: Any], Error>) in
            audience.begin { c.resume(with: $0) }
        }
        do {
            _ = try await withCheckedThrowingContinuation { (c: CheckedContinuation<[String: Any], Error>) in
                audience.heartbeat { c.resume(with: $0) }
            }
            output(["ok": false, "reason": "renew unexpectedly succeeded"])
        } catch {
            // Capture the local revocation immediately. The test process must
            // also let the separate lease release finish before exiting.
            let result: [String: Any] = [
                "ok": true, "ended": audience.leaseId == nil,
                "failure": reasons.last ?? "none", "diagnostics": diagnostics
            ]
            while await withCheckedContinuation({ continuation in
                transport.session.getAllTasks { continuation.resume(returning: !$0.isEmpty) }
            }) {
                try await Task.sleep(nanoseconds: 10_000_000)
            }
            output(result)
        }
    } catch {
        output(["ok": false, "reason": "audience probe failed"])
    }
}
DispatchQueue.main.asyncAfter(deadline: .now() + 10) { exit(2) }
RunLoop.main.run()
