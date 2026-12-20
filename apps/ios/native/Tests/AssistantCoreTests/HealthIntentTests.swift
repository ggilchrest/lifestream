import XCTest
@testable import AssistantCore

final class HealthIntentTests: XCTestCase {
    private let scope = HealthIntentScope(origin:"https://example.invalid", owner:UUID(), endpoint:UUID(), assistant:UUID())
    private var dir: URL!
    private var journal: HealthIntentJournal!
    override func setUp() {
        dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        journal = HealthIntentJournal(directory:dir.appendingPathComponent("settings"))
    }
    override func tearDown() { try? FileManager.default.removeItem(at:dir) }
    private func receipt(_ requested: Bool, _ revision: Int, feed: String? = nil) throws -> HealthPreferenceReceipt {
        let obj: [String:Any] = ["requested":requested,"effective":requested,"revision":revision,"source":NSNull(),
                                 "feed":feed ?? (requested ? "preparing" : "off")]
        return try HealthPreferenceReceipt.parse(JSONSerialization.data(withJSONObject:obj))
    }

    func testSaveBeforeSeedThenRetryExactCommandAcrossRelaunch() throws {
        var calls: [(HealthIntentOperation?, (HealthIntentWorker.Reply)->Void)] = []
        func process() -> HealthIntentWorker {
            HealthIntentWorker(journal:HealthIntentJournal(directory:dir.appendingPathComponent("settings")),authorized:{ _ in true },
                               send:{ _,op,reply in calls.append((op,reply)) },confirmed:{ _,_,_ in },fence:{_ in},retry:{_ in})
        }
        let first = process(), saved = try first.set(true,scope:scope)
        XCTAssertEqual(saved.desired,true); XCTAssertNil(saved.effective)
        XCTAssertNil(calls[0].0); XCTAssertNil(saved.pending?.revision)
        for _ in 0..<5 { first.wake(scope) }; XCTAssertEqual(calls.count,1)
        calls[0].1(.success(try receipt(false,12)))
        let submitted = try XCTUnwrap(calls[1].0)
        XCTAssertEqual(submitted.revision,13); XCTAssertEqual(submitted,journalRecord().pending)
        calls[1].1(.transient)
        let next = process(); next.wake(scope)
        XCTAssertEqual(submitted,calls[2].0)
        let one = try HealthPreferenceReceipt.request(assistant:scope.assistant,operation:submitted)
        XCTAssertEqual(one,try HealthPreferenceReceipt.request(assistant:scope.assistant,operation:calls[2].0))
        calls[2].1(.success(try receipt(true,13)))
        XCTAssertEqual(journalRecord().effective,true); XCTAssertNil(journalRecord().pending)
    }

    func testLateOnCannotOverrideImmediateOffOrRestartWork() throws {
        var calls: [(HealthIntentOperation?, (HealthIntentWorker.Reply)->Void)] = []
        var feeds = 0, fences = 0
        let worker = HealthIntentWorker(journal:journal,authorized:{ _ in true },send:{ _,op,reply in calls.append((op,reply)) },
            confirmed:{ _,row,_ in if row.canCollect { feeds += 1 } },fence:{ _ in fences += 1 },retry:{_ in})
        worker.wake(scope);calls[0].1(.success(try receipt(false,2)))
        _ = try worker.set(true,scope:scope); _ = try worker.set(true,scope:scope)
        XCTAssertEqual(calls.count,2)
        let off = try worker.set(false,scope:scope)
        XCTAssertFalse(off.canCollect); XCTAssertEqual(off.pending?.revision,4)
        calls[1].1(.success(try receipt(true,3)))
        XCTAssertEqual(journalRecord().pending,off.pending); XCTAssertEqual(feeds,0)
        calls[2].1(.success(try receipt(false,4))); XCTAssertFalse(journalRecord().canCollect)
        XCTAssertGreaterThanOrEqual(fences,2)
    }

    func testConflictReadsWinnerWithoutRenumberingAndLegacyMigration() throws {
        var calls: [(HealthIntentOperation?,(HealthIntentWorker.Reply)->Void)] = []
        let worker = HealthIntentWorker(journal:journal,authorized:{_ in true},send:{_,op,reply in calls.append((op,reply))},
                                      confirmed:{_,_,_ in},fence:{_ in},retry:{_ in})
        worker.wake(scope);calls[0].1(.success(try receipt(true,0)))
        XCTAssertEqual(journalRecord().effective,true)
        _ = try worker.set(false,scope:scope);calls[1].1(.conflict)
        XCTAssertNil(calls[2].0)
        calls[2].1(.transient)
        worker.invalidate(); worker.wake(scope)
        XCTAssertNil(calls[3].0, "lost conflict read retries only status")
        calls[3].1(.success(try receipt(true,7)))
        XCTAssertEqual(calls.count,4); XCTAssertEqual(journalRecord().desired,true)
        XCTAssertNil(journalRecord().pending); XCTAssertEqual(journalRecord().serverRevision,7)
    }

