import type {IncomingMessage,ServerResponse} from 'node:http';
import type {Duplex} from 'node:stream';
import {randomUUID} from 'node:crypto';
import {admitUnifiedDesktopConsumer} from '@lifestream/contracts/unified-desktop-contracts';
import {validateDesktopSessionRecord,type OperationRequest} from '@lifestream/contracts/desktop-session';
import {DesktopViewerBridge,nativeAsset} from './desktop-viewer.ts';
import {activityPin,activityRecord} from '@lifestream/contracts/desktop-activity';
import {DesktopSessions} from './desktop-session.ts';
import {DesktopError,closed,desktopPin,ensure,faultCode,uuid,version,workspacePin,type DesktopCaller} from './desktop-host.ts';

type Auth=(request:IncomingMessage,attachment:boolean)=>DesktopCaller;
type BodyReader=(request:IncomingMessage,limit:number)=>Promise<unknown>;
const pattern=/^\/api\/runtime\/v1\/desktop-(clients|sessions|viewers)(?:\/([a-f0-9-]{36}))?(?:\/(operations|events|connect|stream|client|tasks)(?:\/(.*))?)?$/;
const rootPattern=/^\/api\/runtime\/v1\/desktop-(?:clients|sessions|viewers)(?:\/|$)/;
export const desktopPath=(path:string)=>rootPattern.test(path);
const packet=(fields:object)=>({producerPin:desktopPin,workspacePin,...fields});
const json=(res:ServerResponse,status:number,body:object)=>{
 res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
 res.end(JSON.stringify(body));
};
function parameters(url:URL,keys:string[]){
 const q=url.searchParams;
 ensure([...q.keys()].length===keys.length&&keys.every(k=>q.getAll(k).length===1),'invalidRequest');
 return Object.fromEntries(q);
}
const clientPolicy="default-src 'none'; script-src 'self' blob: 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; "+
 "img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self' blob:; worker-src 'self' blob:; "+
 "base-uri 'none'; form-action 'none'; frame-ancestors 'self'; object-src 'none'";

