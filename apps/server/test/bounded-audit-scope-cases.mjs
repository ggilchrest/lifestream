import test from 'node:test';import assert from 'node:assert/strict';
export function registerCases({LifestreamServer}){
function scope(overrides={}){const state={current:true,private:true,bound:true,owner:true,effectiveUser:'actor',endpointClass:'personalCompanion',health:'healthy',...overrides};const context={owner:state.owner,principalId:'actor',sessionId:'session'};const host={localAuth:{assertCurrent(){if(!state.current)throw Error('synthetic');}},audiencePermits:()=>state.private,database:{readGet(sql){if(sql.startsWith('SELECT s.revision,'))return {revision:1,health:state.health,profile:JSON.stringify({endpointId:'endpoint',endpointClass:state.endpointClass,ownership:'personal',health:'healthy'}),mode:'audio',audience:'authenticatedSession',endpointRevision:1};if(sql.startsWith('SELECT 1 FROM endpoint_bindings'))return state.bound?{}:undefined;if(sql.startsWith('SELECT c.assistant_id'))return {assistant_id:'assistant',effective_user_id:state.effectiveUser};throw Error('unexpected_fixture_query');}}};Object.setPrototypeOf(host,LifestreamServer.prototype);return Reflect.apply(LifestreamServer.prototype.auditScope,host,[context]);}
test('actual backend audit scope accepts only current owner on owned private phone with self-selected Assistant',()=>{assert.deepEqual(scope(),{key:JSON.stringify([JSON.stringify(['actor','session','endpoint']),'assistant']),discoveryKey:JSON.stringify(['actor','session','endpoint']),assistantId:'assistant'});});
for(const [name,value]of Object.entries({current:false,private:false,bound:false,owner:false,effectiveUser:'foreign-actor',endpointClass:'desktopCompanion',health:'unhealthy'}))test(`actual backend excludes ${name} scope failure`,()=>{assert.equal(scope({[name]:value}),undefined);});

test('a healthy stored phone profile cannot substitute for missing or degraded registry health',()=>{
 for(const health of [undefined,'degraded','unavailable'])assert.equal(scope({health}),undefined);
});
}
