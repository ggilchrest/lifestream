import XCTest
@testable import AssistantCore

final class AcknowledgmentFenceTests: XCTestCase {
    func testPreparedClipBoundDoesNotWidenWireFrameAdmission() throws {
        let pcm=Data(repeating: 0,count: 288_000)
        XCTAssertEqual(try PlaybackPCM.decodeAcknowledgment(pcm,samples:144_000).count,144_000)
        XCTAssertThrowsError(try PlaybackPCM.decode(pcm,samples:144_000))
        XCTAssertThrowsError(try PlaybackPCM.decodeAcknowledgment(pcm,samples:144_001))
        XCTAssertThrowsError(try PlaybackPCM.decodeAcknowledgment(Data(),samples:1))
    }
    func testConsumesOfferAndFencesOldCallback() throws {
        var fence = AcknowledgmentFence()
        fence.begin(trace: "a", generation: 1)
        let ticket = try XCTUnwrap(fence.offer(trace: "a", generation: 1, wireGeneration: "a"))
        XCTAssertTrue(fence.permits(ticket))
        XCTAssertNil(fence.offer(trace: "a", generation: 1, wireGeneration: "a"))
        fence.begin(trace: "b", generation: 2)
        XCTAssertFalse(fence.permits(ticket))
        XCTAssertFalse(fence.retire(trace: "a", generation: 2, wireGeneration: "a"))
        XCTAssertNotNil(fence.offer(trace: "b", generation: 2, wireGeneration: nil))
    }
    func testLookupSettlementRetractsOnlyUnrenderedCue() throws {
        var fence = AcknowledgmentFence()
        fence.begin(trace: "a", generation: 1)
        let pending = try XCTUnwrap(fence.offer(trace: "a", generation: 1, wireGeneration: "a"))
        XCTAssertTrue(fence.retire(trace: "a", generation: 1, wireGeneration: "a", lookupSettled: true, rendered: false))
        XCTAssertFalse(fence.permits(pending))

        fence.begin(trace: "b", generation: 2)
        let playing = try XCTUnwrap(fence.offer(trace: "b", generation: 2, wireGeneration: "b"))
        XCTAssertFalse(fence.retire(trace: "b", generation: 2, wireGeneration: "b", lookupSettled: true, rendered: true))
        XCTAssertTrue(fence.permits(playing))
        XCTAssertNil(fence.offer(trace: "b", generation: 2, wireGeneration: "b"))
        XCTAssertFalse(fence.retire(trace: "b", generation: 1, wireGeneration: "b"))
        XCTAssertTrue(fence.permits(playing))
        XCTAssertTrue(fence.retire(trace: "b", generation: 2, wireGeneration: "b"))
        XCTAssertFalse(fence.permits(playing))
    }
    func testAnswerReadinessClosesEligibilityButKeepsRenderedCueUntilStart() throws {
        var fence = AcknowledgmentFence()
        var answer = PlaybackBuffer()
        fence.begin(trace:"turn",generation:1)
        answer.begin(generation:1)
        let cue = try XCTUnwrap(fence.offer(trace:"turn",generation:1,wireGeneration:"turn"))
        XCTAssertFalse(fence.closeEligibility(trace:"turn",generation:1,wireGeneration:"turn",rendered:true))
        XCTAssertTrue(fence.permits(cue))
        XCTAssertNil(fence.offer(trace:"turn",generation:1,wireGeneration:"turn"))
        for index in 0..<3 {
            _ = try answer.enqueue(samples:4800,generation:1,at:Double(index)/100)
            XCTAssertEqual(answer.playbackAction(generation:1,at:Double(index)/100),.none)
            XCTAssertFalse(fence.closeEligibility(trace:"turn",generation:1,wireGeneration:nil,rendered:true))
            XCTAssertTrue(fence.permits(cue))
        }
        _ = try answer.enqueue(samples:4800,generation:1,at:0.04)
        XCTAssertEqual(answer.playbackAction(generation:1,at:0.04),.start)
        fence.invalidate() // host stops cue only, immediately before answer.play
        XCTAssertFalse(fence.permits(cue))
        XCTAssertEqual(answer.queuedSamples,19_200)
        XCTAssertTrue(answer.isPlaying)
    }
    func testAnswerReadinessRetractsUnrenderedAndCancelRevokesRendered() throws {
        var fence = AcknowledgmentFence()
        fence.begin(trace:"pending",generation:1)
        let pending = try XCTUnwrap(fence.offer(trace:"pending",generation:1,wireGeneration:nil))
        XCTAssertTrue(fence.closeEligibility(trace:"pending",generation:1,wireGeneration:nil,rendered:false))
        XCTAssertFalse(fence.permits(pending))
        fence.begin(trace:"rendering",generation:2)
        let playing = try XCTUnwrap(fence.offer(trace:"rendering",generation:2,wireGeneration:nil))
        XCTAssertFalse(fence.closeEligibility(trace:"rendering",generation:2,wireGeneration:nil,rendered:true))
        XCTAssertTrue(fence.permits(playing))
        XCTAssertTrue(fence.retire(trace:"rendering",generation:2,wireGeneration:nil))
        XCTAssertFalse(fence.permits(playing))
        fence.begin(trace:"noOffer",generation:3)
        XCTAssertTrue(fence.closeEligibility(trace:"noOffer",generation:3,wireGeneration:nil,rendered:false))
        XCTAssertNil(fence.offer(trace:"noOffer",generation:3,wireGeneration:nil))
    }
    func testRetirementBeforeOfferAndInvalidation() throws {
        var fence = AcknowledgmentFence()
        fence.begin(trace: "a", generation: 1)
        XCTAssertTrue(fence.retire(trace: "a", generation: 1, wireGeneration: "a"))
        XCTAssertNil(fence.offer(trace: "a", generation: 1, wireGeneration: "a"))
        fence.begin(trace: "b", generation: 2)
        XCTAssertNil(fence.offer(trace: "b", generation: 2, wireGeneration: "a"))
        let ticket = try XCTUnwrap(fence.offer(trace: "b", generation: 2, wireGeneration: "b"))
        fence.invalidate()
        XCTAssertFalse(fence.permits(ticket))
    }
}
