import type {Database,Transaction} from '@lifestream/storage-sqlite';
import {ListAuthorityChanged,validListTimeZone,type Command} from './personal-lists.ts';
import {personalListReply} from './list-surface.ts';

export type ListTurn=Readonly<{sessionId:string;endpointId:string;audioInputId:string;interactionId:string}>;
export type VerifiedListSpeaker=(turn:ListTurn)=>(ListTurn & {
  principalId:string;
  timeZone:string;
  current:()=>boolean;
})|undefined;

export type PreparedSpokenList={
  current:()=>boolean;
  perform:(admit:()=>void|((tx:Transaction)=>void))=>ReturnType<typeof personalListReply>|undefined;
};

/** The verifier is a trusted host port. An endpoint login, microphone ID,
 * camera result or self-reported speaker in the transcript is never sufficient.
 * Revocation is terminal for this proof, even if the previous user returns. */
export function prepareVerifiedList(input:{
  verify:VerifiedListSpeaker|undefined;turn:ListTurn;principalId:string;
  command:Command;authority:()=>boolean;db:Database;now:()=>number;
}):PreparedSpokenList|undefined {
  const {verify,principalId,db,command}=input;
  if (!verify || !principalId) return;
  const turn=Object.freeze({...input.turn});
  if (!Object.values(turn).every(x=>typeof x==='string' && x.length>0 && x.length<=128)) return;
  try {
    if (!input.authority()) return;
    const proof=verify(turn);
    if(!proof || !validListTimeZone(proof.timeZone)) return;
    const zone=proof.timeZone;
    let revoked=false;
    const matches=()=>proof.sessionId===turn.sessionId && proof.endpointId===turn.endpointId &&
      proof.audioInputId===turn.audioInputId && proof.interactionId===turn.interactionId &&
      proof.principalId===principalId && proof.timeZone===zone;
    const current=()=>{
      if (revoked) return false;
      try {
        if (matches() && proof.current()===true && input.authority()===true && matches()) return true;
      } catch { /* A missing verifier or authority is a review request. */ }
      revoked=true;
      return false;
    };
    if(!current()) return;
    return {
      current,
      perform(admit){
        if(!current())return;
        const attach=admit();
        if (!current()) return;
        try {
          const result=personalListReply(db,principalId,command,turn.interactionId,zone,input.now(),undefined,current,attach||undefined);
          // Once committed, losing disclosure must never suggest a second save.
          if (!current()) throw Error('Review the saved list in a private session.');
          return result;
        } catch(error) {
          if (!(error instanceof ListAuthorityChanged)) throw error;
        }
      }
    };
  } catch { return; }
}
