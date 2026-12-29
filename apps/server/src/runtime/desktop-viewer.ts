import {randomUUID} from 'node:crypto';
import {WebSocket,WebSocketServer,type RawData} from 'ws';
import type {IncomingMessage} from 'node:http';
import type {Duplex} from 'node:stream';
import type {ActivityViewer} from './desktop-session.ts';
import {closed,ensure} from './desktop-host.ts';

export const nativeAsset=(v:ActivityViewer)=>`<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Private activity</title><link rel="stylesheet" href="/daily/owners/desktop-client.css"></head>
<body data-viewer="`+v.route.viewerId+`" data-width="`+v.connection.width+`" data-height="`+v.connection.height+
 `" data-audio="`+String(v.audio)+`"><div id="app"></div>
 <p id="viewer-state" role="status">Connecting to the private workspace…</p>
 <div id="viewer-input" aria-label="Workspace keyboard and pointer" tabindex="-1" hidden></div>
 <script type="module" src="/daily/owners/desktop-client.js"></script></body></html>`;

const nativeControls=new Set(['_gz,1','_pad,1','_frag,1','_still,1','PAGE_SHOWN','REQUEST_KEYFRAME','START_VIDEO',
 'SET_NATIVE_CURSOR_RENDERING,0','_pointer_echo,0']);
const ack=/^CLIENT_FRAME_ACK [0-9]{1,12} [0-9]{1,12} [0-9]{1,17}(?:[.][0-9]{1,3})?(?: [0-9]{1,16})?$/;
const numeric=/^(?:DECODE_PACE|LOST_FRAME|_sent)[ ,][0-9. ,]{1,90}$/;

/** Never pass the arbitrary native input or session-management vocabulary
 * through the application. Even settings are reconstructed by the broker. */
export function mediaControl(value:string,options:{width:number;height:number;audio:boolean;tab:string}):string|null{
 if(value.length>4096)return null;
 if(nativeControls.has(value)||ack.test(value)||numeric.test(value))return value;
 if(options.audio&&['START_AUDIO','STOP_AUDIO'].includes(value))return value;
 if(!value.startsWith('SETTINGS,'))return null;
 try{
  const parsed=JSON.parse(value.slice(9));
  if(!parsed||typeof parsed!=='object'||parsed.displayId!=='primary')return null;
  return 'SETTINGS,'+JSON.stringify({manual_resolution:true,initialClientWidth:options.width,initialClientHeight:options.height,
   scaling_dpi:96,keyboardLayout:'us',color_scheme:'light',useCssScaling:true,displayId:'primary',
   tabId:options.tab,displayScale:1,audioRedundancy:true});
 }catch{return null;}
}
const text=(raw:RawData)=>Buffer.isBuffer(raw)?raw.toString('utf8'):
 Array.isArray(raw)?Buffer.concat(raw).toString('utf8'):Buffer.from(raw).toString('utf8');
const incoming='LS_INPUT_1 ';
const keys=['leaseId','sessionEpoch','controlEpoch','ownershipRevision','sourceRevision','width','height','sequence','input'];

