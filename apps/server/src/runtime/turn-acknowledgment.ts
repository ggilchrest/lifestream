/** One optional presentation allowance per committed turn. The lookup promise
 * settles the eligibility synchronously in its microtask, before the timer
 * callback can offer. No catalog I/O or player acknowledgment is awaited. */
export const LOOKUP_ACKNOWLEDGMENT_THRESHOLD_MS = 400;
export type AcknowledgmentPolicyOptions=Readonly<{mode?:'generic'|'lookup-only';lookupThresholdMs?:number}>;
export type AcknowledgmentPolicy=Required<AcknowledgmentPolicyOptions>;
export function resolveAcknowledgmentPolicy(options?:AcknowledgmentPolicyOptions):AcknowledgmentPolicy{
  if(options!==undefined&&(!options||typeof options!=='object'||Array.isArray(options)||Object.keys(options).some(key=>key!=='mode'&&key!=='lookupThresholdMs')))throw Error('Invalid acknowledgment policy');
  const {mode='generic',lookupThresholdMs=LOOKUP_ACKNOWLEDGMENT_THRESHOLD_MS}=options??{};
  if((mode!=='generic'&&mode!=='lookup-only')||!Number.isInteger(lookupThresholdMs)||lookupThresholdMs<150||lookupThresholdMs>500)throw Error('Invalid acknowledgment mode or lookup threshold (150–500 ms)');
  return {mode,lookupThresholdMs};
}
export type CueRetirement = 'lookupSettled'|'answerReady'|'cancelled';
type Timer = { cancel:()=>void };
type CueClock = { now:()=>number; schedule:(callback:()=>void,delay:number)=>Timer };
const clock:CueClock = {
  now:()=>performance.now(),
  schedule:(callback,delay)=>{const timer=setTimeout(callback,delay);timer.unref?.();return {cancel:()=>clearTimeout(timer)};}
};
export class TurnAcknowledgment {
  private state:'idle'|'pending'|'offered'|'retired'='idle';
  private timer:Timer|undefined;
  private startedAt=0;
  private readonly policy:AcknowledgmentPolicy;
  private readonly ports:{current:()=>boolean;offer:()=>boolean;retire:(reason:CueRetirement)=>void;clock?:CueClock};
  constructor(ports:{current:()=>boolean;offer:()=>boolean;retire:(reason:CueRetirement)=>void;clock?:CueClock},policy?:AcknowledgmentPolicyOptions){this.ports=ports;this.policy=resolveAcknowledgmentPolicy(policy);}
  get phase(){return this.state;}
  start(){if(this.state!=='idle')return;this.state='pending';const time=this.ports.clock??clock;this.startedAt=time.now();
    const check=()=>{if(this.state!=='pending')return;const remaining=this.policy.lookupThresholdMs-(time.now()-this.startedAt);if(remaining>0){this.timer=time.schedule(check,remaining);return;}this.offer();};
    this.timer=time.schedule(check,this.policy.lookupThresholdMs);
  }
  generic(){if(this.policy.mode==='generic'&&this.state==='idle')this.offer();}
  private offer(){if(this.state!=='idle'&&this.state!=='pending')return;const phase=this.state;this.timer?.cancel();this.timer=undefined;
    try{const current=this.ports.current();if(this.state!==phase)return; // Synchronous currentness may retire or otherwise consume the allowance.
      if(!current){this.state='retired';return;}this.state='offered';if(!this.ports.offer())this.state='retired';}catch{this.state='retired';}
  }
  retire(reason:CueRetirement){const offered=this.state==='offered';this.state='retired';this.timer?.cancel();this.timer=undefined;if(offered)try{this.ports.retire(reason);}catch{/* Presentation cannot fail an answer. */}}
}
