import AssistantCore
import Foundation

// Synthetic OS/transport ports. Compile and run the actual NativeReminderClient on macOS.
final class NativeTransport {
    func personalAppPendingState() -> (state:String,body:String?) { ("none",nil) }
    var effectiveIsSelf = true, epoch = 0
    var currentEffectiveOwner: (principal:String,session:String)? = (UUID().uuidString,UUID().uuidString)
    var endpoint = URL(string:"https://synthetic.invalid")
    var phone = UUID(), keys: [String] = [], offered: [String] = []
    var offline = false, invalid = false, registered = false
    var afterRegistration:(()->Void)?,loseDismiss=false,expireDisplay=false
    var operations = [String](), revision = 0, provider = "configured"
    func request(_ path:String, method:String, body:String?,internalReminder:Bool, maxBytes:Int, done:@escaping(Result<(Data,HTTPURLResponse),Error>)->Void) {
        precondition(internalReminder)
        let input = body.flatMap { try? JSONSerialization.jsonObject(with:Data($0.utf8)) as? [String:Any] } ?? [:]
        var reply: [String:Any]
        if path.hasSuffix("user-context") { reply = [:] }
        else if path.hasSuffix("personal-session") {
            reply=["personalSessionPolicy":"personalApp","personalSessionState":"authenticated","privateAllowed":true,"enforced":true,
                   "revision":1,"expiresAt":NSNull(),"leaseId":NSNull(),"leaseExpiresAt":NSNull(),
                   "principalId":currentEffectiveOwner!.principal.lowercased(),"authenticatedSessionId":currentEffectiveOwner!.session.lowercased()]
        } else if path.hasSuffix("session-context") {
            if offline { done(.failure(ReminderFailure.unavailable)); return }
            reply=["ended":false,"endpoint":["privacyClass":"personal","ownership":"personal","endpointClass":"personalCompanion","endpointId":phone.uuidString]]
        } else if path.hasSuffix("reminder-device") {
            precondition(method=="POST" && input["clientId"]==nil)
            let op = input["operation"] as! String; operations.append(op)
            if op != "status" { registered = op=="register"; revision += 1 }
            if op=="register"{afterRegistration?()}
            reply=["version":1,"registered":registered,"revision":revision,"provider":provider]
        } else {
            precondition(method=="POST" && path.hasSuffix("reminder-display") && input["clientId"] != nil)
            if expireDisplay {
                done(.success((Data(),HTTPURLResponse(url:endpoint!,statusCode:401,httpVersion:nil,headerFields:nil)!)));return
            }
            if let key=input["dismiss"] as? String {
                operations.append("dismiss");keys.removeAll{$0==key};offered.removeAll{$0==key}
                if loseDismiss {loseDismiss=false;done(.failure(ReminderFailure.unavailable));return}
            }
            else {operations.append(input["shown"]==nil ? "poll":"shown")}
            let cards:[[String:Any]] = offered.map { ["key":$0,"delivered":input["shown"] as? String==$0,"disclosure":"generic",
              "surface":[["surfaceUpdate":["surfaceId":"s","components":[["id":"n"]]]],["beginRendering":["surfaceId":"s","root":"n"]]]] }
            reply=invalid ? ["cards":[]] : ["activeKeys":keys,"cards":cards]
        }
        let response=HTTPURLResponse(url:endpoint!,statusCode:200,httpVersion:nil,headerFields:nil)!
        done(.success((try! JSONSerialization.data(withJSONObject:reply),response)))
    }
}
final class NativeReminderNotifications {
    static let shared = NativeReminderNotifications()
    var backgroundWork:(@MainActor (ReminderScope,Date) async -> Bool)?
    var wake:(()->Void)?,currentScope:(()->ReminderScope?)?
    var deviceToken:Data?,environment:String?="sandbox",authorization="notDetermined"
    var fake = ReminderLedger(), client=UUID(), prompts=0, enrollRequests=0
    var removed = Set<String>(), inventory = Set<String>(), lastFallback = false
    func settings() async -> String {authorization}
    func ask() async throws -> Bool {prompts+=1;authorization="authorized";return true}
    func registerForPush(){enrollRequests+=1}
    func clientID() throws -> UUID {client}
    func ledger() throws -> ReminderLedger {fake}
    func change(_ action:(inout ReminderLedger)throws->Void) throws {try action(&fake)}
    @MainActor func reconcile(_ snapshot:ReminderSnapshot,scope:ReminderScope,localFallback:Bool,previous:ReminderLedger,allowHints:Bool=true,current:@MainActor ()->Bool) async throws {
        precondition(current());lastFallback=localFallback;removed.formUnion(inventory.subtracting(snapshot.activeKeys))
        inventory.formIntersection(snapshot.activeKeys)
    }
}