export class DesktopViewerBridge{
 private server=new WebSocketServer({noServer:true,maxPayload:16384,perMessageDeflate:false});
 upgrade(req:IncomingMessage,socket:Duplex,head:Buffer,view:ActivityViewer){
  this.server.handleUpgrade(req,socket,head,client=>this.pipe(view,client));
 }
 private pipe(view:ActivityViewer,client:WebSocket){
  const params={width:view.connection.width,height:view.connection.height,audio:view.audio,tab:randomUUID().replaceAll('-','')};
  let upstream:WebSocket|undefined,queued:string[]=[],closedView=false,seenFrame=false,lastAck=performance.now();
  type Input=Parameters<typeof view.group.input>[1];
  const controls:{received:number;packet:Input}[]=[];
  let delivering=false,configured=false;
  const release=(capacity=false)=>{
   if(closedView)return;
   closedView=true;queued=[];controls.length=0;clearInterval(watchdog);
   upstream?.terminate();
   if(capacity&&client.readyState===WebSocket.OPEN&&client.bufferedAmount<65536){
    client.close(1013,'viewerCapacity');
    const end=setTimeout(()=>client.terminate(),350);end.unref();
    client.once('close',()=>clearTimeout(end));
   }else client.terminate();
   view.closed();
  };
  // A decoder working through stale frames can keep reporting paints.
  // A WebSocket ping sits behind the media already sent on just this
  // connection. Require its own echo as well as visible presentation.
  let inflight:{data:Buffer;at:number}|undefined;
  const delayed=()=>inflight!==undefined&&performance.now()-inflight.at>=
    (view.route.viewerId===view.group.controllingViewer?2500:1500);
  client.on('pong',(data:Buffer)=>{
   if(!inflight||!inflight.data.equals(data))return;
   if(delayed()){release(true);return;}
   inflight=undefined;
  });
  const watchdog=setInterval(()=>{
   if(!view.valid(true)||performance.now()-lastAck>(view.decoded?6000:12000)){release();return;}
   if(delayed()||client.bufferedAmount>3*1024*1024){release(true);return;}
   if(seenFrame&&view.decoded&&!inflight&&client.readyState===WebSocket.OPEN){
    inflight={data:Buffer.from(randomUUID()),at:performance.now()};
    client.ping(inflight.data,false,error=>{if(error)release();});
   }
  },500);
  watchdog.unref();
  view.close=release;
  client.on('error',()=>release());client.once('close',()=>release());
  const send=(message:string)=>{
   if(!upstream){if(queued.length>=24){release();return;}queued.push(message);return;}
   if(upstream.readyState!==WebSocket.OPEN||upstream.bufferedAmount>131072){release();return;}
   upstream.send(message);
  };
  // One effect can be in the native driver at a time. A new control
  // generation fences all queued work before it can enter the host.
  const deliver=async()=>{
   if(delivering)return;
   delivering=true;
   try{
    while(controls.length&&!closedView){
     const item=controls.shift()!;
     if(view.group.controllingViewer!==view.route.viewerId||!view.route.current()){controls.length=0;break;}
     if(item.packet.leaseId!==view.group.session.owner?.leaseId)continue;
     if(performance.now()-item.received>=800){release();break;}
     try{await view.group.input(view.route,item.packet);}
     catch(error){
      if((error as {code?:string})?.code!=='staleEpoch'&&view.group.controllingViewer===view.route.viewerId)release();
     }
    }
   }finally{delivering=false;}
  };
  client.on('message',(data,binary)=>{
   if(binary||!view.valid()){release();return;}
   if(delayed()){release(true);return;}
   const message=text(data);
   if(message==='LS_PRESENTED_1'){
    // A strict shared peer has no upstream primary-client frame ACK. Its
    // native video element instead reports presentation to this broker.
    if(seenFrame&&view.phase==='open'){view.decoded=true;lastAck=performance.now();}
    return;
   }
   if(message.startsWith(incoming)){
    try{
     ensure(view.route.current()&&view.group.controllingViewer===view.route.viewerId&&controls.length<32,'notOwner');
     const packet:unknown=JSON.parse(message.slice(incoming.length));
     ensure(closed(packet,keys)&&packet.width===params.width&&packet.height===params.height,'invalidRequest');
     const next=packet as Input,previous=controls.at(-1)?.packet;
     if(next.input.kind==='releaseAll')controls.length=0;
     if(next.input.kind==='move'&&previous?.input.kind==='move'&&previous.leaseId===next.leaseId&&
        previous.sourceRevision===next.sourceRevision&&previous.controlEpoch===next.controlEpoch&&previous.sequence<next.sequence)controls.pop();
     controls.push({received:performance.now(),packet:next});void deliver();
    }catch{release();}
    return;
   }
   const filtered=mediaControl(message,params);
   if(!filtered)return;
   if(filtered.startsWith('SETTINGS,')){if(configured)return;configured=true;}
   if(ack.test(filtered)&&!seenFrame)return;
   send(filtered);
  });
  // The pinned native viewer role has no audio pipeline. Only an
  // authorized sound attachment uses the primary media connection.
  // Both modes use the same strict control filter and input lease.
  void view.group.host.media(view.route.surfaceId,view.audio?'primary':'viewer').then(stream=>{
   if(closedView||!view.valid(true)||view.phase!=='attaching'){stream.terminate();release();return;}
   upstream=stream;
   view.phase='open';
   stream.on('error',()=>release());stream.once('close',()=>release());
   stream.on('message',(bytes,binary)=>{
    if(!view.valid()||client.readyState!==WebSocket.OPEN){release();return;}
    if(delayed()||client.bufferedAmount>3*1024*1024){release(true);return;}
    if(binary){
     // The pinned engine assigns 1 to audio, 3/4 to video. Enforce
     // per-viewer audio scope even if another client has started sound.
     const head=Buffer.isBuffer(bytes)?bytes[0]:Array.isArray(bytes)?bytes[0]?.[0]:new Uint8Array(bytes)[0];
     if(head===1&&!view.audio)return;
     if(head===3||head===4)seenFrame=true;
    }
    if(!binary&&text(bytes).startsWith('KILL ')){release();return;}
    client.send(bytes,{binary,compress:false},error=>{if(error)release();});
   });
   for(const message of queued)send(message);queued=[];
   send('START_VIDEO');send('REQUEST_KEYFRAME');if(view.audio)send('START_AUDIO');
  }).catch(()=>release());
 }
 close(){for(const ws of this.server.clients)ws.terminate();this.server.close();}
}
