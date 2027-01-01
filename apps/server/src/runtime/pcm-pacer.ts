import {setImmediate as pollTransport,setTimeout as delay} from 'node:timers/promises';

// The HTTPS edge and authenticated application stream each need a poll
// turn to forward a queued Stop. Recheck authority after yielding.
export async function pollAudioTransport():Promise<void>{
  await pollTransport();
  await pollTransport();
}

// Bound delivery lookahead independently of packet count. This is transport
// pacing, not proof of browser consumption or an excuse to drop late speech.
export class PcmPacer {
  private cursor=0;
  private readonly leadMs:number;
  constructor(mode:'ordinary'|'interactiveDesktop'='ordinary'){
    // Start immediately, then spread ready packets so that the active
    // desktop also gets time to process media and controller messages.
    this.leadMs=mode==='interactiveDesktop'?250:1500;
  }
  async admit(samples:number,rate:number,signal:AbortSignal):Promise<void>{
    signal.throwIfAborted();
    if(![16000,24000,48000].includes(rate)||!Number.isInteger(samples)||samples<1||samples>rate)throw new Error('Invalid PCM rate or packet exceeds one second');
    const wait=this.cursor-performance.now()-this.leadMs;
    if(wait>0)await delay(wait,undefined,{signal});
    // A ready provider can resume entirely in microtasks, including the
    // initial packet and the first packet after a stall.
    await pollAudioTransport();
    signal.throwIfAborted();
    this.cursor=Math.max(this.cursor,performance.now())+samples/rate*1000;
  }
}
