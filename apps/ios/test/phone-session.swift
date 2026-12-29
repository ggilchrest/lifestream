// Keep matched-host tests on the same binding and explicit unlock used by the phone.
// A successful password check alone never permits private presentation.
import Foundation
import AssistantCore

func openFixturePhone(mode: String, request: (String, [String:Any]?) async throws -> [String:Any]) async throws -> [String:Any] {
    let owner = try await request("/api/auth/v1/user-context", nil)
    let initial = try await request("/api/runtime/v1/session-context", nil)
    guard owner["contextRef"] is String, let expected = initial["revision"] as? Int else { throw VoiceError.invalidMessage }
    let selected = try await request("/api/runtime/v1/session-context", [
        "expectedRevision": expected, "bindingKey": UUID().uuidString.lowercased(),
        "endpointClass": "personalCompanion", "mode": mode, "audienceScope": "authenticatedSession"
    ])
    let path = "/api/runtime/v1/audience/personal-session"
    let before = try await request(path, nil)
    guard let endpoint = selected["endpoint"] as? [String:Any],
          let revision = selected["revision"] as? Int, let id = endpoint["endpointId"] as? String,
          let endpointRevision = endpoint["configurationRevision"] as? Int,
          before["personalSessionPolicy"] as? String == "personalDevice",
          before["privateAllowed"] as? Bool == false,
          let audienceRevision = before["revision"] as? Int, let epoch = before["personalSessionEpoch"] as? String
    else { throw VoiceError.invalidMessage }
    let unlocked = try await request(path, [
        "operation": "unlock", "operationId": UUID().uuidString.lowercased(),
        "declarationId": UUID().uuidString.lowercased(), "expectedAudienceRevision": audienceRevision,
        "expectedPersonalSessionEpoch": epoch, "expectedSessionRevision": revision,
        "endpointId": id, "expectedEndpointRevision": endpointRevision
    ])
    var access = PersonalSessionAccess()
    let data = try JSONSerialization.data(withJSONObject: unlocked)
    guard unlocked["personalSessionState"] as? String == "unlocked",
          access.observe(status: 200, data: data, ticket: access.generation)
    else { throw VoiceError.invalidMessage }
    return selected
}
