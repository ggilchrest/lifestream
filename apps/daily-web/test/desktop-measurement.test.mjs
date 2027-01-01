import assert from 'node:assert/strict';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import * as measurement from './fixtures/desktop-measurement.mjs';

test('packet diagnostics separate audio from pictures, bound bursts and keep the longest interruption',()=>{
 const {record,report}=measurement.packetIntervals();
 record(1,100);record(4,150);record(7,190);record(1,280);record(3,320);
 assert.equal(report.audio.packets,2);
 assert.equal(report.video.packets,2);
 assert.deepEqual(report.audio.gaps,[[100,280]]);
 assert.deepEqual(report.video.gaps,[[150,320]]);
 record(1,277);record(1,NaN);
 assert.equal(report.invalidTimes,2);
 assert.equal(report.audio.packets,2);
 for(let i=1;i<=700;i++)record(1,280+i*60);
 record(1,43999);
 assert.equal(report.audio.gaps.length,256);
 assert.equal(report.audio.omitted,446);
 assert.ok(report.audio.gaps.some(([a,b])=>a===42280&&b===43999));
 assert.equal(report.video.omitted,0);
});

test('only large video sizes and offsets survive the bounded diagnostic export',()=>{
 const source=measurement.packetIntervals(),viewer=measurement.packetIntervals();
 source.record(1,1000,12000);
 source.record(7,1000,9001);
 source.record(3,1000,8000);
 source.record(3,1001,7999);
 source.record(3,1002,Infinity);
 source.record(4,1003,9300,'private');
 source.record(3,1004,8550);
 viewer.record(3,1054,8000);viewer.record(4,1062,9300);
 viewer.record(3,1320,8550);
 const result=measurement.deliveryTimeline({
  started:1002,ended:1200,source:source.report,viewer:viewer.report,
  keys:[880,1011.5,1070,NaN,1099,1260],challenges:[],stalls:[],blocks:[],gaps:[]
 });
 assert.deepEqual(result.source.largeVideo,[[1,9300],[2,8550]]);
 assert.deepEqual(result.viewer.largeVideo,[[52,8000],[60,9300]]);
 assert.deepEqual(result.inputStarts,[[1,9.5],[2,68],[4,97]]);
 assert.equal(result.source.largeVideoOmitted,0);
 assert.doesNotMatch(JSON.stringify(result),/private|Infinity|12000|9001|7999/);
 for(let i=0;i<1000;i++)source.record(4,1005+i,9000);
 assert.equal(source.report.largeVideo.length,768);
 assert.equal(source.report.largeVideoOmitted,235);
 assert.equal(source.report.video.packets,1005);
 assert.equal(source.report.audio.packets,1);
});

test('split video is timed once at completion without retaining, decoding or joining payloads',()=>{
 const {recordBinary,report}=measurement.packetIntervals();
 const piece=(flags,kind,bytes,at)=>{
  const data=new Uint8Array(bytes+2).fill(219);
  data.set([9,flags,kind]);
  recordBinary(data,at);
  data.fill(0);
 };
 piece(2|8,4,4000,1003);
 recordBinary(Uint8Array.of(1,222),1007);
 assert.equal(report.video.packets,0);
 assert.equal(report.pieces.pending,true);
 piece(4,3,2100,1040);
 piece(1,1,1900,1071);
 assert.equal(report.audio.packets,1);
 assert.equal(report.video.packets,1);
 assert.deepEqual(report.largeVideo,[[1071,8000]]);
 piece(3,3,7999,1090);
 piece(3,1,8450,1100);
 assert.equal(report.audio.packets,2);
 assert.equal(report.video.packets,2);
 const result=measurement.deliveryTimeline({
  started:1000,ended:1200,source:report,viewer:null,challenges:[],stalls:[],blocks:[],gaps:[]
 });
 assert.deepEqual(result.source.pieces,{received:5,completed:3,discarded:0,pending:false});
 assert.deepEqual(result.source.largeVideo,[[71,8000]]);
 assert.deepEqual(result.source.splitVideo,[[3,71,8000,3]]);
 assert.doesNotMatch(JSON.stringify(result),/219|222|8450|7999/);
});

test('split and unsplit updates share one size limit and exclude incomplete observation windows',()=>{
 const {recordBinary,report}=measurement.packetIntervals();
 const start=new Uint8Array(4002),end=new Uint8Array(4002);
 start.set([9,2,3]);end.set([9,1,77]);
 recordBinary(start,990);recordBinary(end,1010);
 recordBinary(Uint8Array.from({length:8000},(_,i)=>i===0?4:12),1012);
 for(let i=0;i<800;i++){
  recordBinary(start,1020+2*i);
  recordBinary(end,1021+2*i);
 }
 assert.equal(report.largeVideo.length,768);
 assert.equal(report.largeVideoOmitted,34);
 assert.equal(report.splitVideo.length,767);
 const data=measurement.deliveryTimeline({started:1000,ended:1024,source:report,viewer:null,
  challenges:[],stalls:[],blocks:[],gaps:[]});
 assert.deepEqual(data.source.splitVideo,[[20,21,8000,2],[22,23,8000,2]]);
 assert.equal(data.source.largeVideoOmitted,34);
 assert.deepEqual(report.pieces,{received:1602,completed:801,discarded:0,pending:false});
});

