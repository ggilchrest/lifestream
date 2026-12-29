// SPDX-License-Identifier: Apache-2.0
import Foundation

/// Render metadata follows the output generation. This type cannot make
/// playback decisions, read personal content or settle a delivery.
public struct PlaybackTimeline {
    private struct Pin:Equatable {
        let owner, adapter, mapping, cueSet:String
        let voiceRevision, adapterRevision:Int
    }
    private struct Interval {
        let first, end:Int64
        let segment, frame:String
        let offset:Int
        let level:Float
        let timing:[String:Any]?
    }
    private struct Track:Decodable {
        struct Cue:Decodable {let cue:String;let startSample,endSample:Int}
        let interactionTraceId,endpointId,outputOwner,segmentId,frameId:String
        let mode,timeOrigin,adapterId,mappingRevision,cueSet:String
        let voiceRevision,adapterRevision,sampleRateHz,sampleOffset,sampleCount:Int
        let toleranceMs,driftMs,offsetMs:Double
        let cues:[Cue]
    }
    private var generation = -1
    private var epoch = 0
    private var origin:Int64 = 0, scheduled:Int64 = 0, observed:Int64 = -1
    private var intervals=[Interval]()
    private var trace:String?,endpoint:String?,pin:Pin?
    public init(){}
    public var maximumPlayerSample:Int64 { origin+scheduled }

    public mutating func retire(generation:Int){
        guard generation>=self.generation else{return}
        self.generation=generation
        trace=nil;endpoint=nil;pin=nil
        epoch=0;origin=0;scheduled=0;observed = -1
        intervals.removeAll()
    }
    public mutating func begin(generation:Int,trace:String,endpoint:String){
        guard generation>self.generation,!trace.isEmpty,!endpoint.isEmpty else{return}
        retire(generation:generation)
        self.trace=trace;self.endpoint=endpoint
    }

    /// Rebase the next buffer at the player timestamp captured when an
    /// exhausted queue was paused. Silence is never counted as segment PCM.
    public mutating func drained(generation:Int,playerSample:Int64?){
        guard generation==self.generation,trace != nil else{return}
        if let position=playerSample,position>=observed,position>=0,position<Int64.max-48_000*900 {
            origin=position-scheduled
        }
        intervals.removeAll(keepingCapacity:true)
        observed=origin+scheduled-1
        epoch+=1
    }

    private mutating func projection(_ timing:[String:Any]?,frame:String,segment:String,offset:Int,count:Int)->[String:Any]?{
        guard let timing,timing["mode"] as? String=="timed",
              let list=timing["cues"] as? [Any],list.count<=64,
              JSONSerialization.isValidJSONObject(timing),
              let bytes=try? JSONSerialization.data(withJSONObject:timing),bytes.count<=16384,
              let value=try? JSONDecoder().decode(Track.self,from:bytes),
              value.interactionTraceId==trace,value.endpointId==endpoint,
              value.frameId==frame,value.segmentId==segment,value.timeOrigin=="segment-start",
              value.sampleRateHz==48000,value.sampleOffset==offset,value.sampleCount==count,
              value.toleranceMs>=0,value.toleranceMs<=1000,
              abs(value.driftMs)<=value.toleranceMs,abs(value.offsetMs)<=value.toleranceMs,
              value.voiceRevision>0,value.adapterRevision>0,
              [value.outputOwner,value.adapterId,value.mappingRevision,value.cueSet].allSatisfy({!$0.isEmpty && $0.utf8.count<=128})
        else{return nil}
        let identity=Pin(owner:value.outputOwner,adapter:value.adapterId,mapping:value.mappingRevision,
                         cueSet:value.cueSet,voiceRevision:value.voiceRevision,adapterRevision:value.adapterRevision)
        if let pin,pin != identity{return nil}
        var last=0,cues=[[String:Any]]()
        for cue in value.cues {
            guard cue.cue.range(of:"^[A-Za-z0-9_-]{1,32}$",options:.regularExpression) != nil,
                  cue.startSample>=last,cue.startSample<offset+count,
                  cue.endSample>max(offset,cue.startSample),cue.endSample<=48000*900 else{return nil}
            last=cue.endSample
            cues.append(["cue":cue.cue,"startSample":cue.startSample,"endSample":cue.endSample])
        }
        pin=identity
        return ["interactionTraceId":value.interactionTraceId,"endpointId":value.endpointId,"outputOwner":identity.owner,
                "segmentId":segment,"frameId":frame,"voiceRevision":identity.voiceRevision,
                "adapterId":identity.adapter,"adapterRevision":identity.adapterRevision,"mappingRevision":identity.mapping,
                "mode":"timed","cueSet":identity.cueSet,"timeOrigin":"segment-start","sampleRateHz":48000,
                "sampleOffset":offset,"sampleCount":count,"offsetMs":value.offsetMs,"driftMs":value.driftMs,
                "toleranceMs":value.toleranceMs,"cues":cues]
    }

    /// ReplyStream has already accepted these samples. The projection retains
    /// only the frame bounds, level, and checked cue metadata, never raw audio.
    public mutating func append(generation:Int,segment:String,frame:String,offset:Int,count:Int,
                                amplitude:Float,timing:[String:Any]?){
        guard generation==self.generation,trace != nil,count>0,count<=4800,
              offset>=0,offset<=48_000*900-count,scheduled<=48_000*900-Int64(count) else{return}
        let first=scheduled
        scheduled+=Int64(count)
        if intervals.count>=512 {intervals.removeFirst()}
        let safe=projection(timing,frame:frame,segment:segment,offset:offset,count:count)
        intervals.append(Interval(first:first,end:scheduled,segment:segment,frame:frame,offset:offset,
                                  level:amplitude.isFinite ? min(1,max(0,amplitude)):0,timing:safe))
    }

    public mutating func sample(generation:Int,playerSample:Int64?)->[String:Any]?{
        guard generation==self.generation,let trace,let position=playerSample,position>=0,
              position>=observed,position>=origin,position<origin+scheduled else{return nil}
        let offset=position-origin
        observed=position
        if let index=intervals.firstIndex(where:{$0.end>offset}) {
            if index>0{intervals.removeFirst(index)}
        }else{return nil}
        guard let interval=intervals.first,offset>=interval.first else{return nil}
        var sample:[String:Any]=["clock":"AVAudioPlayerNode.playerTime","playing":true,"trace":trace,
            "sampleRateHz":48000,"amplitude":interval.level,"sampleOffset":interval.offset+Int(offset-interval.first),
            "outputSampleOffset":Int(offset),"segmentId":interval.segment,"frameId":interval.frame,
            "frameOffset":interval.offset,"frameCount":Int(interval.end-interval.first),"playbackEpoch":epoch]
        if let timing=interval.timing,let pin{
            sample["timing"]=timing;sample["outputOwner"]=pin.owner;sample["voiceRevision"]=pin.voiceRevision
            sample["adapterId"]=pin.adapter;sample["adapterRevision"]=pin.adapterRevision
            sample["cueSet"]=pin.cueSet;sample["mappingRevision"]=pin.mapping
        }
        return sample
    }
}
