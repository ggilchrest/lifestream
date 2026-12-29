import { createHash, createPrivateKey, sign } from 'node:crypto';
import { constants, closeSync, fstatSync, openSync, readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { connect } from 'node:http2';
import { isReminderOccurrence, type ReminderPush, type PushMessage } from '../runtime/reminder-device.ts';

export type ApnsConfig={environment:'sandbox'|'production';topic:string;teamId:string;keyId:string;signingKeyPath:string};
export function apnsNotification(message:PushMessage){
  // Transport accepts only the canonical occurrence and event kind. Do not
  // serialize an application object, including any inherited serialization.
  const {version,kind,key}=message;
  if(version!==1 || (kind!=='reminder'&&kind!=='resolved') ||
    Object.keys(message).sort().join()!=='key,kind,version' || !isReminderOccurrence(key))throw Error('invalid_reminder_push');
  const clear=kind==='resolved';
  return {
    headers:{
      'apns-push-type':clear?'background':'alert',
      'apns-priority':clear?'5':'10',
      'apns-collapse-id':createHash('sha256').update(key).digest('hex'),
      'apns-expiration':String(Math.floor(Date.now()/1000)+86400),
    },
    body:JSON.stringify({aps:clear?{'content-available':1}:{alert:{title:'Reminder',body:'You have a reminder.'},category:'LIFESTREAM_REMINDER_V1','mutable-content':1},lifestream:{version,kind,key}}),
  };
}
export function createApns(config:ApnsConfig,dial:typeof connect=connect):ReminderPush {
  if(!['sandbox','production'].includes(config.environment)||!/^([A-Za-z0-9-]+\.)+[A-Za-z0-9-]+$/.test(config.topic)||
    ![config.teamId,config.keyId].every(id=>/^[A-Z0-9]{10}$/.test(id))||!isAbsolute(config.signingKeyPath))throw Error('Invalid reminder APNs profile');
  const fd=openSync(config.signingKeyPath,constants.O_RDONLY|constants.O_NOFOLLOW);
  let key;
  try{
    const f=fstatSync(fd);
    if(!f.isFile()||f.nlink!==1||f.size>8192||(f.mode&0o077)!==0||(process.getuid&&f.uid!==process.getuid()))throw Error('Private APNs signing key required');
    key=createPrivateKey(readFileSync(fd));if(key.asymmetricKeyDetails?.namedCurve!=='prime256v1')throw Error('APNs requires a P-256 key');
  }finally{closeSync(fd);}
  const signingKey=key,authority=config.environment==='sandbox'?'https://api.sandbox.push.apple.com':'https://api.push.apple.com';
  let token='',issued=0;
  function authorization(){
    const now=Math.floor(Date.now()/1000);
    if(!token||now-issued>=3000||now<issued){
      const enc=(x:object)=>Buffer.from(JSON.stringify(x)).toString('base64url');
      const prefix=enc({alg:'ES256',kid:config.keyId})+'.'+enc({iss:config.teamId,iat:now});
      token=prefix+'.'+sign('sha256',Buffer.from(prefix),{key:signingKey,dsaEncoding:'ieee-p1363'}).toString('base64url');issued=now;
    }
    return 'bearer '+token;
  }
  return {environment:config.environment,topic:config.topic,async send(device,message,signal){
    if(signal.aborted)return 'retry';
    const jwt=authorization(),packet=apnsNotification(message);
    return new Promise(resolve=>{
      const client=dial(authority);
      const finish=(result:'accepted'|'unregistered'|'retry')=>{clearTimeout(timer);signal.removeEventListener('abort',abort);client.destroy();resolve(result);};
      const abort=()=>finish('retry'),timer=setTimeout(abort,8000);
      signal.addEventListener('abort',abort,{once:true});client.on('error',abort);
      const req=client.request({':method':'POST',':path':'/3/device/'+device,authorization:jwt,'apns-topic':config.topic,...packet.headers});
      let status=0;
      req.on('response',h=>{status=Number(h[':status']);});req.on('error',abort);
      req.on('end',()=>finish(status===200?'accepted':status===410?'unregistered':'retry'));req.resume();req.end(packet.body);
    });
  }};
}
