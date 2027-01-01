// SPDX-License-Identifier: Apache-2.0
import Foundation
import CoreFoundation

enum NativeTextError:LocalizedError {
    case invalidInput,invalidStream,cancelled,idle,http(Int),contextChanged(preparation:Bool),runtime(String),listUnavailable
    var errorDescription:String? {
        switch self {
        case .listUnavailable:return "Private lists are unavailable. You can keep chatting."
        case .invalidInput:return "Select an Assistant and enter a message of up to 16,000 characters."
        case .invalidStream:return "The reply could not be verified. Reopen this chat to check saved history."
        case .idle:return "The reply stopped making progress. Reopen this chat to check saved history."
        case .cancelled:return "Text response stopped."
        case .http(let status):return status==401 ? "Sign in again to send a message.":"The server could not accept this message (\(status))."
        case .contextChanged(let preparation):return preparation
            ? "The server could not prepare the conversation context (runtime_context_changed). Please try again."
            : "The conversation context changed before the response started (runtime_context_changed). Please try again."
        case .runtime(let code):return code == "list_items_not_saved" ? "The items were not saved. Try again with the list name and items." : "The server could not complete this response (\(code))."
        }
    }
}

/// Reads complete SSE lines as bytes. Decoding at line boundaries also handles a
/// Unicode scalar or CRLF split across delegate callbacks. No raw bytes persist.
private final class TextEventStream {
    private let assistant: String
    private let session: String?
    private var line = Data()
    private var event = ""
    private var fields = [String]()
    private var total = 0
    private var count = 0
    private(set) var textBytes = 0
    private enum Delivery { case legacy, marked, finalOnly }
    private var delivery = Delivery.finalOnly
    private var released = ""
    private var releasedBytes = 0
    private var releaseOpen = true
    var draftByteCount: Int { delivery == .legacy ? textBytes : releasedBytes }
    var draftText: String { delivery == .legacy ? text : released }
    var draftSurface: [[String:Any]]? { delivery == .legacy ? surface : nil }
    var draftPresentation: [String:String]? { delivery == .legacy ? listPresentation : nil }
    private(set) var interaction: String?
    private(set) var text = ""
    private(set) var surface: [[String:Any]]?
    private(set) var originalOperation: String?
    private(set) var listPresentation: [String:String]?
    private(set) var completed = false

    // Optional display metadata never changes the authoritative text result.
    private func presentation(_ value: Any?) -> [String:String]? {
        guard let value = value as? [String:Any],
              let intro = value["intro"] as? String,
              intro.utf8.count <= 2048, let fallback = value["fallbackText"] as? String,
              !fallback.isEmpty, fallback.utf8.count <= 64000 else { return nil }
        return ["intro":intro, "fallbackText":fallback]
    }

    init(assistant: String, session: String?) { self.assistant = assistant; self.session = session }

    func consume(_ chunk: Data) throws {
        guard chunk.count <= 262144 - total else { throw NativeTextError.invalidStream }
        total += chunk.count
        for byte in chunk {
            if byte != 10 { line.append(byte); continue }
            if line.last == 13 { line.removeLast() }
            guard let value = String(data: line, encoding: .utf8) else { throw NativeTextError.invalidStream }
            line.removeAll(keepingCapacity: true)
            if value.isEmpty {
                if !fields.isEmpty { try frame() }
                fields.removeAll(keepingCapacity: true)
                event = ""
            } else if value.hasPrefix("event:") { event = String(value.dropFirst(6)).trimmingCharacters(in:.whitespaces) }
            else if value.hasPrefix("data:") { fields.append(String(value.dropFirst(5))) }
        }
    }

    private func frame() throws {
        count += 1
        guard count <= 8192, !completed,
              let payload = try? JSONSerialization.jsonObject(with: Data(fields.joined(separator:"\n").utf8)) as? [String:Any]
        else { throw NativeTextError.invalidStream }
        switch event {
        case "interaction.started":
            guard interaction == nil, let id = payload["interactionId"] as? String, UUID(uuidString:id) != nil,
                  payload["assistantId"] as? String == assistant,
                  session == nil || payload["sessionId"] as? String == session else { throw NativeTextError.invalidStream }
            interaction = id
            // Absence is the shipped legacy protocol. A present, unsupported
            // version fails closed for drafts without losing the final reply.
            if let version = payload["textDeliveryVersion"] {
                if let number = version as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID(),
                   number.doubleValue == 1 { delivery = .marked }
            } else { delivery = .legacy }
        case "message.delta", "message.surface", "interaction.completed":
            guard let interaction, payload["interactionId"] as? String == interaction else { throw NativeTextError.invalidStream }
            if event == "message.delta" {
                guard let delta = payload["text"] as? String, delta.utf8.count <= 64000 - textBytes else {throw NativeTextError.invalidStream}
                textBytes += delta.utf8.count
                text += delta
                if delivery == .marked {
                    // Keep only the contiguous explicitly released ordinary
                    // prefix. Never leak a withheld delta via a later snapshot.
                    releaseOpen = releaseOpen && payload["delivery"] as? String == "incrementalText" &&
                        Set(payload.keys) == Set(["interactionId","text","delivery"])
                    if releaseOpen { released += delta; releasedBytes += delta.utf8.count }
                }
                if payload["listPresentation"] != nil {
                    listPresentation = presentation(payload["listPresentation"])
                }
            } else if event == "message.surface" {
                guard surface == nil, let messages = payload["messages"] as? [[String:Any]] else {throw NativeTextError.invalidStream}
                if let value=payload["originalOperation"] {
                    guard let state=value as? String, ["saved","unconfirmed"].contains(state) else {throw NativeTextError.invalidStream}
                    originalOperation=state
                }
                surface = messages
                releaseOpen = false
            } else { completed = true }
        case "interaction.error":
            if let id = payload["interactionId"] as? String, interaction != id {throw NativeTextError.invalidStream}
            let code = payload["code"] as? String ?? ""
            throw NativeTextError.runtime(code.range(of:"^[a-z_]{1,64}$",options:.regularExpression) != nil ? code : "response_failed")
        case "input.manifest": break
        default: releaseOpen = false
        }
    }
}

