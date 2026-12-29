// This clock runs only on the synthetic qualification page. It observes the
// decoded output graph. It never reads a device or emits audio samples.
export const playbackProbe=`
class SyntheticLevel extends AudioWorkletProcessor {
 constructor(){
  super();
  this.width=Math.round(sampleRate/200);
  this.peaks=[];
  this.cycles=[];this.rises=0;this.low=false;
  this.position=0;
  this.peak=0;
  this.sequence=0;
 }
 emit(){
  if(!this.peaks.length)return;
  const gapFrames=this.at-(this.next??this.at);
  this.port.postMessage({at:this.at,peaks:this.peaks,cycles:this.cycles,rate:sampleRate,width:this.width,sequence:this.sequence++,gapFrames});
  this.next=this.at+this.width*this.peaks.length;
  this.peaks=[];this.cycles=[];
 }
 process(inputs,outputs){
  // A suspended render graph can skip quanta, even during startup.
  // Finish all complete windows and leave the partial interval uncovered.
  if(this.end!==undefined&&currentFrame!==this.end){
   this.emit();
   this.position=0;this.peak=0;this.rises=0;this.low=false;
  }
  this.end=currentFrame+outputs[0][0].length;
  const channels=inputs[0]||[];
  for(let i=0;i<outputs[0][0].length;i++){
   if(!this.position&&!this.peaks.length)this.at=currentFrame+i;
   for(const channel of channels)this.peak=Math.max(this.peak,Math.abs(channel[i]));
   const value=channels[0]?.[i]??0;
   if(value<-.02)this.low=true;
   if(this.low&&value>.02){this.rises++;this.low=false;}
   if(++this.position===this.width){
    this.peaks.push(Math.round(this.peak*10000));
    this.cycles.push(this.rises);this.rises=0;
    this.position=0;this.peak=0;
    if(this.peaks.length===20)this.emit();
   }
  }
  return true;
 }
}
registerProcessor('synthetic-level',SyntheticLevel);`;

// Anchor windows to the browser's estimate of output time. A late batch can
// be timestamped retrospectively. Retain forward discontinuities (suspension)
// and reject incomplete or out-of-order sample histories.
export function playbackWindows(blocks){
 if(!Array.isArray(blocks)||blocks.length===0||blocks.length>9000)throw Error('Missing playback clock');
 const result=[];
 let expected,offset,id=0;
 for(const {at,rate,width,peaks,cycles,wall,context,sequence,gapFrames} of blocks){
  if(!Number.isSafeInteger(at)||at<0||sequence!==id++||gapFrames<0||gapFrames!==at-(expected??at)||
    ![44100,48000].includes(rate)||rate!==blocks[0].rate||
    !Array.isArray(peaks)||!peaks.length||peaks.length>20||width!==Math.round(rate/200)||
    !Number.isFinite(context)||context<0||!Number.isFinite(wall)||
    !Array.isArray(cycles)||cycles.length!==peaks.length||!cycles.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=width)||
    !peaks.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=80000))throw Error('Invalid playback clock');
  const anchor=wall-context*1000;
  // Smooth only small timestamp quantization. Never smooth across a
  // suspension or fill a missing quantum with invented sound.
  if(offset===undefined||anchor>offset+30)offset=anchor;
  else if(anchor<offset-30)throw Error('Playback clock moved backwards');
  else offset+=(anchor-offset)/10;
  for(let i=0;i<peaks.length;i++)result.push([offset+(at+i*width)*1000/rate,peaks[i],cycles[i]]);
  expected=at+width*peaks.length;
 }
 return result;
}
