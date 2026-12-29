import assert from "node:assert/strict"; import { test } from "node:test"; import { mapPwceSlice } from "../src/context/pwce-mapping.ts";
const base = { worldRef: "world", environmentRef: "pwce-env", siteRefs: ["site"], authorityContextRef: "authority", sourceRevision: "7", asOf: "2026-09-07T00:00:00Z", limitations: [] as string[] };
test("maps qualified PWCE context without flattening knowledge state or references", () => { const result = mapPwceSlice({ ...base, items: [{ itemRef: "obs-1", property: "temperature", value: 21, knowledgeState: "stale", basis: "observed", sourceRevision: "7", evidenceRefs: ["evidence-1"], limitations: ["stale"] }] }); assert.equal(result.profileId, "lifestream-pwce.v1"); assert.equal(result.items[0]?.knowledgeState, "stale"); assert.deepEqual(result.items[0]?.evidenceRefs, ["evidence-1"]); });
test("rejects an unbound slice instead of inventing authority or source identity", () => { assert.throws(() => mapPwceSlice({ ...base, authorityContextRef: "", items: [] }), /binding/); });

import { mapPwceContextResponse, mapPwceEvidenceResponse, PwceMappingError } from '../src/context/pwce-mapping.ts';
const when = '2026-09-15T00:00:00Z';
const request = { worldRef: 'world.fixture', executionEnvironmentRef: 'replay' as const, siteRefs: ['home.one'], authorityContextRef: 'authority.fixture', authorityExpiresAt: '2026-09-15T00:05:00Z', requestId: 'request.fixture', correlationId: 'correlation.fixture', now: Date.parse(when), subjectRef: 'home.one::sensor.flag', property: 'state' };
const wire = { profileId: 'pwce-agent-gateway.v1', profileVersion: '1.0.0', worldRef: request.worldRef, executionEnvironmentRef: request.executionEnvironmentRef, requestId: request.requestId, correlationId: request.correlationId, siteRef: 'home.one', entityRef: request.subjectRef, property: request.property, sourceRevision: 'material.fixture', evaluatedAt: when, invalidationCursor: '12', knowledgeState: 'current', basis: 'observed', evidenceRefs: ['observation.fixture'], limitations: [], value: false, eventTime: when, recordedAt: when, sourceRef: 'source.fixture', freshnessMs: 1000, freshnessState: 'current', quality: 'nominal', revision: 2 };
function error(code: string) { return (failure: unknown) => failure instanceof PwceMappingError && failure.code === code; }

test('actual response mapping binds request identity and preserves false, missing and null distinctly', () => {
  for (const value of [false, null, 0, '']) {
    const result = mapPwceContextResponse({ ...wire, value }, { ...request, mode: 'current' });
    assert.equal(result.items[0]?.value, value); assert.equal(Object.hasOwn(result.items[0]!, 'value'), true);
    assert.equal(result.environmentRef, 'replay'); assert.equal(result.authorityContextRef, request.authorityContextRef);
    assert.equal(result.items[0]?.projectionRevision, '2'); assert.equal(result.sourceRevision, 'material.fixture');
  }
  const withheld = { ...wire, knowledgeState: 'stale', freshnessAccepted: false } as Record<string, unknown>; delete withheld.value;
  const result = mapPwceContextResponse(withheld, { ...request, mode: 'current' });
  assert.equal(Object.hasOwn(result.items[0]!, 'value'), false); assert.equal(result.items[0]?.freshnessAccepted, false);
});

test('all qualified knowledge states survive without becoming a boolean or current fact', () => {
  for (const state of ['current', 'stale', 'unknown', 'unavailable', 'notDetected']) {
    const result = mapPwceContextResponse({ ...wire, knowledgeState: state }, { ...request, mode: 'current' });
    assert.equal(result.items[0]?.knowledgeState, state);
  }
  assert.throws(() => mapPwceContextResponse({ ...wire, knowledgeState: 'known' }, { ...request, mode: 'current' }), error('invalid_response'));
});

