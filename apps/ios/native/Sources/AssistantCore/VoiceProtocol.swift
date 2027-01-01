// SPDX-License-Identifier: Apache-2.0
import Foundation

public enum VoiceError: Error { case invalidEndpoint, invalidFrame, staleTurn, overflow, invalidMessage }

/// Volatile stage evidence only: no PCM, credentials or transcript is retained.
public struct VoiceActivity {
    public private(set) var inputStage="off",backendStage="idle",outputStage="idle",lastError=""
    public private(set) var inputLevel:Float=0
    public private(set) var inputFrames=0,sentFrames=0
    public init() {}
    public mutating func start(){self=Self();inputStage="starting";backendStage="connecting"}
    public mutating func captureReady(){if inputFrames==0{inputStage="starting"};backendStage="idle"}
    public mutating func captured(_ values:[Float],speaking:Bool,waiting:Bool){
        guard !values.isEmpty,values.allSatisfy({$0.isFinite}) else{return}
        inputFrames += 1;inputLevel=min(1,sqrt(values.reduce(Float(0)){$0+$1*$1}/Float(values.count)))
        inputStage=waiting ? "waiting":speaking ? "capturing":"listening"
    }
    public mutating func sentFrame(){sentFrames += 1;inputStage="capturing"}
    public mutating func committed(){inputStage="waiting";backendStage="transcribing"}
    public mutating func transcribed(){backendStage="generating"}
    public mutating func receivedText(){if outputStage != "playing"{outputStage="buffering"}}
    public mutating func playing(){outputStage="playing"}
    public mutating func generationFinished(){backendStage="idle"}
    public mutating func playbackDrained(){outputStage=backendStage=="idle" ? "idle":"buffering"}
    public mutating func completed(){inputStage="listening";backendStage="idle";outputStage="idle"}
    public mutating func stop(){inputStage="off";backendStage="idle";outputStage="idle";inputLevel=0;lastError=""}
    public mutating func fail(_ message:String,stage:String){stop();lastError=String(message.prefix(400));if stage=="input"{inputStage="error"}else if stage=="output"{outputStage="error"}else{backendStage="error"}}
    public var snapshot:[String:Any]{["inputStage":inputStage,"backendStage":backendStage,"outputStage":outputStage,"inputLevel":inputLevel,"inputFrames":inputFrames,"sentFrames":sentFrames,"lastError":lastError]}
}
public enum EndpointPolicy {
    private static func voicePath(_ path:String,activation:Bool=false)->Bool {
        let suffix=activation ? "/voices/activate":"/voices",prefix="/api/admin/v1/assistants/"
        guard path.hasPrefix(prefix),path.hasSuffix(suffix) else{return false}
        let start=path.index(path.startIndex,offsetBy:prefix.count),end=path.index(path.endIndex,offsetBy:-suffix.count)
        guard start<end else{return false};let id=String(path[start..<end]);return UUID(uuidString:id) != nil && id.count==36
    }
    private static func referencePath(_ path:String)->Bool {
        let prefix="/api/admin/v1/assistants/",suffix="/voice-references"
        guard path.hasPrefix(prefix),path.hasSuffix(suffix) else{return false};let start=path.index(path.startIndex,offsetBy:prefix.count),end=path.index(path.endIndex,offsetBy:-suffix.count);guard start<end else{return false};let id=String(path[start..<end]);return id.count==36 && UUID(uuidString:id) != nil
    }
    public static func validate(_ input: String, allowLoopback: Bool = false) throws -> URL {
        guard let url = URL(string: input), let host = url.host, !host.isEmpty,
              url.user == nil, url.password == nil, url.query == nil, url.fragment == nil,
              url.path.isEmpty || url.path == "/",
              url.scheme == "https" || (allowLoopback && url.scheme == "http" && ["localhost", "127.0.0.1", "[::1]"].contains(host)) else { throw VoiceError.invalidEndpoint }
        return url
    }
    /// History calls require the current private audience at the server.
    /// All other mutating requests retain their existing retirement behavior.
    public static func permitsPrivateEmail(_ path:String, method:String) -> Bool {
        switch (method,path) {
        case ("GET","/api/runtime/v1/email/signals"),
             ("POST","/api/runtime/v1/email/original"),
             ("POST","/api/runtime/v1/email/feedback"),
             ("POST","/api/runtime/v1/email/acknowledge"): return true
        default: return false
        }
    }
    /// History queries use POST. They should not stop a conversation
    /// or publish a settings change just because a view read its status.
    /// The host still verifies the pin, identity, selection and audience.
    public static func isConversationRead(_ path:String, method:String, body:String?) -> Bool {
        guard method=="POST",path=="/api/runtime/v1/conversations",
              let body,body.utf8.count<=16_384,
              let root=(try? JSONSerialization.jsonObject(with:Data(body.utf8))) as? [String:Any],
              Set(root.keys)==["producerPin","request"],
              let pin=root["producerPin"] as? [String:String],
              Set(pin.keys)==["schemaId","schemaVersion","digest"],
              pin.values.allSatisfy({!$0.isEmpty && $0.utf8.count<=256}),
              let request=root["request"] as? [String:Any],
              Set(request.keys)==["schemaVersion","operation","operationId","payload"],
              request["schemaVersion"] as? String=="1.0.0",
              let id=request["operationId"] as? String,UUID(uuidString:id) != nil,
              request["payload"] is [String:Any],
              let operation=request["operation"] as? String else{return false}
        switch operation {
        case "list","page","getOperation","lookupSubmission","unsettledSubmissions":return true
        default:return false
        }
    }

