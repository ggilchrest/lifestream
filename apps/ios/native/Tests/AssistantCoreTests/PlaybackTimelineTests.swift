import XCTest
@testable import AssistantCore

final class PlaybackTimelineTests:XCTestCase {
    func metadata(_ id:String, segment:String="first", start:Int=0, revision:Int=7) -> [String:Any] {
        ["interactionTraceId":"turn","endpointId":"phone","segmentId":segment,"frameId":id,
         "outputOwner":"owner","voiceRevision":revision,"mappingRevision":"v1","adapterRevision":1,"adapterId":"test",
         "mode":"timed","cueSet":"lips","timeOrigin":"segment-start","sampleRateHz":48000,
         "sampleOffset":start,"sampleCount":4800,"toleranceMs":8,"offsetMs":1,"driftMs":0,
         "cues":[["cue":"A","startSample":start,"endSample":start+4800]],"unknown":"PRIVATE"]
    }
    func testFramesStayOnTheirOwnSegmentUntilActuallyPlayed() {
        var clock=PlaybackTimeline()
        clock.begin(generation:1,trace:"turn",endpoint:"phone")
        for i in 0..<3 {
            let id="frame-\(i)",segment=i==2 ? "second":"first",offset=i==1 ? 4800:0
            clock.append(generation:1,segment:segment,frame:id,offset:offset,count:4800,amplitude:0.5,
                         timing:metadata(id,segment:segment,start:offset))
        }
        XCTAssertNil(clock.sample(generation:1,playerSample:nil))
        XCTAssertNil(clock.sample(generation:2,playerSample:0))
        let first=clock.sample(generation:1,playerSample:9459)
        XCTAssertEqual(first?["segmentId"] as? String,"first")
        XCTAssertEqual(first?["sampleOffset"] as? Int,9459)
        XCTAssertEqual(first?["frameOffset"] as? Int,4800)
        XCTAssertNil((first?["timing"] as? [String:Any])?["unknown"])
        XCTAssertEqual((first?["timing"] as? [String:Any])?["mode"] as? String,"timed")
        let second=clock.sample(generation:1,playerSample:9630)
        XCTAssertEqual(second?["segmentId"] as? String,"second")
        XCTAssertEqual(second?["sampleOffset"] as? Int,30)
        XCTAssertNil(clock.sample(generation:1,playerSample:9459))
        XCTAssertNil(clock.sample(generation:1,playerSample:14400))
        clock.retire(generation:2)
        XCTAssertNil(clock.sample(generation:1,playerSample:9700))
        clock.begin(generation:1,trace:"old",endpoint:"phone")
        XCTAssertNil(clock.sample(generation:1,playerSample:9700))
    }
    func testStarvationRebasesTheNativeClockAndLateCallbacksCannotRestartIt(){
        var clock=PlaybackTimeline()
        clock.begin(generation:5,trace:"turn",endpoint:"phone")
        clock.append(generation:5,segment:"first",frame:"one",offset:0,count:4800,amplitude:0.2,timing:metadata("one"))
        let start=clock.sample(generation:5,playerSample:42)
        clock.drained(generation:5,playerSample:5120)
        XCTAssertNil(clock.sample(generation:5,playerSample:5120))
        clock.append(generation:5,segment:"first",frame:"two",offset:4800,count:4800,amplitude:0.3,timing:metadata("two",start:4800))
        XCTAssertNil(clock.sample(generation:5,playerSample:4700))
        let current=clock.sample(generation:5,playerSample:5220)
        XCTAssertEqual(current?["sampleOffset"] as? Int,4900)
        XCTAssertNotEqual(start?["playbackEpoch"] as? Int,current?["playbackEpoch"] as? Int)
        clock.retire(generation:6)
        clock.append(generation:5,segment:"first",frame:"late",offset:9600,count:4800,amplitude:1,timing:metadata("late",start:9600))
        XCTAssertNil(clock.sample(generation:5,playerSample:10000))
    }
    func testMalformedOrChangedTimingDoesNotDisplaceActualAmplitude(){
        for change in [["endpointId":"other"],["voiceRevision":99],["outputOwner":"retired"],["sampleRateHz":24000],
                       ["frameId":"expired"],["cueSet":"changed"],["driftMs":34],["toleranceMs":NSNull()]] as [[String:Any]]{
            var clock=PlaybackTimeline()
            clock.begin(generation:2,trace:"turn",endpoint:"phone")
            clock.append(generation:2,segment:"first",frame:"one",offset:0,count:4800,amplitude:0.1,timing:metadata("one"))
            let changed=metadata("two",start:4800).merging(change){_,new in new}
            clock.append(generation:2,segment:"first",frame:"two",offset:4800,count:4800,amplitude:0.4,timing:changed)
            let sample=clock.sample(generation:2,playerSample:4900)
            XCTAssertEqual(sample?["amplitude"] as? Float,0.4)
            XCTAssertNil(sample?["timing"])
        }
    }
}
