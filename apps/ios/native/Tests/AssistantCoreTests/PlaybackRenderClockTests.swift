#if canImport(AVFoundation)
import AVFoundation
import XCTest
@testable import AssistantCore

final class PlaybackRenderClockTests: XCTestCase {
    func testInvalidNodeTimestampNeverInvokesObjectiveCConversion() {
        var conversions = 0
        let hostOnly = AVAudioTime(hostTime: AVAudioTime.hostTime(forSeconds: 1))
        let sampleOnly = AVAudioTime(sampleTime: 0, atRate: 48_000)
        // A non-nil valid host-only or sample-only time is still insufficient.
        XCTAssertTrue(hostOnly.isHostTimeValid)
        XCTAssertFalse(hostOnly.isSampleTimeValid)
        XCTAssertTrue(sampleOnly.isSampleTimeValid)
        XCTAssertFalse(sampleOnly.isHostTimeValid)
        for time in [nil, hostOnly, sampleOnly] as [AVAudioTime?] {
            XCTAssertNil(PlaybackRenderClock.sample(nodeTime: time, maximumSamples: 960) { _ in
                conversions += 1
                return sampleOnly
            })
        }
        XCTAssertEqual(conversions, 0)
    }

    func testReturnedPlayerTimeRequiresValidRateAndInBoundsOffset() {
        let node = AVAudioTime(hostTime: AVAudioTime.hostTime(forSeconds: 1), sampleTime: 100, atRate: 48_000)
        let hostOnly = AVAudioTime(hostTime: AVAudioTime.hostTime(forSeconds: 1))
        for time in [
            nil,
            hostOnly,
            AVAudioTime(sampleTime: -1, atRate: 48_000),
            AVAudioTime(sampleTime: 960, atRate: 48_000),
            AVAudioTime(sampleTime: 1, atRate: 44_100)
        ] as [AVAudioTime?] {
            XCTAssertNil(PlaybackRenderClock.sample(nodeTime: node, maximumSamples: 960) { _ in time })
        }
        let valid = AVAudioTime(sampleTime: 959, atRate: 48_000)
        XCTAssertEqual(PlaybackRenderClock.sample(nodeTime: node, maximumSamples: 960) { _ in valid }?.offset, 959)
        XCTAssertNil(PlaybackRenderClock.sample(nodeTime: node, maximumSamples: 0) { _ in
            XCTFail("Empty output cannot request a player timestamp")
            return valid
        })
    }

    func testActualOfflineNodesBeforeFirstRenderRetireCueAndKeepAnswer() throws {
        // Manual rendering never opens hardware or microphone. Exercise the
        // same shared clock function that NativeVoice snapshot and meter use.
        let engine = AVAudioEngine(), cue = AVAudioPlayerNode(), answer = AVAudioPlayerNode()
        let format = try XCTUnwrap(AVAudioFormat(standardFormatWithSampleRate: 48_000, channels: 1))
        try engine.enableManualRenderingMode(.offline, format: format, maximumFrameCount: 512)
        engine.attach(cue); engine.attach(answer)
        engine.connect(cue, to: engine.mainMixerNode, format: format)
        engine.connect(answer, to: engine.mainMixerNode, format: format)
        try engine.start()
        defer { cue.stop(); answer.stop(); engine.stop() }
        let buffer = try XCTUnwrap(AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 960))
        buffer.frameLength = 960
        for index in 0..<960 { buffer.floatChannelData![0][index] = 0.4 }
        var fence = AcknowledgmentFence()
        fence.begin(trace: "fixture", generation: 1)
        let ticket = try XCTUnwrap(fence.offer(trace: "fixture", generation: 1, wireGeneration: "fixture"))
        cue.scheduleBuffer(buffer, completionHandler: nil)
        cue.play()
        // Actual pre-render snapshot: a non-nil invalid AVAudioTime must not
        // reach playerTime; a scheduled cue is not rendered presentation.
        let cueClock = PlaybackRenderClock.sample(player: cue, maximumSamples: 960)
        XCTAssertNil(cueClock)
        XCTAssertTrue(fence.retire(trace: "fixture", generation: 1, wireGeneration: "fixture", lookupSettled: true, rendered: cueClock != nil))
        XCTAssertFalse(fence.permits(ticket))
        cue.stop()
        XCTAssertNil(PlaybackRenderClock.sample(player: cue, maximumSamples: 960))

        // Answer clock can also be queried before first render; failure to
        // observe it must not stop, pause or drain the answer player's PCM.
        answer.scheduleBuffer(buffer, completionHandler: nil)
        answer.play()
        XCTAssertNil(PlaybackRenderClock.sample(player: answer, maximumSamples: 960))
        let output = try XCTUnwrap(AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 512))
        XCTAssertEqual(try engine.renderOffline(512, to: output), .success)
        XCTAssertEqual(output.frameLength, 512)
        XCTAssertEqual(output.floatChannelData![0][0], 0.4, accuracy: 0.00001)
        answer.stop()
        engine.stop()
        fence.invalidate()
        XCTAssertFalse(fence.permits(ticket))
        XCTAssertNil(PlaybackRenderClock.sample(player: answer, maximumSamples: 960))
        XCTAssertNil(PlaybackRenderClock.sample(player: cue, maximumSamples: 960))
    }
}
#endif