/// Main-queue URLSession callbacks, timer and bridge settlement share one turn.
final class NativeText {
    var diagnostic: ((String, Int?, Int?) -> Void)?
    private let transport: NativeTransport
    private let idleSeconds: TimeInterval
    private var task: URLSessionDataTask?
    private var completion: ((Result<[String:Any],Error>) -> Void)?
    private var watchdog: DispatchWorkItem?
    private var paint: DispatchWorkItem?
    private var lastProgress = 0.0
    private var epoch = 0
    var active: Bool { completion != nil }
    init(transport: NativeTransport, idleSeconds: TimeInterval = 120) {
        self.transport = transport
        self.idleSeconds = idleSeconds
    }

    private func finish(_ result: Result<[String:Any],Error>) {
        epoch += 1
        watchdog?.cancel(); watchdog = nil
        paint?.cancel(); paint = nil
        let done = completion
        completion = nil
        task?.cancel(); task = nil
        done?(result)
    }

    func stop() { finish(.failure(NativeTextError.cancelled)) }

    private func monitor(_ ticket: Int, turn: Int?) {
        let delay = idleSeconds - (ProcessInfo.processInfo.systemUptime - lastProgress)
        let work = DispatchWorkItem { [weak self] in
            guard let self, self.epoch == ticket else {return}
            if ProcessInfo.processInfo.systemUptime - self.lastProgress >= self.idleSeconds {
                self.diagnostic?("text_idle",nil,turn)
                self.finish(.failure(NativeTextError.idle))
            } else { self.monitor(ticket,turn:turn) }
        }
        watchdog = work
        DispatchQueue.main.asyncAfter(deadline:.now()+max(0.001,delay),execute:work)
    }

