import XCTest
@testable import AssistantCore
final class VoiceProtocolTests: XCTestCase {
    func testOnlyReadOnlyConversationOperationsAvoidSessionRetirement() throws {
        let path="/api/runtime/v1/conversations"
        func encoded(_ operation:String,extra:Bool=false) throws -> String {
            let pin=["schemaId":"example","schemaVersion":"1.0.0","digest":"test"]
            var request:[String:Any]=["operation":operation,"operationId":UUID().uuidString,"schemaVersion":"1.0.0","payload":[String:String]()]
            if extra{request["idempotencyKey"]=UUID().uuidString}
            let data=try JSONSerialization.data(withJSONObject:["producerPin":pin,"request":request])
            return String(decoding:data,as:UTF8.self)
        }
        for operation in ["list","page","getOperation","lookupSubmission","unsettledSubmissions"] {
            let body=try encoded(operation)
            XCTAssertTrue(EndpointPolicy.isConversationRead(path,method:"POST",body:body))
            XCTAssertFalse(EndpointPolicy.isConversationRead(path,method:"GET",body:body))
            XCTAssertFalse(EndpointPolicy.isConversationRead(path+"/select",method:"POST",body:body))
            XCTAssertFalse(EndpointPolicy.isConversationRead(path,method:"POST",body:try encoded(operation,extra:true)))
        }
        for operation in ["create","pin","unpin","rename","archive","restore","erase","select","unknown","PAGE"] {
            XCTAssertFalse(EndpointPolicy.isConversationRead(path,method:"POST",body:try encoded(operation)))
        }
        for invalid:String? in [nil,"","{}","{","[]",String(repeating:" ",count:16_384)+(try encoded("page"))] {
            XCTAssertFalse(EndpointPolicy.isConversationRead(path,method:"POST",body:invalid))
        }
    }

    func testChatChoicesAreAnExactReadOnlyPhoneRoute() {
        let path = "/api/runtime/v1/phone/assistants"
        XCTAssertTrue(EndpointPolicy.permits(path, method: "GET"))
        for verb in ["POST", "PUT", "PATCH", "DELETE"] {
            XCTAssertFalse(EndpointPolicy.permits(path, method: verb))
        }
        for suffix in ["/", "/drafts", "?assistantId=1", "/../settings"] {
            XCTAssertFalse(EndpointPolicy.permits(path + suffix, method: "GET"))
        }
        XCTAssertFalse(EndpointPolicy.permits("/api/runtime/v1/daily-context", method: "GET"))
    }

