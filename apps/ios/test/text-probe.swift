// Actual Foundation text transport. It never constructs an audio engine or socket.
import Foundation
import AssistantCore

let config=(try! JSONSerialization.jsonObject(with:Data(readLine()!.utf8))) as! [String:String]
final class TextProbeStore:ConnectionStore {var value:SavedConnection?;func load() throws -> SavedConnection?{value};func save(_ value:SavedConnection) throws{self.value=value}}
let transport=NativeTransport(store:TextProbeStore()),text=NativeText(transport:transport,idleSeconds:Double(config["idleSeconds"] ?? "") ?? 120)
var diagnostics=[[String:Any]]()
var paints=[[String:Int]]()
let began=ProcessInfo.processInfo.systemUptime
func elapsed() -> Int {Int((ProcessInfo.processInfo.systemUptime-began)*1000)}
if config["diagnostics"]=="true"{text.diagnostic={event,status,turn in var item:[String:Any]=["event":event];if let status{item["status"]=status};if let turn{item["turn"]=turn};diagnostics.append(item)}}
func request(_ path:String,_ body:[String:Any]?=nil) async throws -> [String:Any] {
    let encoded=try body.map{String(data:try JSONSerialization.data(withJSONObject:$0),encoding:.utf8)!}
    let (data,response)=try await withCheckedThrowingContinuation {(c:CheckedContinuation<(Data,HTTPURLResponse),Error>) in
        transport.request(path,method:body==nil ? "GET":"POST",body:encoded){c.resume(with:$0)}
    }
    guard response.statusCode==200,let value=try JSONSerialization.jsonObject(with:data) as? [String:Any] else{throw VoiceError.invalidMessage};return value
}
func output(_ value:[String:Any]){print(String(data:try! JSONSerialization.data(withJSONObject:value),encoding:.utf8)!);exit(0)}
Task { @MainActor in
    do {
        try transport.configure(config["endpoint"]!,username:"ios-text")
        _=try await request("/api/auth/v1/sign-in",["username":"ios-text","password":config["password"]!])
        if config["context"]=="true" {
            _ = try await openFixturePhone(mode: "text", request: request)
        }
        let trace="b392061b-0300-46b9-ab89-aad7f611093c"
        let result=try await withCheckedThrowingContinuation {(c:CheckedContinuation<[String:Any],Error>) in
            var input:[String:Any]=["assistantId":config["assistantId"]!,"userInput":config["input"] ?? "Synthetic typed question.","trace":trace]
            if let value=config["deliveryPin"]{
                input["deliveryPin"]=try! JSONSerialization.jsonObject(with: Data(value.utf8))
            }
            if let id=config["conversationId"] {input["conversationId"]=id}
            if let revision=config["retryRevision"] {input["retryRevision"]=try! JSONSerialization.jsonObject(with:Data(revision.utf8),options:.fragmentsAllowed)}
            if let id=config["listSurfaceId"] {input["listSurfaceId"]=id}
            if let revision=Int(config["itemRevision"] ?? "") {input["itemRevision"]=revision}
            if config["refreshListSurface"]=="true" {input["refreshListSurface"]=true}
            text.send(input,diagnosticTurn:config["diagnostics"]=="true" ? 23:nil,progress:{snapshot in
                if let text=snapshot["text"] as? String {paints.append(["ms":elapsed(),"bytes":text.utf8.count,"surface":snapshot["surface"] == nil ? 0:1,"presentation":snapshot["listPresentation"] == nil ? 0:1])}
            }){c.resume(with:$0)}
            if config["cancel"]=="true"{DispatchQueue.main.asyncAfter(deadline:.now()+0.15){text.stop()}}
            if config["changeOrigin"]=="true"{DispatchQueue.main.asyncAfter(deadline:.now()+0.15){try! transport.configure("http://127.0.0.1:1",username:"other")}}
        }
        var observed:[String:Any]=["ok":true,"result":result,"active":text.active,"physicalAudio":false]
        if config["timing"]=="true" {observed["paints"]=paints;observed["endMs"]=elapsed()}
        output(observed)
    }catch{
        // Keep the process alive after cancellation so the server can distinguish
        // task cancellation from an implicit socket close at process exit.
        if config["cancel"]=="true" || config["changeOrigin"]=="true"{try? await Task.sleep(nanoseconds:400_000_000)}
        var result:[String:Any]=["ok":false,"message":error.localizedDescription,"active":text.active,"physicalAudio":false];if config["diagnostics"]=="true"{result["diagnostics"]=diagnostics};if config["timing"]=="true"{result["paints"]=paints;result["endMs"]=elapsed()};output(result)
    }
}
DispatchQueue.main.asyncAfter(deadline:.now()+150){fputs("Text transport timed out\n",stderr);exit(2)}
RunLoop.main.run()
