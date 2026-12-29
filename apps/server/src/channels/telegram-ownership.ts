import type {TelegramMessage} from './telegram-api.ts';

/** Stop waiting when authority is gone even if a transport ignores abort.
 * A late result is consumed but cannot change the delivery journal. */
export function whileCurrent<T>(signal:AbortSignal,work:()=>Promise<T>):Promise<T> {
  return new Promise<T>((resolve,reject)=>{
    const cancelled=()=>reject(Error('Channel operation retired'));
    if (signal.aborted) { cancelled();return; }
    signal.addEventListener('abort',cancelled,{once:true});
    const done=()=>signal.removeEventListener('abort',cancelled);
    try {
      work().then(value=>{done();if(signal.aborted)cancelled();else resolve(value);},
        error=>{done();reject(error);});
    } catch(error) {done();reject(error);}
  });
}

/** Validate the whole typed transport result before accepting a prefix. The
 * raw Bot API parser separately requires a private, human-authored message. */
export function checkedBatch(batch:{nextOffset:number;messages:TelegramMessage[]},offset:number) {
  const {nextOffset,messages}=batch;
  if (!Number.isSafeInteger(nextOffset) || nextOffset<offset || !Array.isArray(messages) || messages.length>100)
    throw Error('Invalid channel cursor');
  const now=Date.now();
  let prior=offset-1;
  for(const message of messages) {
    const {updateId,messageId,chatId,userId,sentAt,text}=message;
    if (!Number.isSafeInteger(updateId)||updateId<=prior||updateId>=nextOffset||
        !Number.isSafeInteger(messageId)||messageId<=0||typeof chatId!=='string'||chatId!==userId||
        !/^[1-9][0-9]{0,15}$/.test(chatId)||!Number.isSafeInteger(Number(chatId))||
        !Number.isSafeInteger(sentAt)||sentAt<now-300_000||sentAt>now+5000||
        typeof text!=='string'||!text.trim()||text.length>4096) throw Error('Invalid channel update');
    prior=updateId;
  }
  return {nextOffset,messages:messages.map(message=>Object.freeze({...message}))};
}