    func testEmailRoutesUseOnlyPrivateSignalsOriginalAndFeedback() {
        let root="/api/runtime/v1/email/"
        XCTAssertTrue(EndpointPolicy.permits(root+"signals",method:"GET"))
        for operation in ["original","feedback","acknowledge"] {
            XCTAssertTrue(EndpointPolicy.permits(root+operation,method:"POST"))
            XCTAssertTrue(EndpointPolicy.preservesAudience(root+operation,method:"POST"))
            XCTAssertFalse(EndpointPolicy.permits(root+operation,method:"GET"))
        }
        for operation in ["accounts","connect","preview","manage","test","oauth/start","signals?account=other"] {
            XCTAssertFalse(EndpointPolicy.permits(root+operation,method:"GET"))
            XCTAssertFalse(EndpointPolicy.permits(root+operation,method:"POST"))
        }
        XCTAssertFalse(EndpointPolicy.permits(root+"signals",method:"POST"))
    }
    func testEndpointDoesNotAllowCredentialOrTransportDowngrade() throws {
        for value in ["http://host.local", "https://user:secret@host.local", "https://host.local/path", "https://host.local?token=a", "file:///tmp/app"] { XCTAssertThrowsError(try EndpointPolicy.validate(value)) }
        XCTAssertEqual(try EndpointPolicy.validate("https://host.local:443").host, "host.local")
        XCTAssertThrowsError(try EndpointPolicy.validate("http://127.0.0.1:43182"))
        XCTAssertNoThrow(try EndpointPolicy.validate("http://127.0.0.1:43182", allowLoopback: true))
        XCTAssertFalse(EndpointPolicy.permits("/api/runtime/v1/presentation/resources/a/../secret", method: "GET"))
        XCTAssertFalse(EndpointPolicy.permits("/api/admin/v1/assistants", method: "POST"))
        XCTAssertFalse(EndpointPolicy.permits("/api/runtime/v1/presentation/resources/sample/model.glb", method: "GET"))
        XCTAssertFalse(EndpointPolicy.permits("/api/runtime/v1/presentation", method: "POST"))
        XCTAssertTrue(EndpointPolicy.permits("/api/runtime/v1/presentation/mouth-settings", method: "GET"))
        XCTAssertFalse(EndpointPolicy.permits("/api/runtime/v1/presentation/mouth-settings", method: "POST"))
    }
    func testHistoryRequestsKeepTheAudienceNeededForServerAdmission() {
        XCTAssertTrue(EndpointPolicy.preservesAudience("/api/runtime/v1/conversations",method:"POST"))
        XCTAssertTrue(EndpointPolicy.preservesAudience("/api/runtime/v1/conversations/select",method:"POST"))
        XCTAssertTrue(EndpointPolicy.preservesAudience("/api/runtime/v1/conversations/reactions",method:"POST"))
        XCTAssertFalse(EndpointPolicy.preservesAudience("/api/runtime/v1/conversations/message",method:"POST"))
        XCTAssertTrue(EndpointPolicy.preservesAudience("/api/runtime/v1/list-surfaces",method:"POST"))
        XCTAssertFalse(EndpointPolicy.preservesAudience("/api/runtime/v1/session-context",method:"POST"))
        XCTAssertFalse(EndpointPolicy.preservesAudience("/api/auth/v1/sign-out",method:"POST"))
        XCTAssertFalse(EndpointPolicy.preservesAudience("/api/runtime/v1/conversations/erase",method:"POST"))
        XCTAssertFalse(EndpointPolicy.preservesAudience("/api/runtime/v1/conversations",method:"GET"))
    }
    func testHistoryRoutesAreNarrowlyAllowedForPostOnly() {
        XCTAssertTrue(EndpointPolicy.permits("/api/runtime/v1/conversations", method: "POST"))
        XCTAssertTrue(EndpointPolicy.permits("/api/runtime/v1/conversations/select", method: "POST"))
        XCTAssertTrue(EndpointPolicy.permits("/api/runtime/v1/conversations/reactions", method: "POST"))
        XCTAssertFalse(EndpointPolicy.permits("/api/runtime/v1/conversations/reactions", method: "GET"))
        XCTAssertFalse(EndpointPolicy.permits("/api/runtime/v1/conversations/message", method: "POST"))
        XCTAssertTrue(EndpointPolicy.permits("/api/runtime/v1/list-surfaces",method:"POST"))
        XCTAssertFalse(EndpointPolicy.permits("/api/runtime/v1/list-surfaces",method:"GET"))
        XCTAssertFalse(EndpointPolicy.permits("/api/runtime/v1/list-surfaces/other",method:"POST"))
        XCTAssertFalse(EndpointPolicy.permits("/api/runtime/v1/conversations/erase", method: "POST"))
        XCTAssertFalse(EndpointPolicy.permits("/api/runtime/v1/conversations", method: "GET"))
        XCTAssertFalse(EndpointPolicy.permits("/api/runtime/v1/conversations?other=1", method: "POST"))
    }
    func testVoiceRoutesAreStrictAndKeepAudienceForPreviewOwnership(){
        let id=UUID().uuidString,path="/api/admin/v1/assistants/\(id)/voices"
        XCTAssertTrue(EndpointPolicy.permits(path,method:"GET"));XCTAssertTrue(EndpointPolicy.permits(path,method:"POST"));XCTAssertTrue(EndpointPolicy.permits(path+"/activate",method:"POST"))
        for p in [path+"/remove",path+"/other",path+"?x=y",path.replacingOccurrences(of:id,with:"invalid")]{XCTAssertFalse(EndpointPolicy.permits(p,method:"POST"))}
        for p in [path,path+"/activate"]{XCTAssertTrue(EndpointPolicy.preservesAudience(p,method:"POST"))}
        XCTAssertFalse(EndpointPolicy.permits("/api/runtime/v1/tts",method:"POST"))
        XCTAssertFalse(EndpointPolicy.permits(path+"/activate",method:"GET"))
        let refs="/api/admin/v1/assistants/\(id)/voice-references";XCTAssertTrue(EndpointPolicy.permits(refs,method:"GET"));XCTAssertFalse(EndpointPolicy.permits(refs,method:"POST"));XCTAssertFalse(EndpointPolicy.permits(refs+"/other",method:"GET"));XCTAssertFalse(EndpointPolicy.permits("/api/runtime/v1/voice-reference-preview",method:"POST"))
    }
    func testPlaybackAccountingAndLateFrameFence() throws {
        let trace = UUID().uuidString; var stream = ReplyStream(); try stream.begin(trace)
        try stream.accept(trace: trace, segment: "a", sequence: 0, offset: 0, count: 4800, bytes: Data(count: 9600), queuedSamples: 0)
        XCTAssertThrowsError(try stream.accept(trace: trace, segment: "a", sequence: 0, offset: 0, count: 4800, bytes: Data(count: 9600), queuedSamples: 4800))
        try stream.finish(trace); XCTAssertThrowsError(try stream.accept(trace: trace, segment: "a", sequence: 1, offset: 4800, count: 1, bytes: Data(count: 2), queuedSamples: 0))
        stream.retire(); XCTAssertThrowsError(try stream.begin(trace)); XCTAssertNil(stream.trace)
    }
    func testPlaybackIsBoundedAndSegmentsCannotReplay() throws {
        var s=ReplyStream(); let t=UUID().uuidString; try s.begin(t)
        XCTAssertThrowsError(try s.accept(trace:t,segment:"a",sequence:0,offset:0,count:4800,bytes:Data(count:9600),queuedSamples:144000))
        try s.accept(trace:t,segment:"a",sequence:0,offset:0,count:1,bytes:Data(count:2),queuedSamples:0)
        try s.accept(trace:t,segment:"b",sequence:0,offset:0,count:1,bytes:Data(count:2),queuedSamples:0)
        XCTAssertThrowsError(try s.accept(trace:t,segment:"a",sequence:0,offset:0,count:1,bytes:Data(count:2),queuedSamples:0))
    }
    func testSpeechGateCommitsExactPCMAndResets() {
        var gate=SpeechGate(), frames=[Data](), began=0, committed:Int?
        for chunk in Array(repeating:Array(repeating:Float(0.1),count:1600),count:5)+Array(repeating:Array(repeating:Float(0),count:1600),count:7) {
            for event in gate.push(chunk) { switch event { case .began:began += 1;case .frame(let bytes):frames.append(bytes);case .commit(let sequence,let samples):XCTAssertEqual(sequence,frames.count);committed=samples;case .overflow:XCTFail("Unexpected overflow") } }
        }
        XCTAssertEqual(began,1);XCTAssertEqual(committed,frames.reduce(0){$0+$1.count/2});XCTAssertFalse(gate.speaking)
        XCTAssertTrue(gate.push(Array(repeating:0,count:1600)).isEmpty)
    }
    func testSettlementCloseFenceCompletesOnceAndFencesLateCallbacks(){
        var results=[Bool]();let sent=SettlementCloseFence{results.append($0)};sent.finish(true);sent.finish(false);XCTAssertEqual(results,[true])
        let timeout=SettlementCloseFence{results.append($0)};timeout.finish(false);timeout.finish(true);XCTAssertEqual(results,[true,false])
    }
    func testSynthetic600msPrerollComparisonCoversSoftOnset(){
        // Fixed-size synthetic comparison between the old and approved bounds.
        let signal=Array(repeating:Float(0.009),count:6400)+Array(repeating:Float(0.04),count:2560)
        let current=Array(signal.suffix(4800)),proposed=Array(signal.suffix(9600))
        XCTAssertEqual(current.filter{$0==0.009}.count,2240)
        XCTAssertEqual(proposed.filter{$0==0.009}.count,6400)
        XCTAssertEqual((9600-4800)*MemoryLayout<Int16>.size,9600)
    }
    func testSoftSyntheticOnsetIsPreservedByApprovedPreroll() {
        var gate=SpeechGate(),frames=[Data]()
        let signal=Array(repeating:Float(0.009),count:6400)+Array(repeating:Float(0.04),count:3200)+Array(repeating:Float(0),count:11200)
        for offset in stride(from:0,to:signal.count,by:320){for event in gate.push(Array(signal[offset..<min(offset+320,signal.count)])){if case .frame(let bytes)=event{frames.append(bytes)}}}
        let pcm=frames.reduce(into:Data()){$0.append($1)},values=pcm.withUnsafeBytes{raw in stride(from:0,to:raw.count,by:2).map{offset in Int16(littleEndian:raw.loadUnaligned(fromByteOffset:offset,as:Int16.self))}}
        let quiet=values.prefix{abs(Int($0)-295)<=2}.count
        XCTAssertEqual(quiet,6400,"The approved 600 ms total preroll retains the full 400 ms soft onset")
    }
    func testPrerollIsBoundedAndResetDiscardsPreviousUtterance() {
        var gate=SpeechGate(),frames=[Data]()
        XCTAssertTrue(gate.push(Array(repeating:Float(0.009),count:32000)).isEmpty,"Unqualified audio emits no frames");gate.reset()
        let signal=Array(repeating:Float(0.004),count:16000)+Array(repeating:Float(0.04),count:2560)+Array(repeating:Float(0),count:11200)
        for offset in stride(from:0,to:signal.count,by:320){for event in gate.push(Array(signal[offset..<min(offset+320,signal.count)])){if case .frame(let bytes)=event{frames.append(bytes)}}}
        let pcm=frames.reduce(into:Data()){$0.append($1)},values=pcm.withUnsafeBytes{raw in stride(from:0,to:raw.count,by:2).map{offset in Int16(littleEndian:raw.loadUnaligned(fromByteOffset:offset,as:Int16.self))}}
        XCTAssertEqual(values.prefix{abs(Int($0)-131)<=2}.count,7040,"600 ms total includes 160 ms confirmation")
        XCTAssertFalse(values.contains{abs(Int($0)-295)<=2},"reset does not retain the previous window")
        XCTAssertTrue(frames.allSatisfy{$0.count<=9600})
        XCTAssertTrue(gate.push([Float.nan]).isEmpty)
    }
    func testSpeechGateAcceptsLargeVariableTapBuffersWithoutLosingSpeech() {
        // AVAudioEngine's requested tap size is advisory. A valid callback can
        // contain more than the transport's 4,800-sample per-frame limit.
        let samples=Array(repeating:Float(0.1),count:16000)+Array(repeating:Float(0),count:16000)
        func collect(_ size:Int)->(Int,[Data],Int?) {
            var gate=SpeechGate(),began=0,frames=[Data](),committed:Int?
            for offset in stride(from:0,to:samples.count,by:size) {
                for event in gate.push(Array(samples[offset..<min(offset+size,samples.count)])) {
                    switch event {case .began:began += 1;case .frame(let bytes):frames.append(bytes);case .commit(let sequence,let count):XCTAssertEqual(sequence,frames.count);committed=count;case .overflow:XCTFail("Unexpected overflow")}
                }
            }
            return (began,frames,committed)
        }
        let small=collect(320),large=collect(8192),uneven=collect(1379)
        XCTAssertEqual(large.0,1);XCTAssertEqual(large.1,small.1);XCTAssertEqual(large.2,small.2)
        XCTAssertEqual(uneven.1,small.1);XCTAssertEqual(uneven.2,small.2)
        XCTAssertEqual(large.2,large.1.reduce(0){$0+$1.count/2})
        XCTAssertTrue(large.1.allSatisfy{!$0.isEmpty&&$0.count<=9600})
    }
    func testVoiceActivitySeparatesCaptureTranscriptionGenerationAndPlayback() {
        var activity=VoiceActivity();activity.start();XCTAssertEqual(activity.backendStage,"connecting")
        activity.captureReady();XCTAssertEqual(activity.inputStage,"starting");XCTAssertEqual(activity.inputFrames,0)
        activity.captured([0.1,-0.1],speaking:true,waiting:false)
        XCTAssertEqual(activity.inputFrames,1);XCTAssertEqual(activity.inputStage,"capturing");XCTAssertEqual(activity.inputLevel,0.1,accuracy:0.001)
        activity.sentFrame();activity.committed();XCTAssertEqual(activity.backendStage,"transcribing");XCTAssertEqual(activity.sentFrames,1)
        activity.transcribed();XCTAssertEqual(activity.backendStage,"generating");XCTAssertEqual(activity.outputStage,"idle")
        activity.receivedText();XCTAssertEqual(activity.outputStage,"buffering")
        activity.playing();XCTAssertEqual(activity.outputStage,"playing")
        activity.receivedText();XCTAssertEqual(activity.outputStage,"playing")
        activity.playbackDrained();XCTAssertEqual(activity.outputStage,"buffering")
        activity.playing();activity.generationFinished();XCTAssertEqual(activity.backendStage,"idle");XCTAssertEqual(activity.outputStage,"playing")
        activity.playbackDrained();XCTAssertEqual(activity.outputStage,"idle")
        activity.completed();XCTAssertEqual(activity.backendStage,"idle");XCTAssertEqual(activity.outputStage,"idle")
        activity.fail("No microphone buffers arrived.",stage:"input");XCTAssertEqual(activity.inputStage,"error");XCTAssertEqual(activity.lastError,"No microphone buffers arrived.")
        activity.stop();XCTAssertEqual(activity.inputStage,"off");XCTAssertEqual(activity.lastError,"")
    }
    func testCaptureReadyWaitsForValidConvertedAudioAndSilenceIsNotSpeech() {
        var activity=VoiceActivity();activity.start();activity.captureReady()
        XCTAssertEqual(activity.inputStage,"starting");XCTAssertEqual(activity.backendStage,"idle")
        activity.captured([],speaking:false,waiting:false)
        activity.captured([.nan],speaking:false,waiting:false)
        XCTAssertEqual(activity.inputStage,"starting");XCTAssertEqual(activity.inputFrames,0)
        activity.captured([0,0,0],speaking:false,waiting:false)
        XCTAssertEqual(activity.inputStage,"listening");XCTAssertEqual(activity.inputFrames,1);XCTAssertEqual(activity.inputLevel,0)
        activity.stop();XCTAssertEqual(activity.inputStage,"off");XCTAssertEqual(activity.inputFrames,1)
        activity.start();XCTAssertEqual(activity.inputStage,"starting");XCTAssertEqual(activity.inputFrames,0)
    }
}

