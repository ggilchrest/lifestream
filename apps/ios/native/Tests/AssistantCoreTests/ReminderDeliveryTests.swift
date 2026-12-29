import XCTest
@testable import AssistantCore

final class ReminderDeliveryTests: XCTestCase {
    let item = UUID().uuidString.lowercased()
    let a = UUID(), endpoint = UUID(), assistant = UUID(), client = UUID()
    func scope(_ owner: UUID, _ ep: UUID, _ assistant: UUID) -> ReminderScope {
        ReminderScope(origin:"https://synthetic.invalid",owner:owner,endpoint:ep,assistant:assistant)
    }
    func data(_ obj: [String:Any]) throws -> Data { try JSONSerialization.data(withJSONObject:obj) }
    func parsed(_ keys: [String], cards: [[String:Any]] = []) throws -> ReminderSnapshot {
        try JSONDecoder().decode(ReminderSnapshot.self,from:data(["cards":cards,"activeKeys":keys]))
    }
    func testOnlyAuthoritativeKeysRetireOwnerScopedActionsAfterRestart() throws {
        let key = item+"/1", next = item+"/2", owner = scope(a,endpoint,assistant)
        let otherUser = scope(UUID(),endpoint,assistant), otherDevice = scope(a,UUID(),assistant), otherAssistant = scope(a,endpoint,UUID())
        var state = ReminderLedger()
        for group in [owner,otherUser,otherDevice,otherAssistant] { try state.dismiss(key,scope:group) }
        try state.dismiss(key,scope:owner)
        state.partitions[owner]?.issued.insert(key)
        state.setRegistration(owner)
        var restored = try JSONDecoder().decode(ReminderLedger.self,from:JSONEncoder().encode(state))
        restored.reconcile(try parsed([key]),scope:owner)
        XCTAssertEqual(restored.partitions[owner]?.pendingDismiss,[key])
        XCTAssertEqual(restored.partitions[owner]?.issued,[key])
        XCTAssertEqual(restored.registeredScope,owner)
        // A different sign-in session for the same principal/endpoint resumes the same partition.
        restored.reconcile(try parsed([next]),scope:scope(a,endpoint,assistant))
        XCTAssertEqual(restored.partitions[owner]?.pendingDismiss,[])
        XCTAssertEqual(restored.partitions[owner]?.issued,[])
        for group in [otherUser,otherDevice,otherAssistant] { XCTAssertEqual(restored.partitions[group]?.pendingDismiss,[key]) }
    }
    func testInvalidSnapshotCannotAuthorizeRemoval() throws {
        let k = item+"/1"
        let good: [String:Any] = ["key":k,"delivered":false,"disclosure":"generic","surface":[["surfaceUpdate":["surfaceId":"s","components":[["id":"notice"]]]],["beginRendering":["surfaceId":"s","root":"notice"]]]]
        XCTAssertEqual(try parsed([k],cards:[good]).cards.first?.key,k)
        for metadata: [String:Any] in [["version":2],["version":true],["leaseMs":0],["leaseMs":-1]] {
            let snapshot = metadata.merging(["activeKeys":[],"cards":[]]) { a,_ in a }
            XCTAssertThrowsError(try JSONDecoder().decode(ReminderSnapshot.self,from:data(snapshot)))
        }
        for wrong in ["catalog","extra","duplicate","root"] {
            var candidate=good
            let ids = wrong=="extra" ? ["notice","action"] : wrong=="duplicate" ? ["notice","notice"] : ["notice"]
            candidate["surface"]=[
                ["surfaceUpdate":["surfaceId":"s","components":ids.map{["id":$0]}]],
                ["beginRendering":["surfaceId":"s","root":wrong=="root" ? "absent":"notice",
                    "catalogId":wrong=="catalog" ? "foreign":"https://a2ui.org/specification/v0_8/standard_catalog_definition.json"]]
            ]
            XCTAssertThrowsError(try parsed([k],cards:[candidate]))
        }
        for bad in [["cards":[]], ["activeKeys":[k]], ["activeKeys":[k,k],"cards":[]], ["activeKeys":["bad"],"cards":[]], ["activeKeys":[],"cards":[good]], ["activeKeys":[k],"cards":[good,good]], ["activeKeys":[k],"cards":[["key":k]]]] as [[String:Any]] {
            XCTAssertThrowsError(try JSONDecoder().decode(ReminderSnapshot.self,from:data(bad)))
        }
        for k in [item+"/0", item+"/01", item+"/-2", item+"/1/2", item+"/9007199254740992","not-a-uuid/1"] { XCTAssertFalse(ReminderOccurrence.valid(k)) }
    }
    func testUnknownRemoteNeverChangesOwnerAfterRebind() throws {
        let alice = scope(a,endpoint,assistant), bob = scope(UUID(),UUID(),assistant), key = item+"/1"
        var ledger = ReminderLedger()
        ledger.setRegistration(alice)
        XCTAssertEqual(ledger.remoteOwner(for:key),alice)
        ledger.reconcile(try parsed([key]),scope:alice)
        ledger.setRegistration(nil); ledger.setRegistration(bob)
        XCTAssertEqual(ledger.remoteOwner(for:key),alice)
        XCTAssertNil(ledger.remoteOwner(for:item+"/2"))
        XCTAssertNil(try ledger.dismissRemote(item+"/2"))
        XCTAssertNil(ledger.partitions[bob])
        XCTAssertEqual(try ledger.dismissRemote(key),alice)
        XCTAssertEqual(try ledger.dismissRemote(key),alice)
        XCTAssertEqual(ledger.partitions[alice]?.pendingDismiss,[key])
        ledger.reconcile(try parsed([item+"/2"]),scope:bob)
        XCTAssertEqual(ledger.remoteOwner(for:item+"/2"),bob)
    }
    func testCleanupUsesActiveKeysOnlyAndReturnsExactOSIdentifiers() throws {
        let old = item+"/1", live = item+"/2"
        let inventory: [ReminderCleanup.Entry] = [
            .init(identifier:"old",key:old,owned:true), .init(identifier:"keep",key:live,owned:true),
            .init(identifier:"foreign",key:old,owned:false), .init(identifier:"other",key:"not-managed",owned:true)]
        let emptyLease = try parsed([live])
        let plan = ReminderCleanup(snapshot:emptyLease,delivered:inventory,pending:inventory)
        XCTAssertEqual(plan.deliveredIDs,["old"]); XCTAssertEqual(plan.pendingIDs,["old"])
        XCTAssertEqual(plan.existingKeys,[old,live])
    }
    func testOptInContinuesAcrossOwnSessionsAndIsolatesOriginsAndOwners() {
        let alice = scope(a,endpoint,assistant), otherEndpoint = scope(a,UUID(),UUID())
        var ledger = ReminderLedger(); ledger.enable(true,for:alice)
        XCTAssertTrue(ledger.enabled(for:otherEndpoint)); XCTAssertFalse(ledger.enabled(for:scope(UUID(),endpoint,assistant)))
        XCTAssertFalse(ledger.enabled(for:.init(origin:"https://another.invalid",owner:a,endpoint:endpoint,assistant:assistant)))
        ledger.enable(false,for:otherEndpoint); XCTAssertFalse(ledger.enabled(for:alice))
    }
    func testGenericPushAndResolvedHint() {
        for kind in ["reminder","resolved"] {
            XCTAssertEqual(ReminderOccurrence.push(["lifestream":["version":1,"kind":kind,"key":item+"/4"]])?.0.rawValue,kind)
        }
        for bad in [["version":true,"kind":"reminder","key":item+"/1"], ["version":2,"kind":"reminder","key":item+"/1"],["version":1,"kind":"other","key":item+"/1"],["version":1,"kind":"resolved","key":"bad"],["version":1,"kind":"reminder","key":item+"/1","text":"invalid"]] as [[String:Any]] {
            XCTAssertNil(ReminderOccurrence.push(["lifestream":bad]))
        }
    }
    func testReceiptAndDismissAreExclusiveAndSafeToRetry() async throws {
        let key = item+"/1"
        var actions = [String]()
        let api = ReminderAPI(assistant:assistant,client:client) { path,body in
            XCTAssertEqual(path,"/api/runtime/v1/reminder-display")
            XCTAssertEqual(body["clientId"] as? String,self.client.uuidString.lowercased())
            XCTAssertEqual(body["assistantId"] as? String,self.assistant.uuidString.lowercased())
            XCTAssertFalse(body["shown"] != nil && body["dismiss"] != nil)
            actions.append(body["shown"] != nil ? "shown" : body["dismiss"] != nil ? "dismiss" : "poll")
            return try ReminderHTTPReply(200,self.data(["cards":[],"activeKeys":body["dismiss"] == nil ? [key] : []]))
        }
        _ = try await api.display()
        let shown = try await api.display(.shown(key))
        XCTAssertTrue(shown.activeKeys.contains(key))
        for _ in 1...2 { let resolved = try await api.display(.dismiss(key)); XCTAssertTrue(resolved.activeKeys.isEmpty) }
        XCTAssertEqual(actions,["poll","shown","dismiss","dismiss"])
    }
    func testFailuresRemainFailures() async {
        for code in [401,403,500,200] {
            let api = ReminderAPI(assistant:assistant,client:client) { _,_ in ReminderHTTPReply(code,Data("{}".utf8)) }
            do { _ = try await api.display(); XCTFail("Invalid success") } catch {}
        }
        let offline = ReminderAPI(assistant:assistant,client:client) { _,_ in throw ReminderFailure.unavailable }
        do { _ = try await offline.display(); XCTFail("Invalid success") } catch {}
    }
    func testStatusRotationConflictAndUnregister() async throws {
        var calls = [String](), tokens = [String](), rev = 3, registered = false, conflict = true
        let api = ReminderAPI(assistant:assistant,client:client) { path,body in
            XCTAssertEqual(path,"/api/runtime/v1/reminder-device")
            XCTAssertNil(body["clientId"]); XCTAssertNil(body["owner"]); XCTAssertNil(body["endpointId"])
            XCTAssertEqual(body["version"] as? Int,1)
            let op = try XCTUnwrap(body["operation"] as? String); calls.append(op)
            if op == "status" { XCTAssertEqual(Set(body.keys),["version","assistantId","operation"]) }
            else {
                XCTAssertEqual(body["expectedRevision"] as? Int,rev)
                if conflict { conflict = false; rev += 1; return ReminderHTTPReply(409,Data()) }
                registered = op == "register"; rev += 1
                if registered {
                    tokens.append(try XCTUnwrap(body["token"] as? String)); XCTAssertEqual(body["environment"] as? String,"sandbox")
                    XCTAssertEqual(body["topic"] as? String,"synthetic.topic")
                } else { XCTAssertNil(body["token"]) }
            }
            return try ReminderHTTPReply(200,self.data(["version":1,"registered":registered,"revision":rev,"provider":"unavailable"]))
        }
        for token in [Data([0xfa,1]),Data([0x10])] {
            let r = try await api.device(.register(token:token,environment:"sandbox",topic:"synthetic.topic"))
            XCTAssertTrue(r.registered);XCTAssertEqual(r.provider,.unavailable)
        }
        let unregistered = try await api.device(.unregister); XCTAssertFalse(unregistered.registered)
        _ = try await api.device(.unregister)
        XCTAssertEqual(calls,["status","register","status","register","status","register","status","unregister","status"])
        XCTAssertEqual(tokens,["fa01","10"])
    }
}