    public static func preservesAudience(_ path:String, method:String) -> Bool {
        method == "POST" && (permitsPrivateEmail(path,method:method) || ["/api/runtime/v1/conversations", "/api/runtime/v1/conversations/select", "/api/runtime/v1/conversations/reactions", "/api/runtime/v1/list-surfaces"].contains(path) || voicePath(path) || voicePath(path,activation:true))
    }
    public static func permits(_ path: String, method: String) -> Bool {
        guard !path.contains(".."), !path.contains("%"), !path.contains("?"), !path.contains("#"), !path.contains("\\"), !path.contains("//") else { return false }
        if permitsPrivateEmail(path,method:method){return true}
        if method == "GET" {
            if path == "/api/runtime/v1/phone/assistants" { return true }
            if voicePath(path)||referencePath(path){return true}
            if ["/api/auth/v1/status", "/api/auth/v1/session", "/api/auth/v1/user-context", "/api/runtime/v1/session-context", "/api/runtime/v1/audience", "/api/runtime/v1/audience/personal-session", "/api/runtime/v1/presentation/mouth-settings", "/api/admin/v1/assistants"].contains(path) { return true }
            if path.range(of: "^/api/admin/v1/assistants/[a-fA-F0-9-]{36}/relationships$", options: .regularExpression) != nil { return true }
            return false
        }
        return method == "POST" && (["/api/auth/v1/sign-in", "/api/auth/v1/sign-out", "/api/runtime/v1/session-context", "/api/runtime/v1/audience", "/api/runtime/v1/audience/lease", "/api/runtime/v1/audience/personal-session", "/api/runtime/v1/messages", "/api/runtime/v1/conversations", "/api/runtime/v1/conversations/select", "/api/runtime/v1/conversations/reactions", "/api/runtime/v1/list-surfaces"].contains(path) || voicePath(path) || voicePath(path,activation:true))
    }
}

/// Native PCM acceptance is independent of JavaScript and survives WebView suspension.
public struct ReplyStream {
    public private(set) var trace: String?
    public private(set) var totalSamples = 0
    public private(set) var terminal = false
    public private(set) var retired: [String] = []
    private var segment: String?
    private var segments = Set<String>()
    private var sequence = 0
    private var segmentSamples = 0
    public init() {}
    public mutating func begin(_ id: String) throws {
        guard UUID(uuidString: id) != nil, !retired.contains(id), trace == nil else { throw VoiceError.staleTurn }
        trace = id; totalSamples = 0; terminal = false; segment = nil; segments = []; sequence = 0; segmentSamples = 0
    }
    public mutating func accept(trace id: String, segment next: String, sequence index: Int, offset: Int, count: Int, bytes: Data, queuedSamples: Int) throws {
        guard id == trace, !terminal, !retired.contains(id) else { throw VoiceError.staleTurn }
        guard !next.isEmpty, next.count <= 200 else { throw VoiceError.invalidFrame }
        if next != segment {
            guard !segments.contains(next), segments.count < 128 else { throw VoiceError.invalidFrame }
            segments.insert(next); segment = next; sequence = 0; segmentSamples = 0
        }
        guard index == sequence, offset == segmentSamples, count > 0, count <= 4800, bytes.count == count * 2 else { throw VoiceError.invalidFrame }
        guard totalSamples + count <= 48000 * 180, queuedSamples + count <= 48000 * 3 else { throw VoiceError.overflow }
        totalSamples += count; segmentSamples += count; sequence += 1
    }
    public mutating func finish(_ id: String) throws {
        guard trace == id, !terminal, totalSamples > 0 else { throw VoiceError.invalidMessage }
        terminal = true
    }
    /// Ignore obsolete server output while retaining independently admitted input.
    public mutating func ignore(_ id:String) throws {
        guard UUID(uuidString:id) != nil else { throw VoiceError.invalidMessage }
        if !retired.contains(id) { retired.append(id); if retired.count > 64 { retired.removeFirst() } }
    }
    public mutating func retire() {
        if let id = trace { retired.append(id); if retired.count > 64 { retired.removeFirst() } }
        trace = nil; totalSamples = 0; segmentSamples = 0; sequence = 0; terminal = false; segments = []; segment = nil
    }
}

/// Main-queue fence: late send completions cannot close the retired socket twice.
public final class SettlementCloseFence {
    private var finished=false
    private let close:(Bool)->Void
    public init(close:@escaping(Bool)->Void){self.close=close}
    public func finish(_ sent:Bool){guard !finished else{return};finished=true;close(sent)}
}