extension VoiceProtocolTests {
 func testAudienceExpiryAndMalformedClaimsFailClosed() throws {
  let now=Date(timeIntervalSince1970:1800000000),future="2027-01-15T08:01:00.000Z"
  XCTAssertNoThrow(try AudienceLease(["privateAllowed":false,"classification":"unknown","expiresAt":NSNull()],now:now))
  XCTAssertNoThrow(try AudienceLease(["privateAllowed":true,"classification":"solo-supported","expiresAt":future],now:now))
  for fields:[String:Any] in [
   ["privateAllowed":true,"classification":"solo-supported","expiresAt":NSNull()],
   ["privateAllowed":true,"classification":"solo-supported","expiresAt":"bad"],
   ["privateAllowed":true,"classification":"solo-supported","expiresAt":"2020-01-01T00:00:00.000Z"],
   ["privateAllowed":true,"classification":"shared","expiresAt":future],
   ["privateAllowed":true,"classification":"unknown","expiresAt":future]
  ] {XCTAssertThrowsError(try AudienceLease(fields,now:now))}
 }
 func testRetiredTraceWindowIsBoundedAndSilenceNeverCommits() throws {
  var stream=ReplyStream(),gate=SpeechGate()
  for _ in 0..<200 {let trace=UUID().uuidString;try stream.begin(trace);stream.retire()}
  XCTAssertEqual(stream.retired.count,64)
  for _ in 0..<1000 {XCTAssertTrue(gate.push(Array(repeating:0,count:1024)).isEmpty)}
  XCTAssertTrue(gate.push([.nan]).isEmpty);XCTAssertFalse(gate.speaking)
 }
}