    func testContextChangeRefusesReadbackAndLateCallback() throws {
        var allowed = true, reply: ((HealthIntentWorker.Reply)->Void)?
        let worker = HealthIntentWorker(journal:journal,authorized:{_ in allowed},send:{_,_,done in reply=done},
                                      confirmed:{_,_,_ in XCTFail("stale confirmation")},fence:{_ in},retry:{_ in})
        _ = try worker.set(true,scope:scope)
        allowed=false;worker.invalidate();reply?(.success(try receipt(true,4)))
        XCTAssertThrowsError(try worker.set(false,scope:scope))
        XCTAssertNil(journalRecord().effective)
        let separated = [HealthIntentScope(origin:"https://other.invalid",owner:scope.owner,endpoint:scope.endpoint,assistant:scope.assistant),
                         HealthIntentScope(origin:scope.origin,owner:UUID(),endpoint:scope.endpoint,assistant:scope.assistant),
                         HealthIntentScope(origin:scope.origin,owner:scope.owner,endpoint:UUID(),assistant:scope.assistant),
                         HealthIntentScope(origin:scope.origin,owner:scope.owner,endpoint:scope.endpoint,assistant:UUID())]
        for other in separated { XCTAssertNil(try journal.read(other).desired) }
    }

    func testMalformedWireCannotGrantOrEraseState() throws {
        for object: [String:Any] in [
            ["requested":1,"effective":true,"revision":1,"feed":"off","source":NSNull()],
            ["requested":true,"effective":true,"revision":1.25,"feed":"off","source":NSNull()],
            ["requested":true,"effective":true,"revision":1,"feed":"ready","source":NSNull()],
            ["requested":true,"effective":true,"revision":1,"feed":"unknown","source":NSNull()]
        ] { XCTAssertThrowsError(try HealthPreferenceReceipt.parse(JSONSerialization.data(withJSONObject:object))) }
        var reply: ((HealthIntentWorker.Reply)->Void)?
        let worker=HealthIntentWorker(journal:journal,authorized:{_ in true},send:{_,_,done in reply=done},
            confirmed:{_,_,_ in},fence:{_ in},retry:{_ in})
        _ = try worker.set(true,scope:scope); reply?(.rejected("ambiguous_health_source"))
        XCTAssertEqual(journalRecord().reason,"ambiguous_health_source"); XCTAssertFalse(journalRecord().canCollect)
    }
    func testOnlyAuthorizedSettingsAreOpenedAndFailedSaveNeverSubmits() throws {
        let other = HealthIntentScope(origin:scope.origin,owner:scope.owner,endpoint:scope.endpoint,assistant:UUID())
        _ = try journal.set(true,scope:scope); _ = try journal.set(false,scope:other)
        XCTAssertEqual(try journal.records(origin:scope.origin,owner:scope.owner,endpoint:scope.endpoint,assistants:[scope.assistant]).map(\.scope),[scope])
        XCTAssertTrue(try journal.records(origin:scope.origin,owner:UUID(),endpoint:scope.endpoint,assistants:[scope.assistant]).isEmpty)
        let unwritable = dir.appendingPathComponent("ordinary-file")
        try Data([0]).write(to:unwritable)
        let broken = HealthIntentWorker(journal: HealthIntentJournal(directory:unwritable), authorized:{_ in true},
            send:{_,_,_ in XCTFail("submit before persistence")},confirmed:{_,_,_ in XCTFail()},fence:{_ in},retry:{_ in})
        XCTAssertThrowsError(try broken.set(true,scope:scope))
    }

    func testHealthKitSheetOnlyForExplicitCurrentForegroundIntent() {
        for explicit in [true,false] {
            for state: HealthIntentAuthorization.Status in [.unnecessary,.shouldRequest,.unknown] {
                var calls = 0, reason: String?, completed = false
                HealthIntentAuthorization.prepare(available:true,current:{true},explicitForegroundAction:{explicit},
                    status:{ $0(state) },request:{ done in calls += 1;done(false) },
                    completion:{ reason = $0;completed = true })
                XCTAssertTrue(completed)
                XCTAssertEqual(calls,explicit && state == .shouldRequest ? 1 : 0)
                XCTAssertEqual(reason,state == .unnecessary ? nil : state == .unknown ? "healthkit_unavailable" : "healthkit_action_required")
            }
        }
        var current = true, callback: ((HealthIntentAuthorization.Status)->Void)?
        HealthIntentAuthorization.prepare(available:true,current:{current},explicitForegroundAction:{true},
            status:{callback = $0},request:{ _ in XCTFail("stale prompt") },completion:{ _ in XCTFail("stale completion") })
        current = false;callback?(.shouldRequest)
        var reason: String?
        HealthIntentAuthorization.prepare(available:false,current:{true},explicitForegroundAction:{true},
            status:{_ in XCTFail("unavailable SDK")},request:{_ in XCTFail("unavailable SDK")},completion:{reason=$0})
        XCTAssertEqual(reason,"healthkit_unavailable")
    }
    private func journalRecord() -> HealthIntentRecord { try! journal.read(scope) }
}
