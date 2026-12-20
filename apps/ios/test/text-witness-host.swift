// Simulator test host only. The build harness adds this outside the shipping target.
// The disposable fixture's cookie never enters the simulator keychain or the report.
#if DEBUG && targetEnvironment(simulator)
import UIKit
import WebKit

public enum TextWitnessHost {
    private static func allow(_ path:String,_ method:String,_ body:String?) -> Bool {
        if method=="GET" {return true}
        guard method=="POST",let body,
              let value=try? JSONSerialization.jsonObject(with:Data(body.utf8)) as? [String:Any] else{return false}
        if path=="/api/runtime/v1/session-context" {
            return Set(value.keys)==Set(["expectedRevision","mode","audienceScope"]) &&
                value["mode"] as? String=="audio" && value["expectedRevision"] is Int &&
                value["audienceScope"] as? String=="authenticatedSession"
        }
        if path=="/api/runtime/v1/conversations",let req=value["request"] as? [String:Any],let op=req["operation"] as? String {
            return ["list","page","getOperation"].contains(op)
        }
        if path=="/api/runtime/v1/messages" {
            let flag=docs.appendingPathComponent("model-authorized")
            // One ordinary user submission consumes one private fixture arm.
            do {try FileManager.default.removeItem(at:flag);return true} catch {return false}
        }
        return false
    }
    private final class MemoryStore: ConnectionStore {
        var value: SavedConnection?
        func load() throws -> SavedConnection? { value }
        func save(_ value: SavedConnection) throws { self.value = value }
    }
    private static let docs = FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
    private static var polling = false
    private static var requests=[[String:Any]]()
    private static let launched=ProcessInfo.processInfo.systemUptime
    private static func note(_ path:String,_ status:Int) {
        let routes=["/api/auth/v1/session":"auth","/api/auth/v1/user-context":"owner","/api/runtime/v1/session-context":"scope","/api/runtime/v1/audience/personal-session":"personal","/api/runtime/v1/conversations":"history","/api/runtime/v1/messages":"message","/api/admin/v1/assistants":"assistants"]
        guard let route=routes[path] else{return}
        requests.append(["route":route,"status":status,"ms":Int(1000*(ProcessInfo.processInfo.systemUptime-launched))])
        if requests.count>128 {requests.removeFirst()}
    }
    public static func seed() {
        guard let bytes=try? Data(contentsOf:docs.appendingPathComponent("fixture.json")),
              let cfg=try? JSONSerialization.jsonObject(with:bytes) as? [String:String],
              let origin=cfg["origin"], let url=URL(string:origin), ["localhost","127.0.0.1"].contains(url.host ?? ""),
              let cookie=cfg["cookie"]?.split(separator:";",maxSplits:1)[0].split(separator:"=",maxSplits:1),cookie.count==2,
              let assistant=cfg["assistantId"],let username=cfg["username"] else{return}
        let store=MemoryStore()
        let settings=try! JSONSerialization.data(withJSONObject:["assistantId":assistant])
        store.value=SavedConnection(endpoint:origin,username:username,cookies:[.init(name:String(cookie[0]),value:String(cookie[1]))],settings:String(decoding:settings,as:UTF8.self))
        _=NativeCalendarAppComposition.standardApplicationRegistration().applicationOwners(makeTransport:{
            let transport=NativeTransport(store:store)
            transport.fixtureAdmission=allow
            transport.fixtureHTTP=note
            return transport
        })
    }
    private static func find(_ v:UIView)->WKWebView? {
        if let web=v as? WKWebView{return web}
        return v.subviews.lazy.compactMap(find).first
    }
    public static func observe(_ root:UIView) {
        Timer.scheduledTimer(withTimeInterval:0.15,repeats:true){_ in
            guard !polling,let web=find(root),web.url?.scheme=="capacitor",web.url?.host=="localhost",
                  let driver=try? String(contentsOf:Bundle.main.bundleURL.appendingPathComponent("public/witness.js"),encoding:.utf8) else{return}
            polling=true
            let commandURL=docs.appendingPathComponent("command.json")
            let data=try? Data(contentsOf:commandURL)
            if data != nil {try? FileManager.default.removeItem(at:commandURL)}
            let command=data.flatMap{try? JSONSerialization.jsonObject(with:$0)} as? [String:String] ?? [:]
            let params=String(decoding:try! JSONSerialization.data(withJSONObject:command),as:UTF8.self)
            web.evaluateJavaScript(driver+"\nObject.assign(window.textWitness("+params+"),{activeDocument:document.querySelector(\"#text-input\")!==null,docProtocol:location.protocol===\"about:\"?\"blank\":location.protocol===\"capacitor:\"?\"bundle\":\"other\"})"){value,error in
                defer{polling=false}
                if let error=error as NSError? {
                    let message=(error.userInfo["WKJavaScriptExceptionMessage"] as? String) ?? ""
                    let bounded=["addListener","MutationObserver","SecurityError","undefined","not a function","unrecognized selector"].first(where:message.contains) ?? "other"
                    let evidence:[String:Any]=["driverError":error.code,"category":bounded,"loading":web.isLoading]
                    try? JSONSerialization.data(withJSONObject:evidence).write(to:docs.appendingPathComponent("status.json"),options:.atomic)
                    return
                }
                guard var v=value as? [String:Any],JSONSerialization.isValidJSONObject(v) else{return}
                v["loading"]=web.isLoading;v["loadProgress"]=web.estimatedProgress
                v["nativePlugin"]=Bundle.main.url(forResource:"index",withExtension:"html",subdirectory:"public") != nil
                v["activeScene"]=UIApplication.shared.applicationState == .active
                v["http"]=requests
                try? JSONSerialization.data(withJSONObject:v).write(to:docs.appendingPathComponent("status.json"),options:.atomic)
            }
        }
    }
}
#endif