test('prepared inputs retain old conflicts, evidence, timestamps and source qualification', () => {
  const contradictions = [{ observationRef: 'observation.fixture', sourceRef: 'source.fixture', eventTime: when, value: false }, { observationRef: 'observation.other', sourceRef: 'source.other', eventTime: when, value: true }];
  const raw = { ...wire, revision: wire.sourceRevision, inputs: [{ ...wire, knowledgeState: 'conflicted', freshnessState: 'stale', ageMs: 10000, contradictions, evidenceRefs: contradictions.map(item => item.observationRef) }], sources: [{ sourceRef: 'source.fixture', status: 'offline', lastStatusReason: 'disconnected', lastEventTime: when }] };
  const result = mapPwceContextResponse(raw, { ...request, mode: 'prepared' });
  assert.equal(result.items[0]?.knowledgeState, 'conflicted'); assert.equal(result.items[0]?.freshnessState, 'stale');
  assert.equal(result.items[0]?.recordedAt, when); assert.equal(result.items[0]?.ageMs, 10000);
  assert.deepEqual(result.items[0]?.contradictions?.map(item => item.value), [false, true]);
  assert.equal(result.sources[0]?.status, 'offline'); assert.equal(result.invalidationCursor, '12');
  raw.inputs[0]!.contradictions[0]!.value = true; assert.equal(result.items[0]?.contradictions?.[0]?.value, false);
});

test('scope mismatches fail closed even for empty or unknown results', () => {
  for (const [field, value] of Object.entries({ profileId: 'other', profileVersion: '2.0.0', worldRef: 'world.other', executionEnvironmentRef: 'live', requestId: 'request.other', correlationId: 'correlation.other', authorityContextRef: 'authority.other', entityRef: 'home.one::other', property: 'other', siteRef: 'home.two' })) {
    assert.throws(() => mapPwceContextResponse({ ...wire, [field]: value }, { ...request, mode: 'current' }), error('scope_mismatch'), field);
  }
  assert.throws(() => mapPwceContextResponse({ ...wire, observations: [], entityRef: 'home.one::other', knowledgeState: 'unknown' }, { ...request, mode: 'history' }), error('scope_mismatch'));
  assert.throws(() => mapPwceContextResponse(wire, { ...request, mode: 'current', authorityExpiresAt: when }), error('authority_expired'));
});

test('multiple sites stay separate and nested foreign sites cannot hide behind an allowed envelope', () => {
  const items = [{ ...wire, siteRef: 'home.one' }, { ...wire, siteRef: 'home.two', entityRef: 'home.two::sensor.flag' }];
  const raw: Record<string, unknown> = { ...wire, items, siteRefs: ['home.one', 'home.two'] }; delete raw.siteRef; delete raw.entityRef;
  const scoped = { ...request, siteRefs: ['home.one', 'home.two'], subjectsBySite: { 'home.one': request.subjectRef, 'home.two': 'home.two::sensor.flag' }, mode: 'current' as const };
  const result = mapPwceContextResponse(raw, scoped);
  assert.deepEqual(result.items.map(item => item.siteRef), ['home.one', 'home.two']);
  assert.notEqual(result.items[0]?.subjectRef, result.items[1]?.subjectRef);
  items[1]!.siteRef = 'home.foreign';
  assert.throws(() => mapPwceContextResponse(raw, scoped), error('scope_mismatch'));
});

test('history and entity search stay separate from current world facts', () => {
  const observation = { observationRef: 'observation.fixture', value: false, eventTime: when, recordedAt: when, sourceRef: 'source.fixture', quality: 'nominal', freshnessMs: 1000 };
  const history = mapPwceContextResponse({ ...wire, observations: [observation], hasMore: true, nextCursor: 'opaque-cursor' }, { ...request, mode: 'history' });
  assert.equal(history.items.length, 0); assert.equal(history.history[0]?.knowledgeState, 'unknown');
  assert.equal(history.history[0]?.itemRef, observation.observationRef); assert.equal(history.history[0]?.value, false);
  assert.equal(history.nextCursor, 'opaque-cursor'); assert.equal(history.hasMore, true);
  const search = mapPwceContextResponse({ ...wire, matches: [{ entityRef: request.subjectRef, siteRef: 'home.one', displayName: 'Synthetic flag' }] }, { ...request, mode: 'search' });
  assert.equal(search.items.length, 0); assert.equal(search.matches[0]?.subjectRef, request.subjectRef);
});

test('as-of keeps the selected boundary distinct from its independent history page', () => {
  const selected = { observationRef: 'observation.fixture', value: false, eventTime: when, recordedAt: when, sourceRef: 'source.fixture' };
  const earlier = { ...selected, observationRef: 'observation.earlier', value: true, eventTime: '2026-09-14T00:00:00Z' };
  const result = mapPwceContextResponse({ ...wire, asOf: when, selected, observations: [earlier] }, { ...request, mode: 'asOf', asOf: when });
  assert.equal(result.items[0]?.value, false); assert.equal(result.history[0]?.value, true); assert.equal(result.queryMode, 'asOf'); assert.equal(result.asOf, when);
  assert.throws(() => mapPwceContextResponse({ ...wire, asOf: when, selected, observations: [] }, { ...request, mode: 'asOf', asOf: '2026-09-14T00:00:00Z' }), error('scope_mismatch'));
  assert.throws(() => mapPwceContextResponse({ ...wire, asOf: when, selected, knowledgeState: 'conflicted', observations: [] }, { ...request, mode: 'asOf', asOf: when }), error('invalid_response'));
});