test('partial, truncated, reset and out-of-order pieces never invent a picture',()=>{
 const {recordBinary,report}=measurement.packetIntervals();
 const part=(flags,at)=>recordBinary(Uint8Array.of(9,flags,4),at);
 part(1,11); // The start was not observed.
 part(2,15);
 recordBinary(Uint8Array.of(9),16);
 part(2,20);
 part(2,21); // A fresh start discards the unfinished one.
 part(1,19); // The clock moved backwards within the same message.
 assert.equal(report.video.packets,0);
 assert.equal(report.invalidTimes,1);
 assert.deepEqual(report.pieces,{received:6,completed:0,discarded:4,pending:false});
 part(2,22);
 part(1,23);
 assert.equal(report.video.packets,1);
 assert.equal(report.pieces.completed,1);
 assert.equal(report.pieces.pending,false);
});

test('only the selected synthetic sound viewer records native binary arrival times',()=>{
 class Socket extends EventTarget{
  constructor(url,protocol){super();this.url=url;this.protocol=protocol;}
 }
 const base='/api/runtime/v1/desktop-viewers/aaaa-bbbb/';
 let at=0;
 function install(pathname,audio){
  const env={WebSocket:Socket,URL,ArrayBuffer,Uint8Array,location:{host:'local.test',pathname},
   document:{body:{dataset:{audio}}},Date:{now:()=>at},motionMeter:{}};
  env.window=env;
  runInNewContext('('+measurement.packetIntervals.toString()+')(true)',env);
  return env;
 }
 assert.equal(install('/daily/','true').WebSocket,Socket);
 const view=install(base+'client/','true');
 const emit=(socket,value)=>socket.dispatchEvent(new MessageEvent('message',{data:value}));
 const send=socket=>{at=111;emit(socket,Uint8Array.of(1,100,99).buffer);at=214;emit(socket,Uint8Array.of(1,3,4).buffer);};
 const other=install(base+'client/','false');
 send(new other.WebSocket('wss://local.test'+base+'stream'));
 assert.equal(other.motionMeter.arrivals,undefined);
 for(const url of ['wss://local.test/other/stream','wss://else.test'+base+'stream','wss://local.test'+base+'stream?outside']){
  send(new view.WebSocket(url));
 }
 assert.equal(view.motionMeter.arrivals,undefined);
 const url='wss://local.test'+base+'stream';
 const selected=new view.WebSocket(url,'lifestream.v1.private-fixture');
 assert.equal(selected.url,url);
 assert.equal(selected.protocol,'lifestream.v1.private-fixture');
 assert.ok(selected instanceof Socket);
 emit(selected,'not media');emit(selected,new ArrayBuffer(0));
 send(selected);
 const report=view.motionMeter.arrivals;
 assert.equal(report.audio.packets,2);
 assert.deepEqual(Array.from(report.audio.gaps[0]),[111,214]);
 assert.equal(report.video.packets,0);
 at=271;
 const picture=new Uint8Array(8341).fill(99);picture[0]=4;
 emit(selected,picture.buffer);
 assert.deepEqual(Array.from(report.largeVideo[0]),[271,8341]);
 assert.equal(report.video.packets,1);
 assert.doesNotMatch(JSON.stringify(report),/99,99/);
 at=305;
 const part=new Uint8Array(4402);
 part.set([9,2,4]);emit(selected,part.buffer);
 at=359;part.set([9,1,77]);emit(selected,part.buffer);
 assert.equal(report.video.packets,2);
 assert.deepEqual(Array.from(report.largeVideo[1]),[359,8800]);
 assert.deepEqual(Array.from(report.splitVideo[0]),[305,359,8800,2]);
 assert.doesNotMatch(JSON.stringify(report),/local\.test|fixture|aaaa|100,99/);
});

test('a pause report keeps actual challenge times and excludes media, tokens and outside events',()=>{
 const source=measurement.packetIntervals(),viewer=measurement.packetIntervals();
 for(const point of [400,800,1110,1420,1610,1820,2050])source.record(1,point);
 for(const point of [1100,1450,1800])viewer.record(1,point);
 const data=measurement.deliveryTimeline({
  started:1000,ended:2000,source:source.report,viewer:viewer.report,
  challenges:[{input:2,begin:1210,end:1600,text:'omit me'}],
  stalls:[{at:1380,ms:230}],blocks:[
   {wall:870,queued:50},{wall:1210,queued:10,skipped:1,underrun:0,dropped:0,peaks:[12345]},
   {wall:1570,queued:40,skipped:2,underrun:32,dropped:1,private:'not for the report'}],
  gaps:[{atMs:130,durationMs:301},{atMs:707,durationMs:92}]
 });
 assert.deepEqual(data.source.audio.gaps,[[110,420],[420,610],[610,820]]);
 assert.deepEqual(data.viewer.audio.gaps,[[100,450],[450,800]]);
 assert.deepEqual(data.challenges,[[2,210,600]]);
 assert.deepEqual(data.stalls,[[150,380]]);
 assert.deepEqual(data.queue,[[210,10,1,0,0],[570,40,2,32,1]]);
 assert.deepEqual(data.signalGaps,[[130,431],[707,799]]);
 assert.doesNotMatch(JSON.stringify(data),/12345|omit me|private|not for/);
 assert.throws(()=>measurement.deliveryTimeline({started:1000,ended:900}),/window/);
});