    func send(_ input:[String:Any], diagnosticTurn:Int?=nil, current:@escaping ()->Bool={true},
              progress:@escaping ([String:Any])->Void={_ in}, done:@escaping(Result<[String:Any],Error>)->Void) {
        stop()
        guard let assistant=input["assistantId"] as? String,UUID(uuidString:assistant) != nil,
              let trace=input["trace"] as? String,UUID(uuidString:trace) != nil,
              let raw=input["userInput"] as? String,raw.count<=16000 else{done(.failure(NativeTextError.invalidInput));return}
        guard !raw.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else{done(.failure(NativeTextError.invalidInput));return}
        var body:[String:Any]=["assistantId":assistant,"userInput":raw,"requestId":trace,"timeZone":TimeZone.current.identifier]
        // The shared web consumer selects the generated pin. Forward its
        // fields without translation for the producer's exact digest check.
        if input["deliveryPin"] != nil || input["retryRevision"] != nil {
            guard let pin=input["deliveryPin"] as? [String:String],
                  Set(pin.keys)==["schemaId","schemaVersion","digest"],
                  pin.values.allSatisfy({!$0.isEmpty && $0.utf8.count<=256}),
                  let chat=input["conversationId"] as? String,UUID(uuidString:chat) != nil,
                  input["listSurfaceId"]==nil,input["itemRevision"]==nil,input["refreshListSurface"]==nil
            else {done(.failure(NativeTextError.invalidInput));return}
            body["deliveryPin"]=pin
            body["conversationId"]=chat
            if let revision=input["retryRevision"] {
                guard let number=revision as? NSNumber,CFGetTypeID(number) != CFBooleanGetTypeID(),
                      let value=revision as? Int,value>0,value<=9_007_199_254_740_991
                else {done(.failure(NativeTextError.invalidInput));return}
                body["retryRevision"]=value
            }
        }
        if let revision=input["itemRevision"] as? Int { body["itemRevision"]=revision }
        if let value=input["listSurfaceId"] {
            guard let id=value as? String,UUID(uuidString:id) != nil else{done(.failure(NativeTextError.invalidInput));return}
            body["listSurfaceId"]=id
        }
        if input["refreshListSurface"] != nil {
            guard input["refreshListSurface"] as? Bool == true,body["listSurfaceId"] != nil else{done(.failure(NativeTextError.invalidInput));return}
            body["refreshListSurface"]=true
        }
        if let relationship=input["relationshipId"] {
            guard let id=relationship as? String,UUID(uuidString:id) != nil else{done(.failure(NativeTextError.invalidInput));return}
            body["relationshipId"]=id
        }
        guard let data=try? JSONSerialization.data(withJSONObject:body),data.count<=65536,
              let encoded=String(data:data,encoding:.utf8) else{done(.failure(NativeTextError.invalidInput));return}
        guard current() else { done(.failure(NativeTextError.cancelled));return }
        let ticket = epoch, transportEpoch = transport.epoch
        let stream = TextEventStream(assistant:assistant,session:input["sessionId"] as? String)
        var first = true, firstPaint = true
        completion = done
        lastProgress = ProcessInfo.processInfo.systemUptime
        monitor(ticket,turn:diagnosticTurn)
        func valid() -> Bool { transport.epoch == transportEpoch && current() }
        func publish() {
            guard epoch == ticket, valid(), let interaction = stream.interaction else {return}
            var update:[String:Any] = ["trace":trace,"interactionTraceId":interaction,"text":stream.draftText]
            if let surface = stream.draftSurface {
                update["surface"] = surface
                if let descriptor = stream.draftPresentation { update["listPresentation"] = descriptor }
            }
            progress(update)
        }
        task = transport.request("/api/runtime/v1/messages",method:"POST",body:encoded,timeout:idleSeconds+1,
                                 maxBytes:262144,onResponse:{ [weak self] response in
            guard let self,self.epoch == ticket else {return}
            self.diagnostic?("http_text",response.statusCode,diagnosticTurn)
            if !valid() {self.stop();return}
            if response.statusCode == 200 && response.mimeType != "text/event-stream" {self.finish(.failure(NativeTextError.invalidStream))}
        },onTextBytes:{ [weak self] bytes in
            guard let self,self.epoch == ticket else {return}
            guard valid() else {self.stop();return}
            do {
                let oldSize = stream.textBytes, oldDraftSize = stream.draftByteCount, started = stream.interaction != nil, hadSurface = stream.draftSurface != nil
                try stream.consume(bytes)
                let changed = stream.textBytes > oldSize
                if changed || (!started && stream.interaction != nil) {self.lastProgress = ProcessInfo.processInfo.systemUptime}
                if changed && first {first = false;self.diagnostic?("text_first_delta",nil,diagnosticTurn)}
                let draftChanged = stream.draftByteCount > oldDraftSize
                if draftChanged && firstPaint {firstPaint = false;publish()}
                else if (draftChanged || (!hadSurface && stream.draftSurface != nil)) && self.paint == nil {
                    let work = DispatchWorkItem { [weak self] in
                        guard let self,self.epoch == ticket else {return}
                        self.paint = nil;publish()
                    }
                    self.paint = work;DispatchQueue.main.asyncAfter(deadline:.now()+0.08,execute:work)
                }
                if stream.completed, let interaction = stream.interaction {
                    var reply:[String:Any] = ["trace":trace,"interactionTraceId":interaction,"text":stream.text]
                    if let surface = stream.surface {
                        reply["surface"]=surface
                        if let state=stream.originalOperation {reply["originalOperation"]=state}
                        if let descriptor = stream.listPresentation { reply["listPresentation"]=descriptor }
                    }
                    self.diagnostic?("text_stream_complete",nil,diagnosticTurn)
                    self.finish(.success(reply))
                }
            } catch {self.finish(.failure(error))}
        }) { [weak self] result in
            guard let self,self.epoch == ticket else {return}
            guard valid() else {self.stop();return}
            switch result {
            case .failure(let error):
                if (error as? URLError)?.code == .timedOut {self.diagnostic?("text_timeout",nil,diagnosticTurn)}
                self.finish(.failure(error))
            case .success(let(data,response)):
                self.finish(.failure(response.statusCode == 200 ? NativeTextError.invalidStream : Self.httpError(data,status:response.statusCode,mimeType:response.mimeType)))
            }
        }
    }

    // Do not expose arbitrary server text or retry a POST whose outcome may be
    // unknown. These exact envelopes are generated before a list operation or inference starts.
    private static func httpError(_ data:Data,status:Int,mimeType:String?) -> NativeTextError {
        guard mimeType=="application/json",data.count<=4096,
              let body=(try? JSONSerialization.jsonObject(with:data)) as? [String:Any] else{return .http(status)}
        if status==403,body.count==1,body["code"] as? String=="list_scope_unavailable" {return .listUnavailable}
        guard status==409,body["code"] as? String=="runtime_context_changed",let message=body["message"] as? String else{return .http(status)}
        switch message {
        case "Current world context is unavailable.":return .contextChanged(preparation:true)
        case "Current interaction context is unavailable.":return .contextChanged(preparation:false)
        default:return .http(status)
        }
    }

}