test('malformed qualification, pagination and item or byte overflow cannot silently drop evidence', () => {
  for (const value of [{ ...wire, basis: 'guessed' }, { ...wire, eventTime: 'yesterday' }, { ...wire, eventTime: '2026-02-30T00:00:00Z' }, { ...wire, eventTime: '2026-09-15T00:00:00' }, { ...wire, confidence: 2 }, { ...wire, knowledgeState: 'conflicted', contradictions: [] }, { ...wire, invalidationCursor: 'broken' }, { ...wire, mediaRefs: ['unselected-media'] }]) {
    assert.throws(() => mapPwceContextResponse(value, { ...request, mode: 'current' }), error('invalid_response'));
  }
  const missingValue = { ...wire } as Record<string, unknown>; delete missingValue.value;
  assert.throws(() => mapPwceContextResponse(missingValue, { ...request, mode: 'current' }), error('invalid_response'));
  assert.throws(() => mapPwceContextResponse(wire, { ...request, mode: 'current', maxBytes: Buffer.byteLength(JSON.stringify(wire)) }), error('limit_exceeded'));
  assert.throws(() => mapPwceContextResponse({ ...wire, observations: [], hasMore: true }, { ...request, mode: 'history' }), error('invalid_response'));
  assert.throws(() => mapPwceContextResponse({ ...wire, revision: wire.sourceRevision, inputs: [wire, wire], sources: [] }, { ...request, mode: 'prepared', maxItems: 1 }), error('limit_exceeded'));
  assert.throws(() => mapPwceContextResponse({ ...wire, value: 'é'.repeat(131072) }, { ...request, mode: 'current' }), error('limit_exceeded'));
});

test('evidence mapping binds the exact requested reference and scope without claiming current state or verified integrity', () => {
  const integrity = { schemeId: 'sha256-jcs-v1', schemeVersion: '1.0.0', covers: 'envelope_without_integrity_value', value: 'synthetic-hash' };
  const record = { recordId: 'observation.fixture', recordKind: 'observation', sourceId: 'source.fixture', eventTime: when, recordedAt: when, integrity, payload: { siteRef: 'home.one', entityRef: request.subjectRef, property: 'state', value: false, quality: 'nominal', freshnessMs: 1000 } };
  const raw = { ...wire, status: 'known', evidence: record, integrity, transformationRefs: ['normalize.fixture'], dataClassification: 'private' };
  const scoped = { ...request, evidenceRef: record.recordId };
  const result = mapPwceEvidenceResponse(raw, scoped);
  assert.equal(result.evidenceRef, record.recordId); assert.equal(result.item?.value, false); assert.equal(result.item?.knowledgeState, 'unknown');
  assert.equal(result.integrityStatus, 'producerReported'); assert.equal(result.item?.sourceRevisionKind, 'evidenceIntegrity');
  assert.deepEqual(result.transformationRefs, ['normalize.fixture']); assert.equal(result.dataClassification, 'private');
  assert.throws(() => mapPwceEvidenceResponse(raw, { ...scoped, evidenceRef: 'other' }), error('scope_mismatch'));
  assert.throws(() => mapPwceEvidenceResponse({ ...raw, evidence: { ...record, payload: { ...record.payload, siteRef: 'home.two' } } }, scoped), error('scope_mismatch'));
  const missing = mapPwceEvidenceResponse({ ...wire, status: 'unknown' }, scoped); assert.equal(missing.item, undefined);
});

test('legacy typed projection helper snapshots nested values instead of sharing mutable records', () => {
  const input = { ...base, items: [{ itemRef: 'fixture', property: 'state', value: { samples: [1] }, knowledgeState: 'current' as const, basis: 'observed' as const, sourceRevision: '7', evidenceRefs: [], limitations: [] }] };
  const result = mapPwceSlice(input); input.items[0]!.value.samples.push(2);
  assert.deepEqual(result.items[0]?.value, { samples: [1] });
});