export class DesktopHttp{
 private readonly sessions:DesktopSessions;
 private readonly media=new DesktopViewerBridge();
 private readonly auth:Auth;
 private readonly read:BodyReader;
 constructor(sessions:DesktopSessions,auth:Auth,read:BodyReader){
  this.sessions=sessions;this.auth=auth;this.read=read;
 }
 async handle(req:IncomingMessage,res:ServerResponse){
  try{
   const url=new URL(req.url??'','http://localhost'),path=url.pathname,method=req.method;
   const match=pattern.exec(path);
   ensure(match&&(!match[2]||uuid(match[2]))&&['GET','POST','HEAD'].includes(method??''),'invalidRequest');
   const [,domain,id,action,suffix]=match,opening=domain==='viewers'&&action==='client';
   const caller=this.auth(req,opening);
   if(domain==='viewers')ensure(this.sessions.config.trustedProxy(req),'forbidden');
   if(method==='HEAD'){
    ensure(opening&&id&&suffix===''&&[...url.searchParams.keys()].every(k=>k==='socket_worker'&&url.searchParams.get(k)==='false'),'notFound');
    this.sessions.viewer(caller,id);
    res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store','content-security-policy':clientPolicy});
    res.end();return;
   }
   if(method==='GET'){
    ensure(req.headers['transfer-encoding']===undefined&&(!req.headers['content-length']||req.headers['content-length']==='0'),'invalidRequest');
    if(domain==='sessions'&&!id&&!action){
     const {assistantId}=parameters(url,['assistantId']);ensure(uuid(assistantId),'invalidRequest');
     const page=await this.sessions.directory(caller,assistantId);
     return json(res,200,packet(page));
    }
    if(domain==='sessions'&&id&&action==='events'&&suffix===undefined){
     const {clientInstanceId,after}=parameters(url,['clientInstanceId','after']);
     ensure(uuid(clientInstanceId)&&typeof after==='string'&&/^(0|[1-9]\d{0,15})$/.test(after),'invalidRequest');
     return json(res,200,packet(this.sessions.events(caller,id,clientInstanceId,Number(after))));
    }
    if(opening&&id&&suffix!==undefined){
     parameters(url,[]);
     const view=this.sessions.viewer(caller,id);
     const headers={'content-security-policy':clientPolicy,'cache-control':'no-store','x-frame-options':'SAMEORIGIN',
       'referrer-policy':'no-referrer','cross-origin-resource-policy':'same-origin','x-content-type-options':'nosniff',
       'permissions-policy':'camera=(), microphone=(), geolocation=(), clipboard-read=(), clipboard-write=(), display-capture=(), gamepad=()'};
     if(suffix===''){
      ensure(view.phase==='connected','forbidden');
      res.writeHead(200,{...headers,'content-type':'text/html; charset=utf-8'});res.end(nativeAsset(view));return;
     }
     ensure(['selkies-core.js','manifest.json','unfocused.svg','favicon.ico'].includes(suffix)||
        /^codecs\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.(?:js|wasm)$/.test(suffix),'notFound');
     const data=await view.group.host.asset(suffix);
     ensure(data.byteLength<12*1024*1024&&view.valid(true),'sourceUnavailable');
     const mime=suffix.endsWith('.js')?'text/javascript':suffix.endsWith('.json')?'application/manifest+json':
       suffix.endsWith('.svg')?'image/svg+xml':suffix.endsWith('.ico')?'image/x-icon':'application/wasm';
     res.writeHead(200,{...headers,'content-type':mime});res.end(data);return;
    }
    throw new DesktopError('notFound');
   }
   parameters(url,[]);
   ensure(/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type']??'')&&
     Number(req.headers['content-length']??0)<=17408,'invalidRequest');
   const body=await this.read(req,17408);
   ensure(caller.current());
   if(domain==='clients'&&!id&&!action){
    ensure(closed(body,[]),'invalidRequest');
    return json(res,200,this.sessions.register(caller));
   }
   if(domain==='sessions'&&id&&action==='tasks'&&suffix===undefined){
    ensure(this.sessions.config.trustedProxy(req),'forbidden');
    ensure(closed(body,['producerPin','request']),'invalidRequest');
    ensure(admitUnifiedDesktopConsumer('desktop-activity',body.producerPin).valid,'unsupportedVersion');
    ensure(activityRecord('ActivityRequest',body.request),'invalidRequest');
    const result=await this.sessions.task(caller,id,body.request);
    ensure(caller.current(result.assistantId));return json(res,200,{producerPin:activityPin,result});
   }
   if(domain==='sessions'&&id&&action==='operations'&&suffix===undefined){
    ensure(closed(body,['producerPin','request']),'invalidRequest');
    ensure(admitUnifiedDesktopConsumer('desktop-session',body.producerPin).valid,'unsupportedVersion');
    ensure(validateDesktopSessionRecord('OperationRequest',body.request).valid,'invalidRequest');
    const result=await this.sessions.operation(caller,id,body.request as OperationRequest);
    ensure(caller.current());return json(res,200,packet({result}));
   }
   if(domain==='viewers'&&id&&action==='connect'&&suffix===undefined){
    ensure(closed(body,['clientInstanceId'])&&uuid(body.clientInstanceId),'invalidRequest');
    const connected=await this.sessions.connect(caller,id,body.clientInstanceId);
    ensure(caller.current());return json(res,200,packet(connected));
   }
   throw new DesktopError('notFound');
  }catch(error){
   if(res.headersSent){res.destroy();return;}
   const status=(error as {status?:number})?.status;
   const code=status===401?'unauthenticated':status===403?'forbidden':faultCode(error,status===409?'scopeChanged':'invalidRequest');
   const failure=new DesktopError(code);
   return json(res,status&&[401,403,404,409,422,423,429,503].includes(status)?status:failure.status,
     {...version,code,correlationId:randomUUID(),retryable:false,message:'Desktop access or the requested operation is unavailable.'});
  }
 }
 upgrade(req:IncomingMessage,socket:Duplex,head:Buffer){
  try{
   const url=new URL(req.url??'','http://localhost'),match=pattern.exec(url.pathname);
   const protocol=req.headers['sec-websocket-protocol'];
   ensure(this.sessions.config.trustedProxy(req)&&req.method==='GET'&&!url.search&&match&&match[1]==='viewers'&&
    uuid(match[2])&&(!match[3]||match[3]==='stream')&&match[4]===undefined&&typeof protocol==='string'&&
    /^lifestream[.]v1[.][a-f0-9-]{36}$/.test(protocol),'forbidden');
   const client=protocol.slice('lifestream.v1.'.length);
   const view=this.sessions.begin(this.auth(req,true),match[2],client);
   try{this.media.upgrade(req,socket,head,view);}catch(error){view.closed();throw error;}
  }catch{socket.destroy();}
 }
 tool(caller:DesktopCaller,assistantId:string){return this.sessions.tool(caller,assistantId);}
 get humanInputActive(){return this.sessions.humanInputActive;}
 reserve(){this.sessions.reserve();}
 check(){this.sessions.check();}
 retire(session:string){this.sessions.retire(session);}
 async close(){this.media.close();await this.sessions.close();}
}
