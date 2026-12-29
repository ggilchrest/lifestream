// A restricted flat-colour diagnostic. It cannot recognize a real photograph,
// identify a person, perform OCR or classify a new scene for production use.
// It has no access to an answer key, directory, frame name or event labels.
import {createHash,randomUUID} from 'node:crypto';
import {inflateSync,crc32} from 'node:zlib';
const pixels=640*480;
const check=value=>{if(!value)throw Error('Unsupported diagnostic frame');};
export function readFlatImage(bytes){
 const png=Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 check(png.length<=1048576&&png.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])));
 const chunks=[];
 let ended=false,header=false;
 for(let i=8;i<png.length;){
  check(!ended&&i+12<=png.length);
  const n=png.readUInt32BE(i),end=i+n+12,type=png.toString('latin1',i+4,i+8);
  check(end<=png.length&&crc32(png.subarray(i+4,end-4))===png.readUInt32BE(end-4));
  if(type==='IHDR'){
   check(i===8&&n===13&&png.readUInt32BE(i+8)===640&&png.readUInt32BE(i+12)===480&&png[i+16]===8&&png[i+17]===2&&png[i+18]===0&&png[i+19]===0&&png[i+20]===0);
   header=true;
  }else if(type==='IDAT'){check(header);chunks.push(png.subarray(i+8,end-4));}
  else if(type==='IEND'){check(n===0&&chunks.length>0);ended=true;}
  else check(false);
  i=end;
 }
 check(ended&&chunks.length===1);
 const rgb=inflateSync(chunks[0],{maxOutputLength:pixels*3+480});
 const stride=1921;
 const colors=new Map();
 try{
  check(rgb.length===pixels*3+480);
  for(let y=0;y<480;y++){
   check(rgb[y*stride]===0);
   for(let x=0,offset=y*stride+1;x<640;x++,offset+=3){
    const value=rgb[offset]*65536+rgb[offset+1]*256+rgb[offset+2];
    let c=colors.get(value);
    if(!c){
     if(colors.size>=32)return {complex:true};
     c={value,count:0,x1:x,x2:x,y1:y,y2:y};
     colors.set(value,c);
    }
    c.count++;c.x1=Math.min(c.x1,x);c.x2=Math.max(c.x2,x);c.y2=y;
   }
  }
  const shapes=[...colors.values()].map(c=>({...c,width:c.x2+1-c.x1,height:c.y2+1-c.y1,
    center:(c.x1+c.x2)/2,fill:c.count/((c.x2+1-c.x1)*(c.y2+1-c.y1))}));
  const people=shapes.filter(c=>c.y1<150&&c.y2<212&&c.width>64&&c.width<142&&c.height>60&&c.height<135&&c.fill>.57&&c.fill<.94);
  const seat=shapes.find(c=>c.width>155&&c.width<299&&c.y1>260&&c.y2>415&&c.fill>.38&&c.fill<.85);
  // Geometric control for a small foreground silhouette with two peaked
  // ears, a wider body, and a lower edge contacting the seated figure.
  let pet;
  for(const c of shapes){
   if(c.width<76||c.width>155||c.height<50||c.height>114||c.count<1700||c.count>8000)continue;
   const ridges=[];
   let hit=false;
   for(let x=c.x1;x<=c.x2;x++){
    const offset=(c.y1+5)*stride+x*3+1;
    const matches=rgb[offset]*65536+rgb[offset+1]*256+rgb[offset+2]===c.value;
    if(matches&&!hit)ridges.push(x);
    hit=matches;
   }
   if(ridges.length===2&&ridges[1]-ridges[0]>13&&ridges[1]-ridges[0]<50&&ridges[0]>c.center)pet=c;
  }
  const onLap=!!seat&&!!pet&&pet.center>seat.x1&&pet.center<seat.x2&&pet.y2>=seat.y1&&pet.y2<seat.y1+seat.height*.6;
  const upper=shapes.find(c=>c.y1<people[0]?.y1&&c.height<72&&c.width>102&&c.width<170);
  return {complex:false,people:people.length,headVisible:!!people.length,headCover:!!upper,pet:!!pet,
   onLap,petCenter:pet?.center??null};
 }finally{rgb.fill(0);}
}

export function geometricProvider(){
 return {
  id:'offline-flat-shapes',version:'1.0.0',mediaTypes:Object.freeze(['image/png']),
  supportsMultipleFrames:true,supportsTemporalInput:true,supportsCancellation:true,dataEgressClass:'localOnly',healthy:()=>true,
  async interpret(request,signal){
   signal.throwIfAborted();
   check(request.frames.length>=1&&request.frames.length<=3);
   const results=request.frames.map(frame=>{
    check(frame.mediaType==='image/png'&&createHash('sha256').update(frame.bytes).digest('hex')===frame.sha256);
    return readFlatImage(frame.bytes);
   });
   const last=results.at(-1);
   if(last.complex)return {requestId:request.requestId,status:'empty',observations:[],reason:null};
   const ordered=results.length>=2&&request.frames.every((frame,n)=>!n||frame.sequence>request.frames[n-1].sequence&&frame.capturedMonotonicMs>request.frames[n-1].capturedMonotonicMs);
   const changed=ordered&&last.onLap&&results.slice(0,-1).some(item=>item.pet&&!item.onLap);
   const appearance=last.onLap?'A small pointed-eared animal is on the seated participant’s lap.':
    last.pet?'A small pointed-eared animal is near the chair.':last.people?'A seated figure is visible.':'The subject is not clearly visible.';
   const inference=last.pet?(changed?'It resembles a cat and appears to have moved closer across the samples.':'It resembles a cat.'):null;
   const frameIds=(changed?request.frames:[request.frames.at(-1)]).map(frame=>frame.frameId);
   const limitations=['Synthetic shapes only. No identity or full-room coverage.'];
   return {requestId:request.requestId,status:'complete',reason:null,observations:[{observationId:randomUUID(),frameIds,appearance,inference,confidence:null,limitations}],
    humanCount:{frameIds:[request.frames.at(-1).frameId],classification:last.people>1?'multiple':last.people===1?'one':'uncertain',
      fieldOfView:'Synthetic image only',confidence:null,coverage:'frameOnly',limitations}};
  }
 };
}