import {readFileSync} from "node:fs";
test("the actual published mapping fixture preserves modes, provenance and distinct knowledge states",()=>{
  const fixture=JSON.parse(readFileSync(new URL("../../contracts/test/fixtures/pwce-mapping.v1.json",import.meta.url),"utf8"));
  assert.equal(fixture.fixtureSetId,"lifestream.pwce.mapping");
  assert.equal(fixture.cases.length,13);
  for(const {mode,response,asOf,expected} of fixture.cases){
    const binding={...fixture.binding,mode,asOf,...(["prepared","search"].includes(mode)?{}:{subjectRef:fixture.subjectRef,property:fixture.property})};
    const read=()=>mapPwceContextResponse({...fixture.wire,...response},binding);
    if(["scope_mismatch","invalid_response"].includes(expected)){
      assert.throws(read,error(expected));
      continue;
    }
    const slice=read();
    assert.equal(slice.authorityContextRef,binding.authorityContextRef);
    assert.equal(slice.sourceRevision,fixture.wire.sourceRevision);
    assert.equal(slice.queryMode,mode);
    if(expected==="historical"){
      assert.equal(slice.items.length,0);
      assert.equal(slice.history[0]?.value,false);
      assert.equal(slice.nextCursor,"page.one");
    }else if(expected==="catalog"){
      assert.equal(slice.items.length,0);
      assert.equal(slice.matches[0]?.subjectRef,fixture.subjectRef);
    }else{
      const item=slice.items[0]!;
      assert.equal(item.knowledgeState,expected);
      if(expected==="current"){
        assert.equal(item.value,false);
        assert.deepEqual(item.evidenceRefs,["record.fixture"]);
      }else if(expected==="conflicted")assert.deepEqual(item.contradictions?.map(c=>c.value),[false,true]);
      else assert.equal(Object.hasOwn(item,"value"),false);
    }
  }
});

test('summary and evidence detail levels and declared confidence meanings survive the mapping',()=>{
  const input={...wire,confidence:0.88,unit:'percent',detail:'evidence'};
  const scoped={...request,mode:'current' as const,detail:'evidence' as const};
  const result=mapPwceContextResponse(input,scoped);
  assert.equal(result.detail,'evidence');
  assert.equal(result.items[0]?.unit,'percent');
  assert.equal(Object.hasOwn(result.items[0]!,'confidence'),false);
  const declared={...scoped,confidenceMeaning:'confidence in fixture state classification'};
  const item=mapPwceContextResponse(input,declared).items[0]!;
  assert.equal(item.confidence,0.88);
  assert.equal(item.confidenceMeaning,declared.confidenceMeaning);
  for(const detail of [null,'full','summary',undefined]){
    assert.throws(()=>mapPwceContextResponse({...input,detail},scoped));
  }
  assert.throws(()=>mapPwceContextResponse({...input,confidenceMeaning:'unrelated'},declared));
});

test('an out-of-order, repeated or out-of-range history item cannot masquerade as the requested page',()=>{
  const earlier='2026-09-14T23:59:59Z',later='2026-09-15T00:00:01Z';
  const first={observationRef:'o1',value:false,eventTime:earlier,recordedAt:when,sourceRef:'source.fixture'};
  const last={...first,observationRef:'o2',eventTime:when};
  const read={...request,mode:'history' as const,from:earlier,to:when};
  assert.equal(mapPwceContextResponse({...wire,observations:[first,last]},read).history.length,2);
  for(const observations of [[last,first],[first,first],[{...first,eventTime:later}],[{...first,eventTime:null}]]){
    assert.throws(()=>mapPwceContextResponse({...wire,observations},read));
  }
  assert.throws(()=>mapPwceContextResponse({...wire,observations:[first],hasMore:false,nextCursor:'extra'},read));
  const future={...first,eventTime:later,observationRef:'observation.fixture'};
  assert.throws(()=>mapPwceContextResponse({...wire,asOf:when,eventTime:later,selected:future,observations:[first]},{
    ...request,mode:'asOf',asOf:when
  }));
});

test('multi-site current requires each requested subject exactly once and no unsupported mode',()=>{
  const a=wire,b={...wire,siteRef:'home.two',entityRef:'home.two::sensor.flag'};
  const base={...wire,siteRef:undefined,entityRef:undefined,siteRefs:['home.one','home.two']};
  const read={...request,siteRefs:base.siteRefs,subjectsBySite:{'home.one':a.entityRef,'home.two':b.entityRef},mode:'current' as const};
  for(const items of [[a],[a,a],[],[b,b,a]])assert.throws(()=>mapPwceContextResponse({...base,items},read));
  assert.throws(()=>mapPwceContextResponse({...base,items:[a,b]},{...read,mode:'explain'}));
  assert.throws(()=>mapPwceContextResponse({...base,observations:[]},{...read,mode:'history'}));
});

