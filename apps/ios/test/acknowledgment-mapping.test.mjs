import test from 'node:test';
import assert from 'node:assert/strict';
import {acknowledgmentMapping,amplitudeCueSet,amplitudeAnalysisRevision} from '../web/acknowledgment-mapping.js';

const visible={visible:true,privateAllowed:true,selectedId:'detailed'};
const classes=['rest','low','medium','high'];
function renderer(mapping){
 return {current:{},currentItem:{id:'detailed'},acknowledgmentMapping:()=>mapping,acceptsAcknowledgmentTrack:()=>true};
}
test('the renderer-owned mapping preserves phonemes and explicitly versions amplitude',()=>{
 const r=renderer({'phoneme/1':['aa','rest'],[amplitudeCueSet]:classes});
 const m=acknowledgmentMapping(r,visible);
 assert.deepEqual({...m.acknowledgmentMouthMapping},{'phoneme/1':['aa','rest'],[amplitudeCueSet]:classes});
 assert.equal(m.acknowledgmentAmplitudeRevision,amplitudeAnalysisRevision);
 assert.equal(acknowledgmentMapping(renderer({'phoneme/1':['aa']}),visible).acknowledgmentAmplitudeRevision,undefined);
 assert.notEqual(m.acknowledgmentMouthMapping[amplitudeCueSet],classes,'copy the renderer projection');
});
test('renderer fallback, loss or optional API absence never infers capability from internals',()=>{
 const r=renderer(undefined);
 r.current={manifest:{capabilities:{lipSync:'amplitude'}},mouthAction:{},mouthMixer:{},speechMotion:{cueSet:'phoneme/1',poses:new Map([['rest',{}]])}};
 assert.equal(acknowledgmentMapping(r,visible),null);
 r.acknowledgmentMapping=()=>({[amplitudeCueSet]:classes});
 delete r.acceptsAcknowledgmentTrack;assert.equal(acknowledgmentMapping(r,visible),null);
 r.acceptsAcknowledgmentTrack=()=>true;assert.equal(acknowledgmentMapping(r,visible).acknowledgmentAmplitudeRevision,amplitudeAnalysisRevision);
 r.acknowledgmentMapping=()=>{throw Error('renderer unavailable')};assert.equal(acknowledgmentMapping(r,visible),null);
});
test('hidden, unauthorized, stale selection, lost context, and invalid mappings fail closed',()=>{
 const r=renderer({[amplitudeCueSet]:classes});
 for(const scope of [{...visible,visible:false},{...visible,privateAllowed:false},{...visible,selectedId:'other'},{...visible,loading:true}])assert.equal(acknowledgmentMapping(r,scope),null);
 r.contextLost=true;assert.equal(acknowledgmentMapping(r,visible),null);r.contextLost=false;
 r.current.released=true;assert.equal(acknowledgmentMapping(r,visible),null);r.current.released=false;
 for(const map of [{'lifestream-pcm-amplitude/2':['high']},{[amplitudeCueSet]:['rest','high']},{[amplitudeCueSet]:['high','medium','low','rest']},{'phoneme/1':['aa','aa']},{'phoneme/1':[null]},['rest']])assert.equal(acknowledgmentMapping(renderer(map),visible),null);
});