@main struct Probe {
    static func scopeFor(_ t:NativeTransport,_ assistant:UUID) -> ReminderScope {
        ReminderScope(origin:t.endpoint!.absoluteString,owner:UUID(uuidString:t.currentEffectiveOwner!.principal)!,endpoint:t.phone,assistant:assistant)
    }
    @MainActor static func main() async throws {
        let t=NativeTransport(), os=NativeReminderNotifications.shared, assistant=UUID()
        let client=NativeReminderClient(transport:t,topic:"synthetic.app",allowed:{true})
        let key=UUID().uuidString.lowercased()+"/1", old=t.currentEffectiveOwner!, phone=t.phone
        func run(_ op:String = "poll",_ key:String? = nil) async throws -> [String:Any] {
            try await client.update(assistant:assistant,endpoint:t.phone,operation:op,key:key)
        }
        func rejects(_ op:String,_ key:String?=nil) async {
            do {_ = try await run(op,key);fatalError("Unexpected success")} catch {}
        }
        t.keys=[key];t.offered=[key];os.inventory=[key]
        _ = try await run();precondition(os.prompts==0 && t.operations==["poll"])
        _ = try await run("shown",key);precondition(t.operations.last=="shown" && t.keys==[key])
        _ = try await run("enable");precondition(os.prompts==1 && os.enrollRequests==1 && !t.registered)
        os.deviceToken=Data(repeating:1,count:32);_ = try await run();precondition(t.registered && !os.lastFallback)
        os.deviceToken=Data(repeating:9,count:32);t.provider="unavailable";_ = try await run()
        precondition(os.lastFallback && t.operations.filter{$0=="register"}.count==2)
        t.provider="configured";os.deviceToken=Data(repeating:2,count:32)
        t.afterRegistration={os.deviceToken=Data(repeating:3,count:32);t.afterRegistration=nil}
        let rotated=try await run()
        precondition(rotated["pushReady"] as? Bool == false && os.lastFallback,"old token response cannot announce push readiness")
        let fresh=try await run()
        precondition(fresh["pushReady"] as? Bool == true && !os.lastFallback)
        t.offered=[];_ = try await run();precondition(os.inventory==[key])
        t.invalid=true;await rejects("poll");precondition(os.removed.isEmpty);t.invalid=false
        t.offline=true;await rejects("dismiss",key);precondition(os.fake.partitions.values.contains{$0.pendingDismiss.contains(key)})
        let previousSends=t.operations.filter{$0=="dismiss"}.count
        t.offline=false;t.currentEffectiveOwner=(UUID().uuidString,UUID().uuidString);t.phone=UUID()
        t.keys=[];_ = try await run();precondition(t.operations.filter{$0=="dismiss"}.count==previousSends)
        t.currentEffectiveOwner=(old.principal,UUID().uuidString);t.phone=phone;t.keys=[key]
        _ = try await run();precondition(t.operations.filter{$0=="dismiss"}.count==previousSends+1)
        precondition(os.fake.partitions.values.allSatisfy{$0.pendingDismiss.isEmpty})
        let otherKey=String(key.dropLast())+"2";t.keys=[otherKey];t.offered=[otherKey]
        _=try await run();os.inventory=[otherKey]
        t.loseDismiss=true;await rejects("dismiss",otherKey)
        let afterLoss=t.operations.filter{$0=="dismiss"}.count
        t.expireDisplay=true;await rejects("poll")
        precondition(os.inventory.contains(otherKey) && os.fake.partitions.values.contains{$0.pendingDismiss.contains(otherKey)})
        t.expireDisplay=false;_=try await run()
        precondition(t.operations.filter{$0=="dismiss"}.count==afterLoss && os.removed.contains(otherKey))
        os.authorization="denied";_ = try await run();precondition(!t.registered && os.prompts==1)
        let bound = scopeFor(t,assistant)
        t.keys=[key];try os.change { try $0.dismiss(key,scope:bound) }
        let backgroundReconciled = await os.backgroundWork?(bound,Date().addingTimeInterval(5))
        precondition(backgroundReconciled == true && t.keys.isEmpty)
        t.effectiveIsSelf=false;await rejects("poll")
        let blocked = await os.backgroundWork?(bound,Date().addingTimeInterval(5))
        precondition(blocked == false)
        print("Native reminder synthetic lifecycle passed")
    }
}
