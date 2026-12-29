import {workspaceRecord} from '@lifestream/contracts/desktop-workspace';
import type { AssistantUiToolCall, AssistantUiToolName, AssistantUiToolResult, InferenceChunk, InferenceProvider, InferenceRequest, ProviderCallContext } from '@lifestream/runtime/inference';

export type AssistantUiRuntime = (name:AssistantUiToolName,args:Record<string,unknown>,context:{principalId:string;sessionId:string;operationId?:string;signal:AbortSignal;approvedDocumentOrigins?:readonly string[]})=>Promise<string>;

export function assistantUiArgs(call:AssistantUiToolCall):boolean{
  if(typeof call.id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(call.id))return false;
  const args=call.args;if(!args||typeof args!=='object'||Array.isArray(args))return false;
  const keys=Object.keys(args).sort().join(',');
  if(call.name==='browse_document'){
    if(keys!=='url'||typeof args.url!=='string'||args.url.length>2048)return false;
    try{const u=new URL(args.url);return u.protocol==='https:'&&!u.username&&!u.password&&!u.hash&&!u.search;}catch{return false;}
  }
  if(call.name==='use_assistant_browser'||call.name==='use_assistant_computer'){
    if(keys!=='action,expectedRevision')return false;
    const ref='00000000-0000-4000-8000-000000000001';
    const step={schemaVersion:'1.0.0',taskId:ref,operationId:ref,...args};
    if(!workspaceRecord('TaskAction',step))return false;
    const op=step.action.operation;
    return (call.name==='use_assistant_browser'?['observe','openTab','selectTab','closeTab','navigate','back','focus','scroll','fill','activate']:
      ['observe','launch','focus','pointer','scroll','key','type','save','close','openFile']).includes(op);
  }
  const plain=(text:unknown)=>typeof text==='string'&&Buffer.byteLength(text)<=4096&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text);
  if(call.name==='use_virtual_computer'){
    if(args.action==='observe')return keys==='action';
    if(args.action==='open')return keys==='action,app'&&typeof args.app==='string'&&['notes','calculator'].includes(args.app);
    if(args.action==='click')return keys==='action,target'&&typeof args.target==='string'&&['notes.editor','notes.clear','calculator.expression','calculator.equals','calculator.clear'].includes(args.target);
    if(args.action==='type')return keys==='action,text'&&plain(args.text);
    return false;
  }
  return false;
}

function boundedResult(name:AssistantUiToolName,result:unknown):string{
  if(typeof result!=='string')return 'Error: invalid tool response.';
  let output=result;
  if(name==='browse_document'){
    try{
      const doc=JSON.parse(result) as {url:string;text:string;links:{label:string;url:string}[]};
      if(typeof doc.url==='string'&&typeof doc.text==='string'&&Array.isArray(doc.links)){
        const page={url:doc.url,text:doc.text.slice(0,6000),links:doc.links.slice(0,8),truncated:doc.text.length>6000||doc.links.length>8};
        while(Buffer.byteLength(JSON.stringify(page))>8000&&page.links.length){page.links.pop();page.truncated=true;}
        while(Buffer.byteLength(JSON.stringify(page))>8000&&page.text.length){page.text=page.text.slice(0,Math.floor(page.text.length*0.8));page.truncated=true;}
        output=JSON.stringify(page);
      }
    }catch{/* A short explicit error is valid tool content. */}
  }
  return Buffer.byteLength(output)<=16000?output:'Error: tool result exceeds the permitted size.';
}

export class AssistantUiScopeChangedError extends Error {}
export type AssistantUiTurn={names:readonly AssistantUiToolName[];execute:(call:AssistantUiToolCall,signal:AbortSignal)=>Promise<string>};

// The initial ordinary private chat advertises independent approved capabilities.
// A result can lead to another step in the same isolated tool, not to a different
// effect or disclosure domain. Existing list operations are offered initially only.
export async function* generateAssistantUiReply(provider:InferenceProvider,request:InferenceRequest,context:ProviderCallContext,turn:AssistantUiTurn,current:()=>boolean,onProgress:()=>void,onToolResult:()=>void=()=>{}):AsyncIterable<InferenceChunk>{
  const history:AssistantUiToolResult[]=[];
  const ensure=()=>{context.signal.throwIfAborted();if(!current())throw new AssistantUiScopeChangedError('Assistant UI scope changed');};
  for(let step=0;step<=4;step++){
    // Let independent lease renewal and revocation run between hosted
    // steps even when a provider returns a fully buffered completion.
    if(turn.names.some(name=>name==='use_assistant_browser'||name==='use_assistant_computer'))
     await new Promise<void>(resolve=>setImmediate(resolve));
    ensure();
    const {personalListTool,...base}=request;
    const hosted=history[0]?.name==='use_assistant_browser'||history[0]?.name==='use_assistant_computer';
    const paused=hosted&&history.at(-1)?.result.includes('"status":"needsHumanApproval"');
    const limit=paused?0:hosted||history[0]?.name==='use_virtual_computer'?4:2;
    const names=step<limit?(history.length?[history[0]!.name]:turn.names):[];
    const next:InferenceRequest={...base,...(step===0&&personalListTool?{personalListTool}:{}),assistantUiTools:names,assistantUiHistory:[...history]};
    let call:AssistantUiToolCall|undefined,done=false,textBytes=0,list=false;
    for await(const chunk of provider.generate(next,context)){
      ensure();
      if(chunk.kind==='error'){yield chunk;return;}
      if(done)throw Error('Unexpected trailing assistant UI output');
      if(chunk.kind==='done'){done=true;continue;}
      if(chunk.kind==='personalListRequest'){
        if(step!==0||!personalListTool||call||list)throw Error('Unexpected list request');
        list=true;yield chunk;continue;
      }
      if(chunk.kind==='assistantUiRequest'){
        if(call||list||textBytes>512||!chunk.assistantUi||!names.includes(chunk.assistantUi.name)||history.some(entry=>entry.id===chunk.assistantUi!.id))throw Error('Unexpected assistant UI tool request');
        call=chunk.assistantUi;onProgress();continue;
      }
      if(chunk.kind!=='text'||call||list)throw Error('Mixed assistant UI tool request and reply');
      textBytes+=Buffer.byteLength(chunk.text??'');if(textBytes>32768)throw Error('Assistant UI reply limit exceeded');
      onProgress();yield chunk;
    }
    ensure();
    if(!done){yield {kind:'error',error:{code:'missing_provider_terminal',message:'The assistant UI request did not finish.'}};return;}
    if(!call){yield {kind:'done'};return;}
    let result=call.name==='use_virtual_computer'?'Error: invalid tool arguments. Supply exactly one of {action:observe}, {action:open,app:notes|calculator}, {action:click,target:visible control ID}, or {action:type,text:plain text}. Omit every other field.':'Error: invalid tool arguments. Supply exactly one public approved HTTPS url, without userinfo, query or fragment.';
    if(call.name==='use_assistant_browser'||call.name==='use_assistant_computer')
      result='Error: supply the current expectedRevision and one typed operation. Observe before taking action.';
    if(assistantUiArgs(call)){
      try{ensure();result=await turn.execute(call,context.signal);ensure();}
      catch{ensure();result='Error: the approved tool could not complete this operation.';}
    }
    result=boundedResult(call.name,result);
    history.push({...call,result});onToolResult();onProgress();
  }
}
