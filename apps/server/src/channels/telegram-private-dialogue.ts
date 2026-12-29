import type {TelegramBinding} from '@lifestream/storage-sqlite';
import type {TelegramMessage} from './telegram-api.ts';
import type {TelegramReply} from './telegram-runtime.ts';

type Scope={
  current:()=>boolean;
  selectPrivate:()=>void;
  audience:(mode:'private'|'shared'|'inspect',seconds:number)=>{privateAllowed:boolean;revision:number;expiresAt:string|null};
  memory:()=> 'noRelationship'|'noPermission'|'collectionOff'|'eligible';
};

const reason={
  noRelationship:'Personal memory is unavailable until you have your own relationship with this Assistant.',
  noPermission:'Personal memory is unavailable until your account has permission and you consent to personal context.',
  collectionOff:'Automatic memory collection is off. Review memory settings to enable it.',
  eligible:'Automatic memory can use eligible messages attributed to your own account.',
};

/** A connection test and privacy controls never enter dialogue or inference.
 * Personal status is disclosed only for the current manual audience revision. */
export function telegramControl(binding:TelegramBinding,message:TelegramMessage,scope:()=>Scope):TelegramReply|undefined {
  const command=message.text.trim();
  if(!['/test','/privacy','/private','/shared'].includes(command))return;
  if(!binding.conversationsEnabled || binding.chatId!==message.chatId || binding.userId!==message.userId)
    throw Error('Chat unavailable');
  const session=scope();
  if(!session.current())throw Error('Chat changed');
  if(command==='/test')return {text:'Your private chat connection works.',current:session.current};
  const remaining=Math.min(300,Math.floor((message.sentAt+300000-Date.now())/1000));
  if(command==='/private'){
    if(remaining<=0)return {
      text:'That privacy declaration has expired. Send /private again only when you alone can see this chat.',
      current:session.current,
    };
    session.selectPrivate();
  }
  const mode=command==='/privacy'?'inspect':command==='/private'?'private':'shared';
  const state=session.audience(mode,Math.max(1,remaining));
  const memory=state.privateAllowed?session.memory():undefined;
  const text=state.privateAllowed&&memory
    ? 'You declared that only you can see this chat until '+state.expiresAt+'. This is a manual declaration. '+
      reason[memory]+' Send /shared to withhold personal context now.'
    : 'Personal context is withheld because the audience is shared or unknown. Send /private only when you alone can see this chat. The declaration lasts five minutes. Use /privacy to check it.';
  return {text,current:()=>{
    if(!session.current())return false;
    const current=session.audience('inspect',1);
    return current.revision===state.revision && current.privateAllowed===state.privateAllowed &&
      (!memory || session.memory()===memory);
  }};
}
