import type {PersonLocation} from '@lifestream/providers-pwce';

export type RoomRules={
 pollMs:number;dwellMs:number;hysteresisMs:number;cooldownMs:number;maxAgeMs:number;minimumConfidence:number|null;
};
type Stage='awaitingSource'|'atSource'|'dwelling'|'ready';
const between=(n:number,min:number,max:number)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const probability=(n:number)=>Number.isFinite(n)&&n>=0&&n<=1;
export function validRules(input:unknown):input is RoomRules{
 if(!input||typeof input!=='object'||Array.isArray(input))return false;
 const r=input as RoomRules;
 return between(r.pollMs,100,5000)&&between(r.dwellMs,r.pollMs*2,60000)&&
  between(r.hysteresisMs,r.pollMs,60000)&&between(r.cooldownMs,r.pollMs,300000)&&
  between(r.maxAgeMs,Math.max(1000,r.pollMs*2),60000)&&
  (r.minimumConfidence===null||probability(r.minimumConfidence));
}

// A single approved source → destination pair. Only sampled time counts.
// The first destination reading cannot manufacture a departure. A gap,
// clock change or hidden intermediate revision requires a new source signal.
export class RoomDwell {
 readonly #rules:RoomRules;
 readonly #source:string;
 readonly #target:string;
 #stage:Stage='awaitingSource';
 #prior:PersonLocation|null=null;
 #highest=0;
 #last=0;
 #since=0;
 #holdUntil=0;
 constructor(rules:RoomRules,source:string,target:string){
  if(!validRules(rules)||!source||!target||source===target)throw Error('Choose distinct rooms and a valid following policy.');
  this.#rules={...rules};this.#source=source;this.#target=target;
 }
 #valid(item:PersonLocation|null,at:number):item is PersonLocation{
  return !!item&&(item.spaceRef===this.#source||item.spaceRef===this.#target)&&
   between(item.revision,1,Number.MAX_SAFE_INTEGER)&&/^[0-9a-f]{64}$/.test(item.basisDigest)&&
   Number.isSafeInteger(at)&&Number.isSafeInteger(item.observedAt)&&Number.isSafeInteger(item.until)&&
   item.observedAt<=at&&at<item.until&&at<item.observedAt+this.#rules.maxAgeMs&&
   (item.confidence===null||(this.#rules.minimumConfidence!==null&&
     probability(item.confidence)&&item.confidence>=this.#rules.minimumConfidence));
 }
 #lost(at:number):Stage{
  if(this.#prior)this.#holdUntil=Math.max(this.#holdUntil,at+this.#rules.cooldownMs);
  this.#prior=null;this.#stage='awaitingSource';return this.#stage;
 }
 #gap(at:number){return at<this.#last||at-this.#last>this.#rules.pollMs*3;}
 observe(item:PersonLocation|null,at:number):Stage{
  const prior=this.#prior,gap=prior&&(this.#gap(at)||!this.#valid(prior,at));
  this.#last=at;
  if(!this.#valid(item,at))return this.#lost(at);
  const highest=this.#highest;
  this.#highest=Math.max(this.#highest,item.revision);
  if(gap||!prior&&item.revision<=highest||prior&&(
    item.revision<prior.revision||item.revision>prior.revision+1||item.observedAt<prior.observedAt||
    (item.revision===prior.revision&&(item.basisDigest!==prior.basisDigest||item.spaceRef!==prior.spaceRef||
      item.observedAt!==prior.observedAt||item.until>prior.until))))return this.#lost(at);
  if(item.spaceRef===this.#source){
   if(this.#stage!=='atSource'){
    if(prior)this.#holdUntil=at+this.#rules.cooldownMs;
    this.#since=at;
   }
   this.#stage='atSource';
  }else if(this.#stage==='atSource'&&prior&&item.observedAt>prior.observedAt&&
      at-this.#since>=this.#rules.hysteresisMs&&at>=this.#holdUntil){
   this.#stage='dwelling';this.#since=at;
  }else if(this.#stage==='dwelling'||this.#stage==='ready'){
   if(at-this.#since>=this.#rules.dwellMs)this.#stage='ready';
  }else return this.#lost(at);
  this.#prior={...item};
  return this.#stage;
 }
 confirms(item:PersonLocation|null,at:number){
  const prior=this.#prior;
  return this.#stage==='ready'&&!this.#gap(at)&&this.#valid(prior,at)&&this.#valid(item,at)&&
    item.spaceRef===this.#target&&prior.revision===item.revision&&item.confidence===prior.confidence&&
    item.observedAt===prior.observedAt&&item.basisDigest===prior.basisDigest&&item.until<=prior.until;
 }
}
