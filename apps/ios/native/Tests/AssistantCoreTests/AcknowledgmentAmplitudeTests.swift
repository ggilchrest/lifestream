import XCTest
@testable import AssistantCore

final class AcknowledgmentAmplitudeTests: XCTestCase {
    func testActualFinalPCMProducesCanonicalCoalescedClassesAndTail() throws {
        // 0, 0.03, 0.10, 0.25, 0.25, and a fractional final window.
        var pcm = Data()
        for (sample, count) in [(Int16(0),960),(Int16(1000),960),(Int16(3200),960),(Int16(8192),1920),(Int16(0),17)] {
            let raw = UInt16(bitPattern: sample)
            for _ in 0..<count {
                pcm.append(UInt8(raw & 255))
                pcm.append(UInt8(raw >> 8))
            }
        }
        let samples = try PlaybackPCM.decodeAcknowledgment(pcm, samples: pcm.count / 2)
        let expected: [AcknowledgmentAmplitude.Interval] = [
            .init(startMs:0,endMs:20,cue:"rest"),
            .init(startMs:20,endMs:40,cue:"low"),
            .init(startMs:40,endMs:60,cue:"medium"),
            .init(startMs:60,endMs:100,cue:"high"),
            .init(startMs:100,endMs:Double(4817)/48,cue:"rest")
        ]
        XCTAssertEqual(AcknowledgmentAmplitude.intervals(samples), expected)
        XCTAssertTrue(AcknowledgmentAmplitude.validates(expected,samples:samples))
        var wrongClass = expected
        wrongClass[1] = .init(startMs:20,endMs:40,cue:"high")
        XCTAssertFalse(AcknowledgmentAmplitude.validates(wrongClass,samples:samples))
        var gap = expected
        gap[1] = .init(startMs:21,endMs:40,cue:"low")
        XCTAssertFalse(AcknowledgmentAmplitude.validates(gap,samples:samples))
        XCTAssertFalse(AcknowledgmentAmplitude.validates(Array(expected.dropLast()),samples:samples))
        XCTAssertNil(AcknowledgmentAmplitude.interval(["startMs":false,"endMs":true,"cue":"rest"]))
        XCTAssertNil(AcknowledgmentAmplitude.interval(["startMs":0,"endMs":20,"cue":"unknown"]))
        XCTAssertNil(AcknowledgmentAmplitude.intervals([]))
        XCTAssertNil(AcknowledgmentAmplitude.intervals([Float.nan]))
    }
}
