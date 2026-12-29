import {qualifySpoken} from './spoken-qualification.mjs';
import {authorProfile} from './assistant-authoring-checks.mjs';

if(!process.send)throw Error('Use the isolated qualification controller.');
process.umask(0o077);
let serial=Promise.resolve();
async function run({op,data}){
 if(op==='spoken')return qualifySpoken(data);
 if(op==='author')return authorProfile(data);
 throw Error('Unknown Assistant fixture');
}
process.on('message',message=>{
 serial=serial.then(async()=>{
  try{const result=await run(message);process.send?.({id:message.id,result});}
  catch{process.send?.({id:message.id,error:'assistant_qualification_failed'});}
 });
});
process.once('disconnect',async()=>{await serial;});