/// Bounded local speech gate after Apple's voice processing, not a speaker-identity detector.
public struct SpeechGate {
    public enum Event { case began, frame(Data), commit(Int, Int), overflow }
    public static let maximumUtteranceSamples=1_440_000
    private var pre = [Float](), pending = [Float](), analysis = [Float]()
    private var voiced = 0, silence = 0, sequence = 0, sent = 0
    public private(set) var speaking = false
    public var bufferedUnframedSamples:Int { pre.count + pending.count + analysis.count }
    private var overflowed=false
    public var threshold: Float = 0.018
    public init() {}
    public mutating func reset() { resetUtterance(); analysis.removeAll();overflowed=false }
    private mutating func resetUtterance() { pre.removeAll(); pending.removeAll(); voiced = 0; silence = 0; sequence = 0; sent = 0; speaking = false }
    public mutating func push(_ samples: [Float]) -> [Event] {
        guard !overflowed else{return []}
        guard !samples.isEmpty, samples.allSatisfy({ $0.isFinite }) else { reset(); return [] }
        // Tap bufferSize is a request, not a guarantee. Analyze fixed 20 ms
        // windows so route-dependent callbacks cannot drop valid speech or
        // change the voice/silence timing. Retain at most 319 input samples.
        var events=[Event](),offset=0
        while offset<samples.count {
            let count=min(320-analysis.count,samples.count-offset)
            analysis.append(contentsOf:samples[offset..<offset+count]);offset += count
            if analysis.count==320 {events.append(contentsOf:pushWindow(analysis));analysis.removeAll(keepingCapacity:true);if overflowed{break}}
        }
        return events
    }
    private mutating func pushWindow(_ samples:[Float])->[Event] {
        let rms = sqrt(samples.reduce(Float(0)) { $0 + $1 * $1 } / Float(samples.count))
        var events = [Event]()
        if !speaking {
            pre.append(contentsOf: samples); if pre.count > 9600 { pre.removeFirst(pre.count - 9600) }
            voiced = rms >= threshold ? voiced + samples.count : 0
            guard voiced >= 2560 else { return [] }
            speaking = true; pending = pre; pre.removeAll(); events.append(.began)
        } else {
            guard sent+pending.count+samples.count<=Self.maximumUtteranceSamples else{resetUtterance();overflowed=true;return [.overflow]}
            pending.append(contentsOf: samples)
        }
        silence = rms < threshold * 0.65 ? silence + samples.count : 0
        while pending.count >= 1600 { events.append(.frame(Self.pcm(Array(pending.prefix(1600))))); pending.removeFirst(1600); sequence += 1; sent += 1600 }
        if silence >= 9600 {
            if !pending.isEmpty { events.append(.frame(Self.pcm(pending))); sequence += 1; sent += pending.count }
            events.append(.commit(sequence, sent)); resetUtterance()
        }
        return events
    }
    /// A deliberate finish submits the current utterance exactly once. Stop remains cancellation.
    public mutating func finish()->[Event] {
        guard speaking,!overflowed else{return []}
        guard sent+pending.count+analysis.count<=Self.maximumUtteranceSamples else{resetUtterance();analysis.removeAll();overflowed=true;return [.overflow]}
        pending.append(contentsOf:analysis);analysis.removeAll()
        var events=[Event]()
        while pending.count>=1600{events.append(.frame(Self.pcm(Array(pending.prefix(1600)))));pending.removeFirst(1600);sequence += 1;sent += 1600}
        if !pending.isEmpty{events.append(.frame(Self.pcm(pending)));sequence += 1;sent += pending.count}
        events.append(.commit(sequence,sent));resetUtterance();return events
    }
    private static func pcm(_ samples: [Float]) -> Data {
        var result = Data(capacity: samples.count * 2)
        for sample in samples { var value = Int16(max(-32768, min(32767, Int((sample * 32767).rounded())))).littleEndian; withUnsafeBytes(of: &value) { result.append(contentsOf: $0) } }
        return result
    }
}

/// A malformed or expired private claim never becomes an unlimited background lease.
public struct AudienceLease {
    public let expiresAt: Date?
    public init(_ value:[String:Any],now:Date) throws {
        guard let allowed=value["privateAllowed"] as? Bool,let classification=value["classification"] as? String,
              ["solo-supported","shared","unknown"].contains(classification),
              !allowed || classification=="solo-supported" else{throw VoiceError.invalidMessage}
        if let raw=value["expiresAt"] as? String {
            let parser=ISO8601DateFormatter();parser.formatOptions=[.withInternetDateTime,.withFractionalSeconds]
            guard let date=parser.date(from:raw),date>now else{throw VoiceError.staleTurn};expiresAt=date
        } else {
            guard !allowed,value["expiresAt"] == nil || value["expiresAt"] is NSNull else{throw VoiceError.invalidMessage}
            expiresAt=nil
        }
    }
}
