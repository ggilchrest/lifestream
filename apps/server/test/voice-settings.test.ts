import assert from "node:assert/strict";
import test from "node:test";
import { defaultVoiceSettings, parseVoiceSettings, synthesisReference } from "../src/runtime/voice-settings.ts";
test("voice test settings are closed, bounded and detached from caller changes", () => {
  assert.deepEqual(parseVoiceSettings(undefined),defaultVoiceSettings);
  const draft={description:"An adult woman, calm and conversational",pace:0.2,energy:0.4,seed:42,deliveryMode:"neutral"};
  const applied=parseVoiceSettings(draft); draft.description="changed"; assert.notEqual(applied.description,draft.description);
  assert.throws(()=>parseVoiceSettings(JSON.parse('{"__proto__":{}}')), /Unknown voice setting/);
  for(const value of [{seed:-1},{seed:NaN},{pace:2},{energy:"0.5"},{deliveryMode:"random"},{description:"(speak this)"},{extra:true}]) assert.throws(()=>parseVoiceSettings(value));
});
test("voice reference requires permission and bounded valid PCM, not a URL or path", () => {
  const reference={sampleRateHz:16000,dataBase64:Buffer.alloc(64000).toString("base64"),transcript:"A reference sentence",consent:true};
  const settings=parseVoiceSettings({reference}); assert.equal(settings.reference?.transcript,reference.transcript);
  reference.transcript="changed";assert.notEqual(settings.reference?.transcript,reference.transcript);
  for(const ref of [{...reference,consent:false},{...reference,sampleRateHz:48000},{...reference,dataBase64:"broken"},{...reference,path:"/etc/passwd"},{...reference,dataBase64:Buffer.alloc(640002).toString("base64")}]) assert.throws(()=>parseVoiceSettings({reference:ref}));
});

test("explicit conditioning projects reference without changing retained PCM or transcript and preserves legacy behavior",()=>{
 const reference={sampleRateHz:16000,dataBase64:Buffer.alloc(64000,3).toString("base64"),transcript:"Synthetic",consent:true};
 const legacy=parseVoiceSettings({reference}),expressive=parseVoiceSettings({reference,conditioningMode:"reference"}),continuation=parseVoiceSettings({reference,conditioningMode:"continuation"});
 assert.equal(synthesisReference(legacy)?.transcript,"Synthetic");assert.equal(synthesisReference(continuation)?.transcript,"Synthetic");assert.equal(synthesisReference(expressive)?.transcript,"");assert.equal(synthesisReference(expressive)?.dataBase64,reference.dataBase64);assert.equal(expressive.reference?.transcript,"Synthetic");
 assert.throws(()=>parseVoiceSettings({reference,conditioningMode:"other"}));assert.throws(()=>parseVoiceSettings({conditioningMode:"reference"}));assert.throws(()=>parseVoiceSettings({reference:{...reference,transcript:""},conditioningMode:"continuation"}));
});

test('conditioning capability checks gate a reference and combined instruction independently',async()=>{
 const {supportedConditioning}=await import('../src/runtime/voice-settings.ts');
 const ref={sampleRateHz:16000,dataBase64:Buffer.alloc(64000,1).toString('base64'),transcript:'Reference text',consent:true};
 const selected={reference:true,description:true,combined:false};
 const combined=parseVoiceSettings({description:'Softer',reference:ref,conditioningMode:'reference'});
 assert.equal(supportedConditioning(combined,selected),false);
 assert.equal(supportedConditioning(combined,{...selected,combined:true}),true);
 assert.equal(supportedConditioning({...combined,conditioningMode:'continuation'},{...selected,combined:true}),false);
 assert.equal(supportedConditioning({...combined,description:''},selected),true);
 assert.equal(supportedConditioning({...combined,description:''},{...selected,reference:false}),false);
 assert.equal(supportedConditioning({...defaultVoiceSettings,seed:4},{...selected,description:false}),false);
 assert.equal(supportedConditioning({...defaultVoiceSettings},{reference:false,description:false}),true);
});
