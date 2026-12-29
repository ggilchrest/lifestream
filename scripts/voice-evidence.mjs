import {appendFileSync, mkdirSync, mkdtempSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';

// Diagnostic artifacts are private and incremental: an assertion must not
// erase the last successful PCM/event or turn a failed run into no report.
export class VoiceEvidence {
  constructor(name, root = process.env.LIFESTREAM_VOICE_ARTIFACTS || join(homedir(), '.cache/lifestream/voice-stabilization')) {
    mkdirSync(root, {recursive:true, mode:0o700});
    this.directory=mkdtempSync(join(root, `${name}-`));
    this.cases=[];
    this.started=performance.now();
    this.finish('inProgress');
  }
  startCase(name, configuration) {
    const record={name,configuration,started:performance.now(),startedWall:Date.now(),samples:0,frames:0,firstPcmMs:null,lastPcmMs:null,maxPacketGapMs:0,outcome:'inProgress'};
    this.cases.push(record);this.finish('inProgress');return record;
  }
  event(record, event) {
    const elapsedMs=performance.now()-record.started;
    const {frame,...summary}=event;
    appendFileSync(join(this.directory, `${record.name}.events.ndjson`),JSON.stringify({elapsedMs,...summary,...(frame?{frame:{...frame,dataBase64:undefined}}:{})})+'\n',{mode:0o600});
    if(event.kind==='data') {
      const pcm=Buffer.from(frame.dataBase64,'base64');
      // Keep even a malformed partial for diagnosis, but never certify it.
      appendFileSync(join(this.directory, `${record.name}.pcm`),pcm,{mode:0o600});
      if(pcm.length!==frame.sampleCount*2||frame.sampleOffset!==record.samples)throw new Error('diagnostic PCM accounting mismatch');
      record.firstPcmMs??=elapsedMs;
      if(record.lastPcmMs!==null)record.maxPacketGapMs=Math.max(record.maxPacketGapMs,elapsedMs-record.lastPcmMs);
      record.lastPcmMs=elapsedMs;record.samples+=frame.sampleCount;record.frames++;
      record.sampleRateHz=frame.format?.sampleRateHz??48000;
    }
    if(event.kind==='terminal'){record.outcome=event.outcome;record.terminal=event;record.completedMs=elapsedMs;record.wallElapsedMs=Date.now()-record.startedWall;}
    this.finish('inProgress');
  }
  finish(outcome,error) {
    const report={outcome,error:error?{name:error.name,message:error.message}:null,elapsedMs:performance.now()-this.started,cases:this.cases.map(({started,...record})=>({...record,elapsedMs:record.completedMs??performance.now()-started,audioSeconds:record.samples/(record.sampleRateHz??48000),rtf:record.samples?(record.completedMs??performance.now()-started)/1000/(record.samples/(record.sampleRateHz??48000)):null,firstPcmMs:record.firstPcmMs}))};
    writeFileSync(join(this.directory,'result.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600});
    return report;
  }
}

// Count every started phrase. A terminal response on a different turn cannot
// cover an input lost at the end of the run or during a reconnect.
export function accountForVoiceInputs(metrics,expectedTranscript) {
  const seen=new Set(),ids=new Set(),ends=new Set(metrics.inputs.map(x=>x.endMs));
  let unexpected=0,duplicates=0,unfinished=0,missingOutput=0,gaps=0,mismatch=0;
  for(const turn of metrics.turns) {
    if(!ends.has(turn.referenceSpeechEndMs))unexpected++;
    if(ids.has(turn.id)||seen.has(turn.referenceSpeechEndMs))duplicates++;
    ids.add(turn.id);seen.add(turn.referenceSpeechEndMs);
    const stopped=turn.state==='interrupted'&&metrics.interrupts.some(event=>event.id===turn.id);
    if(turn.state!=='completed'&&!stopped)unfinished++;
    if(!(turn.audioFrames>0)||!Number.isFinite(turn.firstScheduledMs))missingOutput++;
    if((turn.maxGapSeconds??0)>0)gaps++;
    if(expectedTranscript&&(!turn.transcript||!expectedTranscript.test(turn.transcript)))mismatch++;
  }
  const missing=metrics.inputs.filter(x=>!seen.has(x.endMs)).length;
  return {started:metrics.inputs.length,turns:metrics.turns.length,unexpected,missing,duplicates,unfinished,missingOutput,
    gaps,mismatch,lateScheduled:metrics.lateScheduled,
    complete:metrics.inputs.length>0&&ends.size===metrics.inputs.length&&metrics.turns.length===metrics.inputs.length&&
      !unexpected&&!missing&&!duplicates&&!unfinished&&!missingOutput&&!gaps&&!mismatch&&metrics.lateScheduled===0};
}