import {mapPwceObjectReferences,mapPwceItemSighting} from '../src/context/pwce-mapping.ts';
const future=new Date(Date.parse(when)+5000).toISOString();
const linked={profileId:'pwce-object-assistance.v1',profileVersion:'1.0.1',worldRef:'world',siteRef:'home.one',
 authorityExpiresAt:future,now:Date.parse(when),ownerBinding:'d'.repeat(64),recipientRef:'local',purpose:'identification'};
const guid='ff111111-1111-4111-8111-111111111111';
const frame={mediaRef:'pwce:frame:'+guid,sourceRef:'camera',spaceRef:'room',siteRef:linked.siteRef,
 purpose:linked.purpose,ownerBinding:linked.ownerBinding,acquiredAt:when,expiresAt:future,integrity:'4'.repeat(64),
 use:{recipientRef:'local',classification:'private',retention:'ephemeral'},limitations:['fixture']};

test('negotiated opaque references remain separate from ordinary world context',()=>{
 const selected=mapPwceObjectReferences({mediaRefs:[frame]},linked);
 assert.deepEqual(selected.mediaRefs,[{mediaRef:frame.mediaRef,sourceRef:'camera',spaceRef:'room',
  siteRef:'home.one',purpose:'identification',expiresAt:future}]);
 assert.doesNotMatch(JSON.stringify(selected),/ownerBinding|integrity|recipient|authorityContext/);
 for(const altered of [{...frame,ownerBinding:'a'.repeat(64)},{...frame,siteRef:'home.two'},{...frame,purpose:'enrollment'},
   {...frame,mediaRef:'file:///secret'},{...frame,rawMedia:'unexpected'},{...frame,expiresAt:when},
   {...frame,use:{...frame.use,recipientRef:'other'}}])
  assert.throws(()=>mapPwceObjectReferences({mediaRefs:[altered]},linked));
 assert.throws(()=>mapPwceObjectReferences({mediaRefs:[frame]},{...linked,profileVersion:'1.0.0'}));
 assert.throws(()=>mapPwceContextResponse({...wire,mediaRefs:[frame]},{...request,mode:'current'}));
 assert.throws(()=>mapPwceSlice({...base,items:[],mediaRefs:[frame]} as any));
});

test('only the original live selector can supply a watch hint',()=>{
 const watch={watchRef:'pwce:watch:'+guid,state:'active',expiresAt:future,purpose:'currentReading',
  remainingEvents:2,selectorRevision:'3'.repeat(64),ownerBinding:linked.ownerBinding};
 const expectation={...linked,purpose:watch.purpose,selectorRevision:watch.selectorRevision};
 const accepted=mapPwceObjectReferences({watchRefs:[watch]},expectation);
 assert.equal(accepted.watchRefs[0]!.watchRef,watch.watchRef);
 for(const patch of [{selectorRevision:'b'.repeat(64)},{remainingEvents:0},{state:'released'},{expiresAt:when},{token:'no'}])
  assert.throws(()=>mapPwceObjectReferences({watchRefs:[{...watch,...patch}]},expectation));
});

test('stored object replies preserve occurrence and refuse current wording for a stale or contradictory sighting',()=>{
 const seen={siteRef:'home.one',spaceRef:'shop',sourceRef:'camera',evidenceRef:'observation:1',
   occurredAt:new Date(Date.parse(when)-1000).toISOString(),recordedAt:when,basis:'observed',uncertainty:'reported'};
 const item={siteRef:seen.siteRef,itemRef:'pwce:item:'+guid,revision:1,state:'current',evaluatedAt:when,
   validUntil:future,sightings:[seen],limitations:[]};
 const expect={...linked,itemRef:item.itemRef,maxAgeMs:2000};
 const good=mapPwceItemSighting(item,expect);
 assert.equal(good.state,'current');assert.equal(good.validUntil,new Date(Date.parse(when)+1000).toISOString());
 assert.equal(good.sightings[0]!.occurredAt,seen.occurredAt);
 const stale=mapPwceItemSighting(item,{...expect,maxAgeMs:800});
 assert.equal(stale.state,'lastKnown');assert.match(stale.description,/last seen/i);
 const conflict=mapPwceItemSighting({...item,state:'conflicted',sightings:[
   {...seen,uncertainty:'conflicting'},{...seen,spaceRef:'hall',evidenceRef:'observation:2',uncertainty:'conflicting'}]},expect);
 assert.equal(conflict.state,'conflicted');assert.ok(conflict.description.includes('hall')&&conflict.description.includes('shop'));
 for(const patch of [{siteRef:'foreign'},{validUntil:when},{state:'unavailable'},
  {sightings:[{...seen,occurredAt:future}]},{sightings:[{...seen,token:'secret'}]}])
   assert.throws(()=>mapPwceItemSighting({...item,...patch},expect));
});
