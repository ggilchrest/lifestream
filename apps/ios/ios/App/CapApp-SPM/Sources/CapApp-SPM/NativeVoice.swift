// SPDX-License-Identifier: Apache-2.0
import AVFoundation
import CryptoKit
import Darwin
import Speech
import UIKit
import MediaPlayer
import AssistantCore

/// All turn/audio/network lifecycle runs natively; JavaScript is only a foreground view.
final class NativeVoice {
    let transport:NativeTransport
    var emit:([String:Any])->Void = {_ in}
    var diagnostic:((DiagnosticEvent,Int?)->Void)?
    var diagnosticTurn:((DiagnosticEvent,DiagnosticCode?,Int?)->Void)?
    var diagnosticFailure:((DiagnosticEvent,DiagnosticCode?,Int?,FailureOrigin)->Void)?
    var nextDiagnosticTurn:()->Int? = {nil}
    private var currentDiagnosticTurn:Int?
    private var auditTurns=[String:Int](),auditTurn:Int?
    var diagnosticsEnabled:()->Bool = {false}
    var auditStopping:(()->Void)?
    var authorizationChanged:(()->Void)?
    private let audio=AVAudioSession.sharedInstance()
    private struct Graph {let engine:AVAudioEngine,player:AVAudioPlayerNode,cuePlayer:AVAudioPlayerNode}
    private let graphOwner=CaptureGraphOwner<Graph>()
    private var engine:AVAudioEngine?{graphOwner.current?.engine}
    private var player:AVAudioPlayerNode?{graphOwner.current?.player}
    private var cuePlayer:AVAudioPlayerNode?{graphOwner.current?.cuePlayer}
    private struct CachedCue {
        let id:String,buffer:AVAudioPCMBuffer,expires:Date?,cueSet:String,analysisRevision:String,cues:[[String:Any]]
    }
    private var cueFence=AcknowledgmentFence()
    private var cueCache:[CachedCue]=[],cueRevision:Int?,cueBinding:String?
    private var cueActive:(AcknowledgmentFence.Ticket,CachedCue)?
    private var cuePrevious:String?
    private var cueTasks:[URLSessionDataTask]=[]
    private var cueDeclaredCount=0
    private var cueRefreshAt:TimeInterval=0
    private var cueScope:String?
    private var cueRenderObserved=false
    private var cueMeter:Timer?
    private var cueOwner:(principal:String,session:String)?,cueContext:String?
    private var cueTiming=[String:Any](),answerRenderObserved=false
    private var cueClockCalibration:[String:Any]?
    private var pendingCommitTimes:[TimeInterval]=[],inputCommitTimes=[Int:TimeInterval]()
    private let cueDecodeQueue=DispatchQueue(label:"org.lifestream.acknowledgments.decode")
    private var socket:URLSessionWebSocketTask?
    private var localRecognizer:SFSpeechRecognizer?,localTask:SFSpeechRecognitionTask?,localTimeout:Timer?
    // Recognition callbacks may arrive before commit but wait behind capture on
    // the main queue. Record that timing at callback arrival, not delivery.
    private final class SpeechEnd {
        private let lock=NSLock()
        private var ended=false
        func mark(){lock.lock();ended=true;lock.unlock()}
        func snapshot()->Bool{lock.lock();defer{lock.unlock()};return ended}
    }
    private var localRequest:SFSpeechAudioBufferRecognitionRequest?,localEnd:SpeechEnd?
    private var localAttempt=0,localCommitted=false
    private var forceServer=false
    private var diagnostics=CaptureDiagnostics()
    private var playback=PlaybackBuffer()
    private var answerTimeline=PlaybackTimeline()
    private var playbackTimer:Timer?
    private var lastAudioArrival:TimeInterval?,maximumAudioGap:TimeInterval=0
    private var maximumCallbackDispatch:TimeInterval=0,maximumReadDispatch:TimeInterval=0
    private var speechInterruptions=0,queueDrains=0
    private var playbackLevel:Float=0
    private var lastPlaybackDiagnostics=[String]()
    private(set) var selectedInput="system"
    private var observers=[NSObjectProtocol](),remoteTargets=[(MPRemoteCommand,Any)]()
    private var gate=SpeechGate(),reply=ReplyStream(),orderedInput=OrderedVoiceInput(),pendingInput=PendingVoiceSegments(),activity=VoiceActivity(),request=[String:Any]()
    private var lastQueuedInput=0,inputCapacity=0,inFlightInputs=Set<Int>(),inFlightSamples=[Int:Int](),inFlightDiagnostics=[Int:Int](),inFlightCommits=[Int:(next:Int,count:Int,localTranscript:String?)](),uploadingSamples=0,sendingInput=false,capturePausedForBackpressure=false,protocolBackpressure=false,awaitingInputQueued=false,blockedInput:Int?
    private var retryFence=InputRetryFence(),replyInputSequence:Int?,replyDiagnosticTurn:Int?
    private var inputFailureNotice:String?
    private var generation=0,outputGeneration=0,sequence=0,samples=0,sentMessages=0
    private var queued:Int{playback.queuedSamples}
    private var meter:Timer?,deadline:Timer?,inputRouteTimer:Timer?,auditTimer:Timer?
    private var resumeRead:(()->Void)?
    private var capture:NativeCapture?,captureLifecycle=CaptureLifecycle(),tapInstalled=false
    private var lastCaptureStats:NativeCapture.Stats?
    private var background=false,active=false,accepted=false,turnPending=false,finishingSpeech=false,phase="Stopped",amplitude:Float=0,played=0
    init(transport:NativeTransport){
        self.transport=transport
        observe(AVAudioSession.interruptionNotification){[weak self] n in self?.interruption(n)}
        observe(AVAudioSession.routeChangeNotification){[weak self] n in self?.routeChanged(n)}
        observe(.AVAudioEngineConfigurationChange){[weak self] n in self?.engineChanged(n)}
        observe(AVAudioSession.mediaServicesWereResetNotification){[weak self] _ in self?.stop("Audio services reset. Start listening again.")}
        observe(UIApplication.didEnterBackgroundNotification){[weak self] _ in self?.retireCue()}
        observe(UIApplication.willEnterForegroundNotification){[weak self] _ in self?.publish()}
        let center=MPRemoteCommandCenter.shared()
        for command in [center.stopCommand,center.pauseCommand,center.togglePlayPauseCommand] { let target=command.addTarget{[weak self] _ in DispatchQueue.main.async{self?.stop("Stopped from lock screen or headset.")};return .success};remoteTargets.append((command,target));command.isEnabled=false }
        center.playCommand.isEnabled=false
    }
    deinit{observers.forEach{NotificationCenter.default.removeObserver($0)};remoteTargets.forEach{$0.0.removeTarget($0.1)}}
    private func observe(_ name:Notification.Name,_ handler:@escaping(Notification)->Void){observers.append(NotificationCenter.default.addObserver(forName:name,object:nil,queue:.main,using:handler))}
    func snapshot()->[String:Any]{
        let stats=capture?.snapshot() ?? lastCaptureStats
        let visiblePhase=VoiceCaptureRecovery.phase(paused:capturePausedForBackpressure,halted:protocolBackpressure && blockedInput==nil,inFlight:inFlightInputs.count,pending:pendingInput.hasCompleted,sending:sendingInput,blocked:blockedInput != nil,normal:inputFailureNotice ?? phase)
        var cue=cueSample()
        if cue.isEmpty,playback.isPlaying {
            // The completion callback is settlement evidence only. It does
            // not select the pose or the level of a queued future buffer.
            let position=player.flatMap { engine?.isRunning==true ?
                PlaybackRenderClock.sample(player:$0,maximumSamples:answerTimeline.maximumPlayerSample)?.offset:nil }
            cue=answerTimeline.sample(generation:outputGeneration,playerSample:position) ??
                ["playing":false,"amplitude":Float(0),"clock":"render time unavailable"]
        }
        return activity.snapshot.merging(["active":active,"phase":visiblePhase,"canFinishSpeech":active && accepted && gate.speaking && !finishingSpeech,"backgroundEnabled":background,"route":routeSummary(),"selectedInputLabel":inputSelectionSummary(),"captureDiagnostics":diagnostics.lines,"playbackDiagnostics":playbackDiagnostics(),"playing":playback.isPlaying,"amplitude":amplitude,"sampleOffset":played,"trace":reply.trace ?? "","clock":"dataPlayedBack callbacks","queuedSamples":queued,"rawInputBuffers":stats?.rawBuffers ?? 0,"convertedInputBuffers":stats?.convertedBuffers ?? 0,"captureSampleRate":stats?.sampleRate ?? 0,"captureChannels":stats?.channels ?? 0,"captureEngineRunning":engine?.isRunning == true,"acknowledgmentCacheCount":cueCache.count,"acknowledgmentCacheState":cueCache.isEmpty ? "unavailable":cueCache.count==cueDeclaredCount ? "ready":"partial","acknowledgmentClockCalibration":cueClockCalibration ?? [:],"acknowledgmentTiming":cueTiming]){_,new in new}.merging(cue){_,new in new}
    }
    private func publish(){emit(["type":"state","state":snapshot()])}
    func start(_ input:[String:Any],background:Bool,resumingRoute:Bool=false,forceServer:Bool=false,done:@escaping(Error?)->Void){
        guard UIApplication.shared.applicationState == .active || (resumingRoute && active && self.background) else{done(VoiceError.staleTurn);return}
        stop("Preparing audio",preservingGraph:resumingRoute)
        if !resumingRoute{diagnostics.clear();lastCaptureStats=nil;lastPlaybackDiagnostics=[];speechInterruptions=0;queueDrains=0;maximumAudioGap=0;maximumCallbackDispatch=0;maximumReadDispatch=0};diagnose(resumingRoute ? "recover-transport":"user-start")
        captureLifecycle.begin(generation:generation,recovering:resumingRoute);lastCaptureStats=nil;activity.start();phase="Starting microphone connection";publish()
        for key in ["sessionId","endpointId","assistantId"]{guard let s=input[key] as? String,UUID(uuidString:s) != nil else{fail("Select a current Assistant and reconnect before listening.",stage:"backend");done(VoiceError.invalidMessage);return}}
        guard let revision=input["expectedSessionRevision"] as? Int,revision>=0 else{fail("The conversation session is out of date. Reconnect before listening.",stage:"backend");done(VoiceError.invalidMessage);return}
        self.forceServer=forceServer;request=input;if !forceServer{request["localTranscription"]=true}else{request.removeValue(forKey:"localTranscription")};request["schemaVersion"]="1.0.0";request["requestId"]=UUID().uuidString.lowercased();request["correlationId"]=UUID().uuidString.lowercased();request["audioInputId"]=UUID().uuidString.lowercased();request["format"]=["encoding":"pcm_s16le","sampleRateHz":16000,"channels":1];request["continuationMode"]=OrderedVoiceInput.mode;orderedInput=OrderedVoiceInput();pendingInput.clear();pendingCommitTimes=[];inputCommitTimes=[:];inFlightInputs.removeAll();inFlightSamples.removeAll();inFlightDiagnostics.removeAll();inFlightCommits.removeAll();retryFence=InputRetryFence();replyInputSequence=nil;replyDiagnosticTurn=nil;inputFailureNotice=nil;uploadingSamples=0;lastQueuedInput=0;inputCapacity=0;sendingInput=false;capturePausedForBackpressure=false;protocolBackpressure=false;awaitingInputQueued=false;blockedInput=nil
        self.background=background;let ticket=generation
        audio.requestRecordPermission{[weak self] granted in DispatchQueue.main.async{
            guard let self,self.generation==ticket else{done(VoiceError.staleTurn);return}
            guard granted else{self.fail("Microphone permission is off. Enable Microphone for Lifestream in Settings.",stage:"input");done(NSError(domain:"Microphone permission denied",code:1));return}
                do{
                    if background{self.diagnostic?(.auditBackgroundExcluded,nil)}
                    else if self.transport.audit.beginAttempt(){self.diagnostic?(.auditAttemptCreated,nil)}
                    else{self.diagnostic?(.auditUnlabeledStart,nil)}
                    self.auditTurns.removeAll();self.auditTurn=nil
                    self.active=true;self.phase="Connecting";let ws=try self.transport.webSocket();self.socket=ws
                    self.transport.socketOpened={[weak self,weak ws] opened in guard let self,self.generation==ticket,opened===ws,self.socket===ws else{return};self.diagnose("socket-open");var wireRequest=self.request;wireRequest.removeValue(forKey:"acknowledgmentMouthMapping");wireRequest.removeValue(forKey:"acknowledgmentMouthMappingId");wireRequest.removeValue(forKey:"acknowledgmentAmplitudeRevision");self.send(["type":"start","request":wireRequest]);self.beginAuditHeartbeat()}
                    self.transport.socketClosed={[weak self,weak ws] closed in guard let self,closed===ws,self.socket===ws else{return};self.diagnose(self.accepted ? "socket-close-after-accept":"socket-close-before-accept");self.fail("Speech connection closed. Check the private server and VPN, then start again.",stage:"backend")}
                    ws.resume();self.receive(ws,ticket:ticket)
                    self.deadline=Timer.scheduledTimer(withTimeInterval:10,repeats:false){[weak self] _ in guard let self,self.generation==ticket,!self.accepted else{return};self.fail("The speech connection did not become ready within 10 seconds. Check the private server and VPN.",stage:"backend")}
                    self.meter=Timer.scheduledTimer(withTimeInterval:0.1,repeats:true){[weak self] _ in self?.meterTick()}
                    self.publish();done(nil)
                }catch{self.fail("Audio setup failed. Check the microphone permission and selected audio device.",stage:"input");done(error)}
        }}
    }
    private func prepareEngine() throws {
        let ticket=generation
        captureLifecycle.starting(generation:generation)
        let recovering=graphOwner.current != nil
        if !recovering {
            var options:AVAudioSession.CategoryOptions=[.defaultToSpeaker]
            if #available(iOS 26.0,*){options.insert(.allowBluetoothHFP)}else{options.insert(.allowBluetooth)}
            try audio.setCategory(.playAndRecord,mode:.voiceChat,options:options)
            // Preference only: route/client/hardware rates are reported separately.
            try audio.setPreferredSampleRate(48000)
            try audio.setPreferredIOBufferDuration(0.02);try audio.setActive(true)
            diagnose("session-active")
        }
        guard generation==ticket,active,accepted else{return}
        let until=ProcessInfo.processInfo.systemUptime+4
        var preferenceApplied=recovering
        phase="Waiting for the selected microphone";diagnose("wait-input-route");publish()
        // setPreferredInput initiates routing. Wait for the actual route, without
        // installing a tap on a temporary fallback or assuming an arbitrary delay.
        func check(){
            guard generation==ticket,active,accepted else{return}
            do {
                if !preferenceApplied {
                    do{try applySelectedInput();preferenceApplied=true}
                    catch is AudioInputSelectionError{} // Discovery may still be updating.
                }
                guard generation==ticket,active,accepted else{return}
                if preferenceApplied,currentInputMatchesSelection(){
                    inputRouteTimer?.invalidate();inputRouteTimer=nil;diagnose("input-route-ready")
                    try startEngine();return
                }
                if ProcessInfo.processInfo.systemUptime>=until {
                    diagnose("input-route-timeout");fail("iOS did not route the selected microphone within 4 seconds. Open Microphone, choose an available input or System default, then tap Start.",stage:"input")
                }
            }catch{if generation==ticket,active,accepted{engineFailure(error)}}
        }
        inputRouteTimer=Timer.scheduledTimer(withTimeInterval:0.1,repeats:true){_ in check()}
        check()
    }
    private func engineFailure(_ error:Error){
        diagnose("engine-start-failed")
        let message=error is AudioInputSelectionError ? error.localizedDescription:"The microphone or audio device could not start. Open Microphone, choose an available input, then tap Start."
        fail(message,stage:"input")
    }
    private func startEngine() throws {
        let ticket=generation
        let recovering=graphOwner.current != nil
        let graph=try graphOwner.acquire{
            let engine=AVAudioEngine(),player=AVAudioPlayerNode()
            try engine.inputNode.setVoiceProcessingEnabled(true)
            let cuePlayer=AVAudioPlayerNode();engine.attach(player);engine.attach(cuePlayer)
            return Graph(engine:engine,player:player,cuePlayer:cuePlayer)
        }
        guard generation==ticket,active,accepted else{return}
        let engine=graph.engine,player=graph.player
        diagnose(recovering ? "reuse-voice-graph":"create-voice-graph")
        let inputFormat=engine.inputNode.outputFormat(forBus:0)
        let capture=try NativeCapture(inputFormat:inputFormat);self.capture=capture
        // Each graph owns its converter and bounded queue. A late old tap cannot
        // consume the replacement graph's budget or update its observations.
        engine.inputNode.installTap(onBus:0,bufferSize:capture.bufferSize,format:inputFormat){[weak self] buffer,_ in
            capture.consume(buffer,deliver:{[weak self] values in
                guard let self,self.generation==ticket,self.active,self.accepted else{return}
                self.input(values)
            },failed:{[weak self] message in
                guard let self,self.generation==ticket else{return}
                self.pauseForInputLimit(message)
            })
        }
        tapInstalled=true
        engine.connect(player,to:engine.mainMixerNode,format:AVAudioFormat(standardFormatWithSampleRate:48000,channels:1)!)
        engine.connect(graph.cuePlayer,to:engine.mainMixerNode,format:AVAudioFormat(standardFormatWithSampleRate:48000,channels:1)!)
        // VPIO requires the capture output and playback input CLIENT formats to
        // match. The mixer converts server PCM; output hardware may differ.
        engine.connect(engine.mainMixerNode,to:engine.outputNode,format:inputFormat)
        guard generation==ticket,active,accepted else{engine.stop();return}
        engine.prepare();try engine.start()
        guard generation==ticket,active,accepted else{engine.stop();return}
        // Keep capture/AEC running, but start the player only after prebuffering.
        captureLifecycle.ready(generation:generation,route:routeFingerprint(),at:ProcessInfo.processInfo.systemUptime)
        diagnose("engine-started");activity.captureReady();phase="Microphone started · waiting for audio"
        MPNowPlayingInfoCenter.default().nowPlayingInfo=[MPMediaItemPropertyTitle:"Lifestream conversation",MPNowPlayingInfoPropertyIsLiveStream:true,MPNowPlayingInfoPropertyPlaybackRate:1]
        remoteTargets.forEach{$0.0.isEnabled=true};publish()
    }
    private func input(_ values:[Float]){
        guard !capturePausedForBackpressure else{return}
        guard selectedInput=="system" || currentInputMatchesSelection() else{diagnose("input-route-mismatch");engineFailure(AudioInputSelectionError.unavailable);return}
        guard !values.isEmpty,values.allSatisfy({$0.isFinite}) else{pauseForInputLimit("Microphone audio was invalid; the current unsubmitted speech was discarded. Earlier speech is still processing.");return}
        let outstanding=pendingInput.bufferedSamples + uploadingSamples + inFlightSamples.values.reduce(0,+) + gate.bufferedUnframedSamples
        guard values.count <= PendingVoiceSegments.maximumSamples-outstanding else{pauseForInputLimit();return}
        captureLifecycle.captured(generation:generation)
        if activity.inputFrames==0{diagnose("first-converted");phase="Listening · speak, then pause to send"}
        activity.captured(values,speaking:gate.speaking,waiting:turnPending && reply.trace == nil)
        handleGateEvents(gate.push(values))
    }
    @discardableResult func finishUtterance()->Bool {
        guard active,accepted,!finishingSpeech,gate.speaking,let capture else{return false}
        finishingSpeech=true;let ticket=generation;publish()
        capture.pauseAndDrain{[weak self,weak capture] in
            guard let self,let capture,self.generation==ticket,self.active,self.capture===capture else{return}
            self.finishingSpeech=false;self.handleGateEvents(self.gate.finish());if self.generation==ticket,self.active{capture.resume()};self.publish()
        };return true
    }
    private func handleGateEvents(_ events:[SpeechGate.Event]) {
        for event in events{guard active else{return};switch event{
        case .began:if localCommitted{finishLocal(nil)};if !active{return};if localRecognizer != nil{beginLocal()};if awaitingInputQueued || protocolBackpressure {supersedeOutput()} else if lastQueuedInput==0 {send(["type":"continueInput","audioInputId":request["audioInputId"]!,"afterCommitSequence":0]);supersedeOutput()} else if let ordinal=orderedInput.continuation(through:lastQueuedInput){send(["type":"continueInput","audioInputId":request["audioInputId"]!,"afterCommitSequence":ordinal]);supersedeOutput()};currentDiagnosticTurn=nextDiagnosticTurn();diagnosticTurn?(.voiceSpeech,nil,currentDiagnosticTurn);sequence=0;samples=0;phase="Hearing speech · pause to send"
        case .frame(let bytes):guard pendingInput.bufferedSamples + uploadingSamples + inFlightSamples.values.reduce(0,+) + bytes.count/2 <= PendingVoiceSegments.maximumSamples,pendingInput.append(bytes) else{pauseForInputLimit();return};sequence += 1;samples += bytes.count/2;if localRecognizer != nil{appendLocal(bytes)}else{activity.sentFrame()}
        case .commit(let next,let count):guard next==sequence,count==samples,pendingInput.finish(diagnosticTurn:currentDiagnosticTurn,awaitingLocal:localRecognizer != nil) else{pauseForInputLimit();return};pendingCommitTimes.append(ProcessInfo.processInfo.systemUptime);auditConsent(.turn);diagnosticTurn?(.voiceCommitted,nil,currentDiagnosticTurn);activity.committed();phase="Transcribing your speech";if localRecognizer != nil{commitLocal()};pumpInput()
        case .overflow:diagnosticTurn?(.voiceInputLimit,.inputLimit,currentDiagnosticTurn);pauseForInputLimit("Current speech exceeded the input limit and was not submitted. Earlier accepted speech is still processing.")
        }}
    }
    /// Retire only uncommitted local input on overflow. Prior server admissions
    /// and completed queued segments continue; never close their socket here.
    private func pauseForInputLimit(_ message:String="Listening stopped: speech queue is full. Current unsubmitted speech was discarded; earlier speech is still processing."){
        guard !capturePausedForBackpressure else{return}
        capturePausedForBackpressure=true;pendingInput.discardCurrent();gate.reset();if !localCommitted{cancelLocal()}
        if tapInstalled,let engine{engine.inputNode.removeTap(onBus:0);tapInstalled=false}
        phase=message;publish()
    }
    private func retryBlockedInput(){
        guard active,accepted,protocolBackpressure,let ordinal=blockedInput,let commit=inFlightCommits[ordinal],inFlightInputs.count<=inputCapacity else{return}
        protocolBackpressure=false;awaitingInputQueued=true;retryFence.attempted()
        var message:[String:Any]=["type":"commitTurn","audioInputId":request["audioInputId"]!,"nextSequence":commit.next,"sampleCount":commit.count];if let text=commit.localTranscript{message["localTranscript"]=text};send(message)
    }
    private func pumpInput(){
        guard active,accepted,!protocolBackpressure,!awaitingInputQueued,!sendingInput,inFlightInputs.count<inputCapacity,let segment=pendingInput.pop() else{return}
        let committedAt=pendingCommitTimes.isEmpty ? nil : pendingCommitTimes.removeFirst()
        sendingInput=true;uploadingSamples=segment.samples;let ticket=generation
        func sendFrame(_ index:Int,_ offset:Int){
            guard self.generation==ticket,self.active,!self.protocolBackpressure else{return}
            if index==segment.frames.count {
                let ordinal=self.orderedInput.commit();self.inFlightInputs.insert(ordinal);self.inputCommitTimes[ordinal]=committedAt;self.inFlightSamples[ordinal]=self.uploadingSamples;if let turn=segment.diagnosticTurn{self.inFlightDiagnostics[ordinal]=turn};self.inFlightCommits[ordinal]=(index,offset,segment.localTranscript);self.retryFence.attempted();self.uploadingSamples=0;self.turnPending=true;self.awaitingInputQueued=true
                var message:[String:Any]=["type":"commitTurn","audioInputId":self.request["audioInputId"]!,"nextSequence":index,"sampleCount":offset];if let text=segment.localTranscript{message["localTranscript"]=text}
                self.send(message){[weak self] ok in
                    guard let self,self.generation==ticket,self.active else{return};self.sendingInput=false
                    guard ok else{return}
                    self.armResponseDeadline();self.pumpInput()
                };return
            }
            let bytes=segment.frames[index],count=bytes.count/2
            self.send(["type":"frame","audioInputId":self.request["audioInputId"]!,"frame":["frameId":UUID().uuidString.lowercased(),"sequence":index,"format":["encoding":"pcm_s16le","sampleRateHz":16000,"channels":1],"sampleOffset":offset,"sampleCount":count,"dataBase64":bytes.base64EncodedString()]]){ok in if ok{sendFrame(index+1,offset+count)}}
        }
        sendFrame(0,0)
    }
    private func retireLocalTask(){
        // Invalidate callbacks before cancellation, without discarding fallback PCM.
        localAttempt += 1;localTimeout?.invalidate();localTimeout=nil;localTask?.cancel();localTask=nil;localRequest=nil;localEnd=nil
    }
    private func cancelLocal(){
        retireLocalTask();localCommitted=false
    }
    private func beginLocal(){
        cancelLocal()
        guard SFSpeechRecognizer.authorizationStatus() == .authorized,let recognizer=localRecognizer,
              recognizer.isAvailable,recognizer.supportsOnDeviceRecognition else{return}
        let attempt=localAttempt,ticket=generation
        let speech=SFSpeechAudioBufferRecognitionRequest();speech.requiresOnDeviceRecognition=true;speech.shouldReportPartialResults=false
        let end=SpeechEnd();localRequest=speech;localEnd=end
        localTask=recognizer.recognitionTask(with:speech){[weak self] result,error in
            let ended=end.snapshot()
            DispatchQueue.main.async {
                guard let self,self.generation==ticket,self.localAttempt==attempt,self.active else{return}
                // A task that terminates before endAudio has not heard the full utterance.
                if error != nil || (!ended && result?.isFinal == true){
                    if self.localCommitted{self.finishLocal(nil)}else{self.retireLocalTask()}
                }else if let result=result,result.isFinal{self.finishLocal(result.bestTranscription.formattedString)}
            }
        }
    }
    private func appendLocal(_ bytes:Data){
        guard let speech=localRequest else{return}
        guard SFSpeechRecognizer.authorizationStatus() == .authorized,let recognizer=localRecognizer,
              recognizer.isAvailable,recognizer.supportsOnDeviceRecognition,
              let format=AVAudioFormat(commonFormat:.pcmFormatInt16,sampleRate:16000,channels:1,interleaved:false),
              let buffer=AVAudioPCMBuffer(pcmFormat:format,frameCapacity:AVAudioFrameCount(bytes.count/2)),
              let channel=buffer.int16ChannelData?[0],!bytes.isEmpty else{retireLocalTask();return}
        buffer.frameLength=AVAudioFrameCount(bytes.count/2)
        _=bytes.copyBytes(to:UnsafeMutableRawBufferPointer(start:channel,count:bytes.count))
        speech.append(buffer)
    }
    private func commitLocal(){
        localCommitted=true
        guard let speech=localRequest,let end=localEnd,let recognizer=localRecognizer,recognizer.isAvailable,recognizer.supportsOnDeviceRecognition,
              SFSpeechRecognizer.authorizationStatus() == .authorized else{finishLocal(nil);return}
        let attempt=localAttempt,ticket=generation
        phase="Transcribing on this iPhone";publish()
        end.mark();speech.endAudio()
        localTimeout=Timer.scheduledTimer(withTimeInterval:8,repeats:false){[weak self] _ in
            guard let self,self.generation==ticket,self.localAttempt==attempt else{return}
            self.finishLocal(nil)
        }
    }
    private func finishLocal(_ text:String?){
        guard active,localCommitted else{return}
        cancelLocal()
        guard pendingInput.resolveLocal(text) else{fail("Speech segment could not be resolved.",stage:"input");return}
        if text?.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty != false || (text?.utf16.count ?? 0)>16000{phase="Transcribing on your private server";publish()}
        pumpInput()
    }
    private func configureTranscription(_ negotiated:Bool){
        let ticket=generation
        func ready(_ status:SFSpeechRecognizerAuthorizationStatus){
            guard generation==ticket,active,accepted else{return}
            if negotiated && !forceServer && status == .authorized,let recognizer=SFSpeechRecognizer(locale:Locale.current),recognizer.supportsOnDeviceRecognition{localRecognizer=recognizer}
            do{try prepareEngine()}catch{if generation==ticket,active,accepted{engineFailure(error)}}
        }
        if negotiated && !forceServer && SFSpeechRecognizer(locale:Locale.current)?.supportsOnDeviceRecognition == true && SFSpeechRecognizer.authorizationStatus() == .notDetermined{
            SFSpeechRecognizer.requestAuthorization{status in DispatchQueue.main.async{ready(status)}}
        }else{ready(SFSpeechRecognizer.authorizationStatus())}
    }
    private func send(_ message:[String:Any],finished:((Bool)->Void)?=nil){
        guard let socket,let data=try? JSONSerialization.data(withJSONObject:message),let text=String(data:data,encoding:.utf8),sentMessages<128 else{finished?(false);if active{fail("Speech transport queue exceeded its bound. Start listening again.",stage:"backend")};return}
        sentMessages += 1;let ticket=generation
        socket.send(.string(text)){[weak self] error in DispatchQueue.main.async{finished?(error==nil);guard let self,self.generation==ticket else{return};self.sentMessages -= 1;if error != nil{self.fail("Speech connection lost. Check the private server and VPN.",stage:"backend")}}}
    }
    private func receive(_ ws:URLSessionWebSocketTask,ticket:Int){ws.receive{[weak self,weak ws] result in
        let deliveredAt=ProcessInfo.processInfo.systemUptime
        DispatchQueue.main.async{
        guard let self,let ws,self.generation==ticket,self.socket===ws else{return}
        self.maximumReadDispatch=max(self.maximumReadDispatch,ProcessInfo.processInfo.systemUptime-deliveredAt)
        do{let data:Data;switch try result.get(){case .string(let s):data=Data(s.utf8);case .data(let d):data=d;@unknown default:throw VoiceError.invalidMessage}
            guard let m=try JSONSerialization.jsonObject(with:data) as? [String:Any] else{throw VoiceError.invalidMessage}
            try self.message(m);self.transport.receivedSocketMessage(ws);if self.active{if self.queued >= 96000{self.lastAudioArrival=nil;self.resumeRead={[weak self,weak ws] in guard let self,let ws,self.generation==ticket else{return};self.receive(ws,ticket:ticket)}}else{self.receive(ws,ticket:ticket)}}
        }catch{self.diagnose(self.accepted ? "receive-error-after-accept":"receive-error-before-accept");self.fail("Speech processing stopped: the connection or audio response was invalid. Reconnect to retry.",stage:"backend")}
    }}}
    private func message(_ m:[String:Any]) throws {
        guard let type=m["type"] as? String else{throw VoiceError.invalidMessage}
        if type=="accepted"{guard !accepted,m["audioInputId"] as? String == request["audioInputId"] as? String else{throw VoiceError.invalidMessage};guard m["continuationMode"] as? String == OrderedVoiceInput.mode,let capacity=m["inputCapacity"] as? Int,(1...3).contains(capacity) else{fail("This server needs an update before voice conversation can start.",stage:"backend");return};inputCapacity=capacity;accepted=true;diagnose("socket-accepted");deadline?.invalidate();configureTranscription(m["localTranscription"] as? Bool == true);preloadCues();return}
        if type=="inputQueued" { guard m["audioInputId"] as? String == request["audioInputId"] as? String,let ordinal=m["inputSequence"] as? Int,inFlightInputs.contains(ordinal),ordinal==orderedInput.committed,awaitingInputQueued else{throw VoiceError.invalidMessage};awaitingInputQueued=false;blockedInput=nil;protocolBackpressure=false;inFlightCommits.removeValue(forKey:ordinal);lastQueuedInput=ordinal;if pendingInput.hasCompleted || pendingInput.hasCurrent || gate.speaking { if let n=orderedInput.continuation(through:lastQueuedInput){send(["type":"continueInput","audioInputId":request["audioInputId"]!,"afterCommitSequence":n]);supersedeOutput()} };pumpInput();return }
        if type=="inputSettled" { guard m["audioInputId"] as? String == request["audioInputId"] as? String,let ordinal=m["inputSequence"] as? Int,inFlightInputs.remove(ordinal) != nil,let committed=m["transcriptCommitted"] as? Bool else{throw VoiceError.invalidMessage};guard committed ? orderedInput.isResolved(ordinal) : orderedInput.settleWithoutFinal(sequence:ordinal) else{throw VoiceError.invalidMessage};inFlightSamples.removeValue(forKey:ordinal);inFlightDiagnostics.removeValue(forKey:ordinal);inFlightCommits.removeValue(forKey:ordinal);if !committed{inputCommitTimes.removeValue(forKey:ordinal);inputFailureNotice="A speech segment could not be transcribed; later accepted speech may still be processed."};retryFence.settled();retryBlockedInput();pumpInput();publish();return }
        if type=="inputBackpressure" { guard m["audioInputId"] as? String == request["audioInputId"] as? String,let last=m["afterCommitSequence"] as? Int,last+1==orderedInput.committed,awaitingInputQueued,inFlightCommits[last+1] != nil else{throw VoiceError.invalidMessage};protocolBackpressure=true;awaitingInputQueued=false;blockedInput=last+1;phase="Waiting for transcription capacity; earlier speech is still processing.";if retryFence.mayRetry{retryBlockedInput()};publish();return }
        if type=="diagnosticsStopped" {
            if let d=m["diagnostics"] as? [String:Any],transport.audit.stopFromServer(version:d["version"] as? Int,session:d["session"] as? String,attempt:d["attempt"] as? String,reason:d["reason"] as? String){transport.auditStopConfirmed?();transport.auditChanged?()}
            return
        }
        if type=="error"{diagnostic?(.socketFailed,nil);let problem=m["problem"] as? [String:Any],message=problem?["message"] as? String;if m["inputScope"] as? String == "uncommittedInput",m["acceptedInputsPreserved"] as? Bool == true {protocolBackpressure=true;sendingInput=false;uploadingSamples=0;pauseForInputLimit("The current speech segment was rejected; earlier accepted speech is still processing.");return};if problem?["code"] as? String == "audio_input_scope_changed" {authorizationChanged?()};fail("Server: "+(message.map{String($0.filter{!$0.isNewline && !$0.unicodeScalars.contains(where:{$0.value<32})}.prefix(350))} ?? "Speech processing was rejected."),stage:"backend");return}
        let event=m["event"] as? [String:Any],trace=(m["interactionTraceId"] as? String) ?? (event?["interactionTraceId"] as? String)
        guard let trace else{return}
        if type=="transcript" {
            guard let final=OrderedVoiceFinal(message:m),final.trace==trace else{throw VoiceError.invalidMessage}
            if orderedInput.isResolved(final.inputSequence) { return }
            guard orderedInput.acceptFinal(sequence:final.inputSequence,revision:final.revision) else{throw VoiceError.invalidMessage}
            let event=VoiceDiagnostic.transcript(final.text);diagnosticTurn?(event,nil,inFlightDiagnostics[final.inputSequence])
            if event == .voiceTranscribed { activity.transcribed();publish();emit(["type":"transcript","role":"user","text":final.text,"trace":final.trace,"reviewListRequest":m["reviewListRequest"] as? Bool ?? false]) };return
        }
        if reply.retired.contains(trace){
            if type=="response",let payload=event?["payload"] as? [String:Any],payload["type"] as? String=="terminal",let turn=auditTurns[trace],let labels=transport.audit.correlation(){_=transport.audit.record(.retiredTerminal,session:labels.session,attempt:labels.attempt,turn:turn)}
            return
        }
        if type=="turnStarted"{guard let inputSequence=m["inputSequence"] as? Int,inputSequence>0,inputSequence<=orderedInput.committed else{throw VoiceError.invalidMessage};if orderedInput.isSuperseded(inputSequence){inputCommitTimes.removeValue(forKey:inputSequence);try reply.ignore(trace);return};diagnosticTurn?(.voiceTurnStarted,nil,inFlightDiagnostics[inputSequence]);replyInputSequence=inputSequence;replyDiagnosticTurn=inFlightDiagnostics[inputSequence];try reply.begin(trace);
            if let audit=m["diagnostics"] as? [String:Any],audit["version"] as? Int==1,let sid=audit["session"] as? String,let attempt=audit["attempt"] as? String,let turn=audit["turn"] as? Int,transport.audit.record(.turnStarted,session:sid,attempt:attempt,turn:turn){auditTurns[trace]=turn;auditTurn=turn;diagnostic?(.auditTurnEnrolled,nil)}
            retireCue();outputGeneration += 1
            // ReplyStream.begin has admitted a fresh turn, before any of
            // its buffers are scheduled. A paused player retains its old time.
            if queued==0{player?.stop()}
            answerTimeline.begin(generation:outputGeneration,trace:trace,endpoint:request["endpointId"] as? String ?? "")
            cueTiming=["trace":trace,"generation":outputGeneration,"clock":"systemUptime / AVAudioTime host time"];cueTiming["gateCommitUptime"]=inputCommitTimes.removeValue(forKey:inputSequence);cueTiming["turnStartedReceived"]=ProcessInfo.processInfo.systemUptime;if let calibration=cueClockCalibration{cueTiming["clockCalibration"]=calibration};answerRenderObserved=false;cueFence.begin(trace:trace,generation:outputGeneration);playback.begin(generation:outputGeneration);lastAudioArrival=nil;played=0;armResponseDeadline();activity.committed();phase="Transcribing your speech";publish();return}
        if type=="acknowledgment" || type=="acknowledgmentRetired" {
            guard trace==reply.trace else{return}
            let wire=m["outputGeneration"] as? String
            if m["outputGeneration"] != nil && wire == nil{return}
            if type=="acknowledgmentRetired" {
                let reason=m["reason"] as? String
                if reason=="lookupSettled" || reason=="answerReady" {
                    closeCueEligibility(trace:trace,wire:wire)
                }else if cueFence.retire(trace:trace,generation:outputGeneration,wireGeneration:wire){retireCue()}
            }else{offerCue(trace:trace,wire:wire,catalog:m["catalog"] as? [String:Any])}
            return
        }
        guard trace==reply.trace else{throw VoiceError.staleTurn}
        if type=="stopPlayback"{interruptReply("Stopped by runtime");if let reason=m["reason"] as? String,["audio_input_scope_changed","runtime_input_stale"].contains(reason){authorizationChanged?()};return}
        if type=="listSurface" {
            guard reply.trace==trace,let messages=m["messages"] as? [[String:Any]],messages.count==2 else{return}
            emit(["type":"listSurface","trace":trace,"messages":messages]);return
        }
        if type=="response",let payload=event?["payload"] as? [String:Any]{
            if payload["type"] as? String == "textDelta",let text=payload["text"] as? String,text.count<=16000{closeCueEligibility(trace:trace,wire:nil);activity.receivedText();emit(["type":"textDelta","text":text,"trace":trace])}
            if payload["type"] as? String == "terminal"{retireCue();let state=payload["state"] as? String;auditRecord(state=="completed" ? .terminalCompleted:state=="interrupted" ? .terminalInterrupted:.terminalFailed);let problem=payload["error"] as? [String:Any];if let failure=VoiceDiagnostic.terminal(state:payload["state"] as? String,code:problem?["code"] as? String){let origin=FailureOrigin.decode(payload["failureOrigin"]);diagnosticFailure?(failure.0,failure.1,replyDiagnosticTurn,origin);outputGeneration += 1;answerTimeline.retire(generation:outputGeneration);playback.stop(generation:outputGeneration);player?.stop();reply.retire();turnPending=false;deadline?.invalidate();phase=VoiceDiagnostic.userFailureMessage(origin.stage);publish();return};try reply.finish(trace);diagnosticTurn?(.voiceGenerationDone,nil,replyDiagnosticTurn);activity.generationFinished();applyPlayback(playback.finish(generation:outputGeneration,at:ProcessInfo.processInfo.systemUptime));completeIfReady()}
        }
        if type=="audio"{
            guard let chunk=m["chunk"] as? [String:Any],let segment=chunk["segmentId"] as? String,let frame=chunk["frame"] as? [String:Any],let format=frame["format"] as? [String:Any],format["encoding"] as? String == "pcm_s16le",format["sampleRateHz"] as? Int == 48000,format["channels"] as? Int == 1,let n=frame["sampleCount"] as? Int,let seq=frame["sequence"] as? Int,let offset=frame["sampleOffset"] as? Int,let encoded=frame["dataBase64"] as? String,let bytes=Data(base64Encoded:encoded) else{throw VoiceError.invalidFrame}
            let first=reply.totalSamples==0
            try reply.accept(trace:trace,segment:segment,sequence:seq,offset:offset,count:n,bytes:bytes,queuedSamples:queued)
            if first{closeCueEligibility(trace:trace,wire:nil);cueTiming["firstAnswerPCMReceived"]=ProcessInfo.processInfo.systemUptime;auditRecord(.firstPCM,value:n)}
            guard let player,let buffer=AVAudioPCMBuffer(pcmFormat:AVAudioFormat(standardFormatWithSampleRate:48000,channels:1)!,frameCapacity:AVAudioFrameCount(n)) else{throw VoiceError.invalidFrame}
            buffer.frameLength=AVAudioFrameCount(n);var energy:Float=0
            for (i,value) in try PlaybackPCM.decode(bytes,samples:n).enumerated(){buffer.floatChannelData![0][i]=value;energy += value*value}
            let now=ProcessInfo.processInfo.systemUptime
            // Delivery gaps include provider, network and client scheduling;
            // intentionally paused reads are excluded by clearing the baseline.
            if let previous=lastAudioArrival{let gap=now-previous;maximumAudioGap=max(maximumAudioGap,gap);if gap>=0.25{diagnose("delivery-gap-\(Int(min(999999,gap*1000)))ms")}};lastAudioArrival=now
            let completion=try playback.enqueue(samples:n,generation:outputGeneration,at:now)
            let ticket=outputGeneration,level=sqrt(energy/Float(n));playbackLevel=level
            answerTimeline.append(generation:ticket,segment:segment,frame:frame["frameId"] as? String ?? "",
                offset:offset,count:n,amplitude:level,timing:chunk["timing"] as? [String:Any])
            player.scheduleBuffer(buffer,completionCallbackType:.dataPlayedBack){[weak self] _ in
                let callbackAt=ProcessInfo.processInfo.systemUptime
                DispatchQueue.main.async{
                guard let self,self.outputGeneration==ticket,self.active,self.accepted,self.engine?.isRunning==true else{return}
                self.maximumCallbackDispatch=max(self.maximumCallbackDispatch,ProcessInfo.processInfo.systemUptime-callbackAt)
                let before=self.queued,action=self.playback.completed(completion)
                self.played += before-self.queued;self.amplitude=self.playback.isPlaying ? level:0
                self.applyPlayback(action);self.completeIfReady()
                if self.queued<96000,let resume=self.resumeRead{self.resumeRead=nil;self.lastAudioArrival=ProcessInfo.processInfo.systemUptime;resume()}
            }}
            applyPlayback(playback.playbackAction(generation:outputGeneration,at:now));armPlaybackDeadline();publish()
        }
    }
    func withdrawAcknowledgmentMapping(_ id:String){
        guard request["acknowledgmentMouthMappingId"] as? String==id else{return}
        request.removeValue(forKey:"acknowledgmentMouthMapping")
        request.removeValue(forKey:"acknowledgmentMouthMappingId")
        request.removeValue(forKey:"acknowledgmentAmplitudeRevision")
        clearCues();publish()
    }
    private func clearCues(){
        cueClockCalibration=nil;cueTiming.removeValue(forKey:"clockCalibration");retireCue();cueTasks.forEach{$0.cancel()};cueTasks=[];cueScope=nil;cueOwner=nil;cueContext=nil;cueDeclaredCount=0;cueRefreshAt=ProcessInfo.processInfo.systemUptime+60;cueCache=[];cueBinding=nil;cueRevision=nil;cuePrevious=nil
    }
    private func closeCueEligibility(trace:String,wire:String?){
        guard trace==reply.trace,wire==nil || wire==trace else{return}
        // Actual player clock evidence, not schedule/event receipt: an invalid
        // or unstarted cue is retired; an already-rendering cue stays fenced
        // to its original ticket during answer prebuffering.
        let rendered=(cueSample()["playing"] as? Bool == true) && cueRenderObserved
        if cueFence.closeEligibility(trace:trace,generation:outputGeneration,wireGeneration:wire,rendered:rendered){retireCue()}
    }
    private func retireCue(publishState:Bool=true){
        cueFence.invalidate();cueMeter?.invalidate();cueMeter=nil
        if cueActive != nil{cueTiming["cueRetired"]=ProcessInfo.processInfo.systemUptime;cueActive=nil;cuePlayer?.stop();cueRenderObserved=false;if publishState{publish()}}
    }
    private func preloadCues(){
        cueRefreshAt=ProcessInfo.processInfo.systemUptime+60
        guard let assistant=request["assistantId"] as? String,UUID(uuidString:assistant) != nil,
              let owner=transport.currentEffectiveOwner,transport.effectiveIsSelf,
              let session=request["sessionId"] as? String,UUID(uuidString:session)==UUID(uuidString:owner.session),
              let mapping=request["acknowledgmentMouthMapping"] as? [String:[String]],!mapping.isEmpty,
              let mappingId=request["acknowledgmentMouthMappingId"] as? String,UUID(uuidString:mappingId) != nil else{return}
        let amplitudeRevision=request["acknowledgmentAmplitudeRevision"] as? String
        let scope=UUID().uuidString;cueScope=scope;cueOwner=owner;cueContext=transport.healthPreferenceContextReference;cueRefreshAt=ProcessInfo.processInfo.systemUptime+60
        cueTasks.forEach{$0.cancel()};cueTasks=[]
        let path="/api/runtime/v1/assistants/\(assistant)/acknowledgments"
        let ticket=generation
        func current()->Bool{self.generation==ticket && self.cueScope==scope && (self.request["acknowledgmentMouthMappingId"] as? String)==mappingId && self.active && self.accepted && self.transport.effectiveIsSelf && self.transport.currentEffectiveOwner?.session==owner.session && self.transport.currentEffectiveOwner?.principal==owner.principal && self.transport.healthPreferenceContextReference==self.cueContext}
        func fetch(_ suffix:String,_ limit:Int,_ done:@escaping(Data?)->Void){
            guard current() else{return}
            if let task=transport.request(path+suffix,timeout:10,internalAcknowledgment:true,maxBytes:limit,done:{result in
                guard current() else{return}
                if case .success(let (data,http))=result,http.statusCode==200{done(data)}else{done(nil)}
            }){cueTasks.append(task)}
        }
        let manifestSentMs=ProcessInfo.processInfo.systemUptime*1000
        fetch("",100000){ data in
            let manifestReceivedMs=ProcessInfo.processInfo.systemUptime*1000
            guard let data,let manifest=(try? JSONSerialization.jsonObject(with:data)) as? [String:Any],
                  manifest["schemaVersion"] as? String=="1.0.0",manifest["assistantId"] as? String==assistant,
                  manifest["enabled"] as? Bool==true,let revision=manifest["revision"] as? Int,revision>=0,
                  let binding=manifest["binding"] as? String,Self.validDigest(binding),
                  let clips=manifest["clips"] as? [[String:Any]],clips.count<=5 else{self.clearCues();return}
            // Same existing scoped manifest response, no extra clock request.
            // An absent or invalid field is explicitly uncalibrated.
            if let calibration=AcknowledgmentClockCalibration(timing:manifest["timing"] as? [String:Any],sentMs:manifestSentMs,receivedMs:manifestReceivedMs){
                self.cueClockCalibration=calibration.metadata.merging(["catalogRevision":revision,"catalogBinding":binding]){_,new in new}
            }else{self.cueClockCalibration=nil}
            if self.reply.trace != nil{if let calibration=self.cueClockCalibration{self.cueTiming["clockCalibration"]=calibration}else{self.cueTiming.removeValue(forKey:"clockCalibration")}}
            if self.cueRevision==revision,self.cueBinding==binding,self.cueCache.count==clips.count{return}
            if self.cueRevision != nil && (self.cueRevision != revision || self.cueBinding != binding){self.retireCue();self.cueCache=[];self.cueRevision=nil;self.cueBinding=nil}
            self.cueDeclaredCount=clips.count;var entries=[CachedCue]()
            func next(_ i:Int){
                guard current() else{return}
                if i==clips.count{self.cueCache=entries;self.cueRevision=revision;self.cueBinding=binding;self.publish();return}
                let clip=clips[i]
                guard let id=clip["id"] as? String,UUID(uuidString:id) != nil,!entries.contains(where:{$0.id==id}),
                      let a=clip["audio"] as? [String:Any],let audioSHA=a["sha256"] as? String,Self.validDigest(audioSHA),
                      a["format"] as? String=="pcm_s16le",a["channels"] as? Int==1,a["sampleRateHz"] as? Int==48000,
                      let bytes=a["bytes"] as? Int,bytes>=2,bytes<=288000,bytes%2==0,
                      let duration=a["durationMs"] as? Double,duration==Double(bytes)/96,
                      clip["synchronized"] as? Bool==true,let v=clip["visemes"] as? [String:Any],
                      let trackSHA=v["sha256"] as? String,Self.validDigest(trackSHA),
                      let trackBytes=v["bytes"] as? Int,trackBytes>0,trackBytes<=100000,
                      let cueSet=v["cueSet"] as? String,let supported=mapping[cueSet],!supported.isEmpty,
                      let analysis=v["analysisRevision"] as? String,!analysis.isEmpty,analysis.count<=128 else{next(i+1);return}
                let amplitude=cueSet==AcknowledgmentAmplitude.cueSet
                guard amplitude || !cueSet.hasPrefix("lifestream-pcm-amplitude/") else{next(i+1);return}
                guard !amplitude || (analysis==AcknowledgmentAmplitude.analysisRevision && amplitudeRevision==analysis && supported==AcknowledgmentAmplitude.classes && AcknowledgmentAmplitude.number(a["channels"])==1 && AcknowledgmentAmplitude.number(a["sampleRateHz"])==48000 && AcknowledgmentAmplitude.number(a["bytes"])==Double(bytes) && AcknowledgmentAmplitude.number(a["durationMs"])==duration) else{next(i+1);return}
                let expiry=(clip["expiresAt"] as? String).flatMap{value -> Date? in
                    let formatter=ISO8601DateFormatter();formatter.formatOptions=[.withInternetDateTime,.withFractionalSeconds]
                    return formatter.date(from:value) ?? ISO8601DateFormatter().date(from:value)
                }
                guard clip["expiresAt"] is NSNull || expiry != nil else{next(i+1);return}
                fetch("/audio/"+audioSHA,bytes){audio in
                    guard let audio,audio.count==bytes else{next(i+1);return}
                    fetch("/visemes/"+trackSHA,trackBytes){trackData in
                        guard let trackData,trackData.count==trackBytes else{next(i+1);return}
                        self.cueDecodeQueue.async{
                            let entry:CachedCue? = {
                                guard Self.digest(audio)==audioSHA,Self.digest(trackData)==trackSHA,
                                      let track=(try? JSONSerialization.jsonObject(with:trackData)) as? [String:Any],
                                      track["schemaVersion"] as? String=="1.0.0",track["audioSha256"] as? String==audioSHA,
                                      track["durationMs"] as? Double==duration,track["timeUnit"] as? String=="ms",track["timeOrigin"] as? String=="audio-start",
                                      track["cueSet"] as? String==cueSet,track["analysisRevision"] as? String==analysis,
                                      let cues=track["cues"] as? [[String:Any]],!cues.isEmpty,cues.count<=600 else{return nil}
                                var previous=0.0
                                for cue in cues{
                                    guard let start=cue["startMs"] as? Double,let end=cue["endMs"] as? Double,start>=previous,end>start,end<=duration,
                                          let name=cue["cue"] as? String,!name.isEmpty,name.count<=128,supported.contains(name) else{return nil}
                                    previous=end
                                }
                                guard let format=AVAudioFormat(standardFormatWithSampleRate:48000,channels:1),
                                      let pcm=AVAudioPCMBuffer(pcmFormat:format,frameCapacity:AVAudioFrameCount(bytes/2)),
                                      let samples=try? PlaybackPCM.decodeAcknowledgment(audio,samples:bytes/2),let channel=pcm.floatChannelData?[0] else{return nil}
                                if amplitude {
                                    let intervals=cues.compactMap(AcknowledgmentAmplitude.interval)
                                    guard AcknowledgmentAmplitude.number(track["durationMs"])==duration,intervals.count==cues.count,AcknowledgmentAmplitude.validates(intervals,samples:samples) else{return nil}
                                }
                                pcm.frameLength=AVAudioFrameCount(samples.count)
                                for (index,value) in samples.enumerated(){channel[index]=value}
                                return CachedCue(id:id,buffer:pcm,expires:expiry,cueSet:cueSet,analysisRevision:analysis,cues:cues)
                            }()
                            DispatchQueue.main.async{guard current() else{return};if let entry{entries.append(entry)};next(i+1)}
                        }
                    }
                }
            }
            next(0)
        }
    }
    private static func validDigest(_ value:String)->Bool{value.count==64 && value.range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil}
    private static func digest(_ data:Data)->String{SHA256.hash(data:data).map{String(format:"%02x",$0)}.joined()}
    private func offerCue(trace:String,wire:String?,catalog:[String:Any]?){
        guard let ticket=cueFence.offer(trace:trace,generation:outputGeneration,wireGeneration:wire) else{return}
        cueTiming["cueOfferReceived"]=ProcessInfo.processInfo.systemUptime;cueTiming["cueOutcome"]="skipped"
        guard active,accepted,UIApplication.shared.applicationState == .active,!gate.speaking,let ordinal=replyInputSequence,!orderedInput.isSuperseded(ordinal),reply.totalSamples==0,!reply.terminal,queued==0,
              engine?.isRunning==true,let player=cuePlayer,transport.effectiveIsSelf,
              transport.currentEffectiveOwner?.principal==cueOwner?.principal,transport.currentEffectiveOwner?.session==cueOwner?.session,
              transport.healthPreferenceContextReference==cueContext,
              let catalog,let ids=catalog["clipIds"] as? [String],ids.count<=5,
              catalog["revision"] as? Int==cueRevision,catalog["binding"] as? String==cueBinding else{return}
        // The renderer must explicitly provide the current trusted mapping.
        guard let mapping=request["acknowledgmentMouthMapping"] as? [String:[String]] else{return}
        let eligible=cueCache.filter{entry in
            // TTL permits server-side gradual rotation, not local expiry. The current offer is authoritative.
            ids.contains(entry.id) &&
            (entry.cueSet != AcknowledgmentAmplitude.cueSet || (entry.analysisRevision==AcknowledgmentAmplitude.analysisRevision && (request["acknowledgmentAmplitudeRevision"] as? String)==entry.analysisRevision && mapping[entry.cueSet]==AcknowledgmentAmplitude.classes)) &&
            entry.cues.allSatisfy{cue in mapping[entry.cueSet]?.contains(cue["cue"] as? String ?? "")==true}
        }
        guard let entry=eligible.first(where:{$0.id != cuePrevious}) ?? eligible.first else{return}
        cuePrevious=entry.id;cueActive=(ticket,entry);cueRenderObserved=false;cueTiming["cueScheduled"]=ProcessInfo.processInfo.systemUptime;cueTiming["cueOutcome"]="scheduled"
        player.scheduleBuffer(entry.buffer,completionCallbackType:.dataPlayedBack){[weak self] _ in
            DispatchQueue.main.async{guard let self,self.cueFence.permits(ticket),self.cueActive?.0==ticket else{return};self.retireCue()}
        }
        player.play();let timer=Timer(timeInterval:0.02,repeats:true){[weak self] _ in guard let self,self.cueFence.permits(ticket),self.cueActive?.0==ticket else{return};self.publish()};cueMeter=timer;RunLoop.main.add(timer,forMode:.common);publish()
    }
    private func cueSample()->[String:Any]{
        guard let (ticket,entry)=cueActive,cueFence.permits(ticket),engine?.isRunning==true,let node=cuePlayer,
              let observation=PlaybackRenderClock.sample(player:node,maximumSamples:Int64(entry.buffer.frameLength)) else{return [:]}
        let render=observation.render,clock=observation.player
        let offset=Int(observation.offset),ms=Double(offset)/48
        if !cueRenderObserved,recordRenderStart("cue",render:render,clock:clock,scheduledKey:"cueScheduled"){cueRenderObserved=true;cueTiming["cueOutcome"]="render-observed"}
        guard cueRenderObserved else{return [:]}
        let viseme=entry.cues.first{($0["startMs"] as? Double ?? -1)<=ms && ms<($0["endMs"] as? Double ?? -1)}?["cue"] as? String
        let count=min(480,Int(entry.buffer.frameLength)-offset),channel=entry.buffer.floatChannelData![0]
        var energy:Float=0;for index in offset..<(offset+count){energy += channel[index]*channel[index]}
        var sample:[String:Any]=["playing":true,"amplitude":sqrt(energy/Float(count)),"acknowledgment":true,"trace":ticket.trace,"segmentId":entry.id,"sampleOffset":offset,"sampleRateHz":48000,"playbackEpoch":outputGeneration,"clock":"AVAudioPlayerNode.playerTime","cueSet":entry.cueSet,"analysisRevision":entry.analysisRevision]
        if entry.cueSet==AcknowledgmentAmplitude.cueSet {sample["amplitudeCue"]=viseme as Any? ?? NSNull()}
        else{sample["viseme"]=viseme as Any? ?? NSNull()}
        return sample
    }
    // Bracket the local audio host clock by monotonic uptime; this is a render
    // estimate, not an acoustic onset or a server/client clock calibration.
    private func recordRenderStart(_ prefix:String,render:AVAudioTime,clock:AVAudioTime,scheduledKey:String)->Bool{
        guard render.isHostTimeValid,render.isSampleTimeValid,clock.isSampleTimeValid,clock.sampleRate.isFinite,clock.sampleRate>0,clock.sampleTime>=0,
              let scheduled=cueTiming[scheduledKey] as? Double else{return false}
        let before=ProcessInfo.processInfo.systemUptime
        let hostNow=AVAudioTime.seconds(forHostTime:mach_absolute_time())
        let after=ProcessInfo.processInfo.systemUptime
        let hostStart=AVAudioTime.seconds(forHostTime:render.hostTime)-Double(clock.sampleTime)/clock.sampleRate
        let estimate=hostStart-hostNow+(before+after)/2
        guard estimate>=scheduled-(after-before)/2,estimate<=after+(after-before)/2 else{return false}
        cueTiming[prefix+"RenderStartHostSeconds"]=hostStart
        cueTiming[prefix+"RenderStartUptimeEstimate"]=estimate
        cueTiming[prefix+"RenderObserved"]=after
        cueTiming[prefix+"LocalClockBracketSeconds"]=after-before
        // Report route properties separately from the observed render clock.
        // Their sum is only a rough output-delay estimate, not acoustics.
        let outputLatency=audio.outputLatency,bufferDuration=audio.ioBufferDuration
        if outputLatency.isFinite,outputLatency>=0,bufferDuration.isFinite,bufferDuration>=0,(outputLatency+bufferDuration).isFinite {
            cueTiming[prefix+"RouteOutputLatencySeconds"]=outputLatency
            cueTiming[prefix+"RouteIOBufferDurationSeconds"]=bufferDuration
            cueTiming[prefix+"RouteAdditionalDelayEstimateSeconds"]=outputLatency+bufferDuration
            cueTiming[prefix+"RouteDelayEstimateKind"]="reported output latency plus IO buffer; not acoustic measurement"
        }
        return true
    }
    private func completeIfReady(){if reply.terminal && queued==0{send(["type":"playbackSettled","interactionTraceId":reply.trace!,"outcome":"completed","receivedSamples":reply.totalSamples]);reply.retire();turnPending=false;diagnosticTurn?(.voiceTurnCompleted,nil,replyDiagnosticTurn);replyInputSequence=nil;replyDiagnosticTurn=nil;activity.completed();phase="Listening · speak, then pause to send";deadline?.invalidate();publish()}}
    private func applyPlayback(_ action:PlaybackBuffer.Action){
        switch action {
        case .none:
            if queued>0,!playback.isPlaying{activity.playbackDrained();phase="Preparing speech"}
        case .start:
            playbackTimer?.invalidate();playbackTimer=nil
            guard active,accepted,engine?.isRunning==true,let player else{retireCue();return}
            // The answer's queued buffers are already ready. Stop only the cue
            // node immediately before answer play, never reset the answer node
            // or wait for a cue completion callback/bridge publication.
            retireCue(publishState:false)
            if cueTiming["answerScheduled"] == nil{cueTiming["answerScheduled"]=ProcessInfo.processInfo.systemUptime}
            player.play();auditRecord(.playbackStart);amplitude=playbackLevel;activity.playing();phase="Speaking"
            diagnose("start-\(playback.lastStartReason?.rawValue ?? "unknown")-\(playback.lastStartQueuedSamples/48)ms")
        case .pause:
            let last=player.flatMap{PlaybackRenderClock.sample(player:$0,maximumSamples:Int64.max)?.offset}
            player?.pause()
            answerTimeline.drained(generation:outputGeneration,playerSample:last)
            queueDrains += 1;amplitude=0;activity.playbackDrained();phase="Waiting for more speech";diagnose("queue-drained")
        case .finished:
            answerTimeline.retire(generation:outputGeneration)
            retireCue(publishState:false);player?.pause();playbackTimer?.invalidate();playbackTimer=nil;amplitude=0;activity.playbackDrained();diagnose("playback-finished")
        }
    }
    private func armPlaybackDeadline(){
        guard playbackTimer==nil,let until=playback.startupDeadline else{return}
        let ticket=outputGeneration
        let timer=Timer(timeInterval:max(0.001,until-ProcessInfo.processInfo.systemUptime),repeats:false){[weak self] _ in
            guard let self,self.outputGeneration==ticket,self.active,self.accepted,self.engine?.isRunning==true else{return}
            self.playbackTimer=nil
            self.applyPlayback(self.playback.playbackAction(generation:ticket,at:ProcessInfo.processInfo.systemUptime))
            self.armPlaybackDeadline();self.publish()
        }
        playbackTimer=timer;RunLoop.main.add(timer,forMode:.common)
    }
    private func auditSend(_ message:[String:Any]) {
        guard let socket,let data=try? JSONSerialization.data(withJSONObject:message),let text=String(data:data,encoding:.utf8) else{return}
        socket.send(.string(text)){_ in} // Audit delivery cannot stop ordinary voice.
    }
    private func auditConsent(_ kind:VoiceAuditConsent){
        guard UIApplication.shared.applicationState == .active,!background,let c=transport.audit.nextConsent(kind) else{return}
        auditSend(["type":"diagnosticsConsent","diagnostics":["version":1,"session":c.session,"attempt":c.attempt,"sequence":c.sequence,"kind":c.kind]])
    }
    private func beginAuditHeartbeat(){
        auditTimer?.invalidate();guard transport.audit.correlation() != nil,!background else{return}
        auditConsent(.heartbeat);let timer=Timer(timeInterval:1,repeats:true){[weak self] _ in self?.auditConsent(.heartbeat)};auditTimer=timer;RunLoop.main.add(timer,forMode:.common)
    }
    func stopAudit(){
        auditTimer?.invalidate();auditTimer=nil
        if let labels=transport.audit.correlation(){auditRecord(.auditStopRequested);auditStopping?();auditSend(["type":"diagnosticsStop","diagnostics":["version":1,"session":labels.session,"attempt":labels.attempt]])}
    }
    private func auditRecord(_ event:VoiceAuditEvent,value:Int?=nil){guard let labels=transport.audit.correlation(),let turn=auditTurn else{return};_=transport.audit.record(event,session:labels.session,attempt:labels.attempt,turn:turn,value:value)}
    /// Stop obsolete output locally without cancelling its admitted recognition.
    private func supersedeOutput() {
        if reply.trace != nil { speechInterruptions += 1;diagnose("speech-interrupt") }
        retireCue();outputGeneration += 1;answerTimeline.retire(generation:outputGeneration);playback.stop(generation:outputGeneration);playbackTimer?.invalidate();playbackTimer=nil
        player?.stop();amplitude=0;played=0;activity.completed()
        if let trace=reply.trace { send(["type":"playbackSettled","interactionTraceId":trace,"outcome":"stopped","receivedSamples":reply.totalSamples]);reply.retire() }
        turnPending=false;deadline?.invalidate();if let resume=resumeRead{resumeRead=nil;resume()}
    }
    private func interruptReply(_ reason:String,settlementSent:((Bool)->Void)?=nil){
        if reply.trace != nil{auditRecord(reason=="New speech" ? .speechInterrupt:reason=="Stopped by runtime" ? .runtimeStop:.localStop);if reason=="New speech"{speechInterruptions += 1;diagnose("speech-interrupt")}else{diagnose("reply-cancel")}}
        retireCue();outputGeneration += 1;answerTimeline.retire(generation:outputGeneration);playback.stop(generation:outputGeneration);playbackTimer?.invalidate();playbackTimer=nil
        player?.stop();amplitude=0;played=0;activity.completed()
        if let trace=reply.trace{send(["type":"interrupt","interactionTraceId":trace,"reason":reason]);send(["type":"playbackSettled","interactionTraceId":trace,"outcome":"stopped","receivedSamples":reply.totalSamples],finished:settlementSent);reply.retire()}else{settlementSent?(false)};turnPending=false;deadline?.invalidate();if let resume=resumeRead{resumeRead=nil;resume()}
    }
    func stop(_ reason:String="Stopped",preservingGraph:Bool=false){
        if reply.trace != nil{auditRecord(.localStop)}
        stopAudit();clearCues();cueTiming=[:]
        if active || engine != nil{diagnose(preservingGraph ? "pause-graph":"stop")}
        if engine != nil{lastPlaybackDiagnostics=playbackDiagnostics()}
        // Stop local output immediately, but keep this socket alive until the
        // ordered playback-settlement send finishes (or the bounded fallback).
        // The server remains the authority for releasing the output lease.
        let oldSocket=socket,hadReply=reply.trace != nil
        let fence=SettlementCloseFence{[weak self] sent in
            if hadReply{self?.diagnostic?(sent ? .socketSettlementSent:.socketSettlementFailed,nil)}
            oldSocket?.cancel(with:.normalClosure,reason:nil)
        }
        if hadReply && oldSocket != nil {DispatchQueue.main.asyncAfter(deadline:.now()+1){fence.finish(false)};interruptReply(reason,settlementSent:{fence.finish($0)})}else{interruptReply(reason);fence.finish(false)}
        transport.audit.endAttempt();auditTurns.removeAll();auditTurn=nil
        cancelLocal();localRecognizer=nil;generation += 1;captureLifecycle.stop(generation:generation);active=false;accepted=false;background=false;finishingSpeech=false;gate.reset();pendingInput.clear();pendingCommitTimes=[];inputCommitTimes=[:];inFlightInputs.removeAll();inFlightSamples.removeAll();inFlightDiagnostics.removeAll();inFlightCommits.removeAll();retryFence=InputRetryFence();replyInputSequence=nil;replyDiagnosticTurn=nil;inputFailureNotice=nil;uploadingSamples=0;lastQueuedInput=0;inputCapacity=0;sendingInput=false;capturePausedForBackpressure=false;protocolBackpressure=false;awaitingInputQueued=false;blockedInput=nil;activity.stop();sentMessages=0;turnPending=false
        socket=nil;transport.socketOpened=nil;transport.socketClosed=nil
        graphOwner.stop(recovering:preservingGraph,stop:{graph in
            if tapInstalled{graph.engine.inputNode.removeTap(onBus:0);tapInstalled=false}
            graph.player.stop();graph.engine.stop()
        },deactivate:{try? audio.setActive(false,options:.notifyOthersOnDeactivation)})
        lastCaptureStats=capture?.snapshot() ?? lastCaptureStats;capture=nil
        meter?.invalidate();deadline?.invalidate();inputRouteTimer?.invalidate();meter=nil;deadline=nil;inputRouteTimer=nil
        remoteTargets.forEach{$0.0.isEnabled=false};MPNowPlayingInfoCenter.default().nowPlayingInfo=nil
        resumeRead=nil;phase=reason;publish()
    }
    private func fail(_ message:String,stage:String){stop(message);activity.fail(message,stage:stage);publish()}
    private func armResponseDeadline(){deadline?.invalidate();let ticket=generation;deadline=Timer.scheduledTimer(withTimeInterval:180,repeats:false){[weak self] _ in guard let self,self.generation==ticket else{return};self.fail("The backend did not complete the response within 3 minutes. Please retry.",stage:"backend")}}
    private func meterTick(){
        if !answerRenderObserved,playback.isPlaying,engine?.isRunning==true,let player,let observation=PlaybackRenderClock.sample(player:player,maximumSamples:Int64(reply.totalSamples)){answerRenderObserved=recordRenderStart("answer",render:observation.render,clock:observation.player,scheduledKey:"answerScheduled")}
        if cueScope != nil && (!transport.effectiveIsSelf || transport.currentEffectiveOwner?.principal != cueOwner?.principal || transport.currentEffectiveOwner?.session != cueOwner?.session || transport.healthPreferenceContextReference != cueContext){clearCues()}
        if active && accepted && !turnPending && reply.trace==nil && !gate.speaking && !pendingInput.hasCompleted && !pendingInput.hasCurrent && !sendingInput && ProcessInfo.processInfo.systemUptime>=cueRefreshAt && UIApplication.shared.applicationState == .active{preloadCues()}
        if capturePausedForBackpressure { return }
        let stats=capture?.snapshot()
        if let failure=captureLifecycle.failure(generation:generation,now:ProcessInfo.processInfo.systemUptime,lastRaw:stats?.lastRaw,lastConverted:stats?.lastConverted){
            let message:String
            switch failure {
            case .noRaw:message="The audio engine started, but iOS delivered no microphone buffers within 8 seconds. Check the input device, then tap Start to retry."
            case .noConversion:message="Microphone buffers arrived, but audio conversion produced no samples. Tap Start to retry."
            case .stalled:message="Microphone audio stopped arriving for 3 seconds. Check the input device, then tap Start to retry."
            }
            diagnose("watchdog");pauseForInputLimit(message + " Current unsubmitted speech was discarded; earlier speech is still processing.");return
        }
        publish()
    }
    private func interruption(_ notification:Notification){
        guard (active || engine != nil),let raw=notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,AVAudioSession.InterruptionType(rawValue:raw) == .began else{return}
        stop("Interrupted by another app or call. Tap Start listening to resume.")
    }
    private func availableInputPorts()->[AudioInputPort]{
        (audio.availableInputs ?? []).map{AudioInputPort(id:$0.uid,label:$0.portName,builtIn:$0.portType == .builtInMic)}
    }
    func inputChoices()->[AudioInputOption]{AudioInputSelection.options(availableInputPorts())}
    func inputSelectionSummary()->String{
        inputChoices().first{$0.id==selectedInput}?.label ?? "Selected microphone (not currently available)"
    }
    func selectInput(_ id:String){
        guard inputChoices().contains(where:{$0.id==id}) else{phase="That microphone is no longer available. Reopen Microphone to choose another input.";publish();return}
        stop("Microphone selection changed. Tap Start to use it.");selectedInput=id;publish()
    }
    private func currentInputMatchesSelection()->Bool{
        AudioInputSelection.isRouted(selectedInput,ports:availableInputPorts(),currentIds:audio.currentRoute.inputs.map{$0.uid})
    }
    private func applySelectedInput() throws {
        let uid=try AudioInputSelection.resolve(selectedInput,ports:availableInputPorts())
        let port=uid.flatMap{id in audio.availableInputs?.first{$0.uid==id}}
        if uid != nil && port == nil{throw AudioInputSelectionError.unavailable}
        try audio.setPreferredInput(port);diagnose("input-preference")
    }
    private func routeSummary()->String{
        let output=audio.currentRoute.outputs.map{$0.portName}.joined(separator:", ")
        let input=audio.currentRoute.inputs.map{$0.portName}.joined(separator:", ")
        return (output.isEmpty ? "System output":output)+" · "+(active ? "Mic: "+(input.isEmpty ? "not yet routed":input):"Mic off")+" · Selected: "+inputSelectionSummary()
    }
    private func diagnose(_ event:String){
        if let diagnostic,diagnosticsEnabled() {
            switch event {
            case "socket-open":diagnostic(.socketOpen,nil)
            case "socket-accepted":diagnostic(.socketAccepted,nil)
            case "socket-close-before-accept","socket-close-after-accept":diagnostic(.socketClosed,nil)
            case "first-converted":diagnostic(.captureReady,nil);diagnostic(.voiceReady,nil)
            case "recover-graph","recover-transport":diagnostic(.captureRecovery,nil)
            case "queue-drained":diagnostic(.playbackDrained,nil)
            case "playback-finished":diagnostic(.playbackFinished,nil)
            case "speech-interrupt":diagnostic(.voiceInterrupted,nil)
            case "reply-cancel":diagnostic(.playbackCancelled,nil)
            case "session-active":
                let rate=audio.sampleRate;diagnostic(.sampleRate,rate.isFinite && rate>=0 && rate<=384000 ? Int(rate):nil)
                let ports=audio.currentRoute.outputs.map(\.portType)
                if ports.contains(.bluetoothHFP)||ports.contains(.bluetoothA2DP)||ports.contains(.bluetoothLE){diagnostic(.routeBluetooth,nil)}
                else if ports.contains(.builtInSpeaker)||ports.contains(.builtInReceiver){diagnostic(.routeSpeaker,nil)}
                else if ports.contains(.headphones)||ports.contains(.usbAudio){diagnostic(.routeWired,nil)}else{diagnostic(.routeOther,nil)}
            default:if event.hasPrefix("delivery-gap-"),event.hasSuffix("ms"),let value=Int(event.dropFirst("delivery-gap-".count).dropLast(2)){diagnostic(.deliveryGap,value)}else if event.hasPrefix("receive-error-"){diagnostic(.socketFailed,nil)}else if event.hasPrefix("route-"){diagnostic(.routeChanged,nil)}else if event.hasPrefix("start-")||event=="playback-start"{diagnostic(.playbackStart,nil)}
            }
        }
        let stats=capture?.snapshot() ?? lastCaptureStats
        diagnostics.record(event,generation:generation,at:ProcessInfo.processInfo.systemUptime,engineRunning:engine?.isRunning == true,inputPorts:audio.currentRoute.inputs.map{$0.portType.rawValue},outputPorts:audio.currentRoute.outputs.map{$0.portType.rawValue},inputRate:engine?.inputNode.outputFormat(forBus:0).sampleRate ?? 0,outputRate:engine?.outputNode.inputFormat(forBus:0).sampleRate ?? 0,inputChannels:Int(engine?.inputNode.outputFormat(forBus:0).channelCount ?? 0),outputChannels:Int(engine?.outputNode.inputFormat(forBus:0).channelCount ?? 0),raw:stats?.rawBuffers ?? 0,converted:stats?.convertedBuffers ?? 0)
    }
    private func playbackDiagnostics()->[String]{
        if engine == nil,!lastPlaybackDiagnostics.isEmpty{return ["Last active graph (stopped): "+lastPlaybackDiagnostics[0]]+lastPlaybackDiagnostics.dropFirst()}
        func rate(_ value:Double)->Int{value.isFinite && value>=0 && value<=384000 ? Int(value):0}
        func ms(_ value:Double)->Int{value.isFinite && value>=0 ? Int(min(value*1000,999999)):0}
        let input=engine?.inputNode,output=engine?.outputNode
        let category=audio.category == .playAndRecord ? "playAndRecord":audio.category == .playback ? "playback":"other"
        let mode=audio.mode == .voiceChat ? "voiceChat":audio.mode == .default ? "default":"other"
        return [
            "Session: \(category)/\(mode) negotiated=\(rate(audio.sampleRate))Hz preferred=\(rate(audio.preferredSampleRate))Hz IO=\(ms(audio.ioBufferDuration))ms",
            "Hardware: in=\(rate(input?.inputFormat(forBus:0).sampleRate ?? 0))Hz out=\(rate(output?.outputFormat(forBus:0).sampleRate ?? 0))Hz latency in=\(ms(audio.inputLatency))ms out=\(ms(audio.outputLatency))ms",
            "PCM: 48000Hz mono PCM16 -> Float32; client in=\(rate(input?.outputFormat(forBus:0).sampleRate ?? 0))Hz out=\(rate(output?.inputFormat(forBus:0).sampleRate ?? 0))Hz VP=\(input?.isVoiceProcessingEnabled == true ? "on":"off") bypass=\(input?.isVoiceProcessingBypassed == true ? "on":"off")",
            "Playback: queued=\(queued) samples (~\(queued/48)ms, callback based) playing=\(playback.isPlaying) drains=\(queueDrains) speechInterrupts=\(speechInterruptions) maxArrivalGap=\(ms(maximumAudioGap))ms",
            "Buffer: startup=400ms recovery=600ms maxWait=1000ms; lastStart=\(playback.lastStartReason?.rawValue ?? "none")/\(playback.lastStartQueuedSamples/48)ms. Dispatch max callback=\(ms(maximumCallbackDispatch))ms read=\(ms(maximumReadDispatch))ms. Drains are not hardware underruns."
        ]
    }
    private func routeFingerprint()->String {
        let input=engine?.inputNode.inputFormat(forBus:0),output=engine?.outputNode.outputFormat(forBus:0)
        return (audio.currentRoute.inputs+audio.currentRoute.outputs).map{$0.uid}.joined(separator:"|")+"/\(input?.sampleRate ?? 0)/\(input?.channelCount ?? 0)/\(output?.sampleRate ?? 0)/\(output?.channelCount ?? 0)"
    }
    private func engineChanged(_ notification:Notification){
        guard let changed=notification.object as? AVAudioEngine,changed===engine else{return}
        let ticket=generation
        // Apple requires releasing/rebuilding the graph outside its notification callback.
        DispatchQueue.main.async{[weak self,weak changed] in
            guard let self,let changed,self.generation==ticket,changed===self.engine else{return}
            self.diagnose("engine-config");self.reconcileRoute()
        }
    }
    private func reconcileRoute(){
        guard active,accepted else{return}
        switch captureLifecycle.routeChange(generation:generation,route:routeFingerprint(),engineRunning:engine?.isRunning == true){
        case .ignore:return
        case .fail:diagnose("recovery-limit");fail("The audio route could not stabilize. Open Audio diagnostics to inspect the attempt. Choose a microphone, then tap Start to retry.",stage:"input")
        case .recover:
            if selectedInput != "system",!currentInputMatchesSelection(){diagnose("input-route-mismatch");engineFailure(AudioInputSelectionError.unavailable);return}
            // Engine configuration changes can stop rendering before recovery's
            // delayed restart. Fence the old output now, not after that delay.
            clearCues();interruptReply("Audio route changed")
            diagnose("recover-graph");let ticket=generation;phase="Audio device changed · reconnecting once";publish()
            DispatchQueue.main.asyncAfter(deadline:.now()+0.25){[weak self] in
                guard let self,self.generation==ticket,self.active else{return}
                let input=self.request,keepBackground=self.background
                // start already reports current failures. An old completion must never
                // stop a newer manually started conversation.
                self.start(input,background:keepBackground,resumingRoute:true,forceServer:self.forceServer){_ in}
            }
        }
    }
    private func routeChanged(_ notification:Notification){
        guard active,accepted,let raw=notification.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,let reason=AVAudioSession.RouteChangeReason(rawValue:raw) else{publish();return}
        clearCues();diagnose("route-\(raw)")
        if reason == .oldDeviceUnavailable {stop("Headphones disconnected. Review the output route before restarting.");return}
        reconcileRoute()
        if engine?.isRunning==true && active && accepted{preloadCues()}
        publish()
    }
}
