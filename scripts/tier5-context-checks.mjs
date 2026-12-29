import {randomUUID} from 'node:crypto';
import {PwceScopedCache} from '../packages/providers-pwce/src/cache.ts';
import {mapPwceContextResponse} from '../packages/runtime/src/context/pwce-mapping.ts';

export async function contextCheck({op,name},s,a){
  const {session,client,binding,fixture,send}=s;
  const [siteRef,other]=fixture.siteRefs;
  const when=ms=>new Date(Date.parse(fixture.epoch)+ms).toISOString();
  const selector={externalEntityId:'sensor.sample',property:'state'};
  const current={...selector,mode:'current',maxAgeMs:30000,allowStale:false};
  const history={...selector,externalEntityId:'sensor.history',mode:'history',from:when(-20000),to:when(-5000),limit:2};
  const page=(afterCursor='0')=>send('events.subscribe',{siteRef,afterCursor,limit:100});
  const stream=(afterCursor,extra={})=>client.subscribeInvalidations(binding.authorityContextRef,siteRef,
    {scope:{...fixture.identity,worldRef:binding.worldRef,executionEnvironmentRef:binding.executionEnvironmentRef,
      correlationId:randomUUID(),requestId:randomUUID()},afterCursor,...extra});
  switch(name){
    case 'context.getPreparedInputs/prepared':{
      const read=await session.getPreparedInputs();
      a.ok(read.isCurrent());
      a.deepEqual(read.value.siteRefs,[siteRef]);
      a.equal(read.value.authorityContextRef,binding.authorityContextRef);
      a.ok(read.value.items.length>=4&&read.value.items.every(item=>item.siteRef===siteRef));
      a.equal(read.value.items.find(x=>x.subjectRef===siteRef+'::person.fixture').value,'shop');
      return 'bounded-personal-scope';
    }
    case 'context.getPreparedInputs/withdraw':{
      // A fresh read rather than a still-valid cached prepared view.
      const forced=s.sessionFor(binding);
      try{await a.rejects(forced.getPreparedInputs(),{code:'authority_context_invalidated'});a.equal(forced.status().entries,0);}
      finally{forced.close();}
      return 'withheld-after-revocation';
    }
    case 'context.query/current':{
      for(const detail of ['summary','standard','evidence']){
        const result=await session.queryContext({...current,detail,maxBytes:16384});
        a.equal(result.value.items[0].value,false);
        a.equal(result.value.items[0].freshnessState,'current');
        a.equal(result.value.detail,detail);a.ok(result.isCurrent());
      }
      await a.rejects(session.queryContext({...current,maxBytes:256}),{code:'limit_exceeded'});
      for(const bad of [{...current,maxAgeMs:2592000001},{...current,maxAgeMs:-1},
        {...current,maxBytes:262145},{...current,maxBytes:255},{...current,limit:101},{...current,limit:0},
        {mode:'search',text:'s'.repeat(257)},{...history,cursor:'z'.repeat(513)},
        {...history,from:'2027-02-29T08:00:00Z'},{...history,to:'2027-01-07T11:00:00'},
        {...history,to:when(-25000)},{...history,detail:'raw'}])
        await a.rejects(session.queryContext(bad),{code:'invalid_cache_input'});
      const b=await s.acquire([siteRef,other]),first=s.sessionFor(b),second=s.sessionFor({...b,siteRef:other});
      try{
        const result=await first.queryCurrentAcrossSites([second],current);
        a.deepEqual(result.value.items.map(row=>[row.siteRef,row.value]),[[siteRef,false],[other,true]]);
        second.close();a.equal(result.isCurrent(),false);
      }finally{first.close();second.close();}
      return 'qualified-site-and-value';
    }
    case 'context.query/history':{
      const first=(await session.queryContext(history)).value;
      a.deepEqual(first.history.map(x=>x.value),[0,1]);a.ok(first.nextCursor);
      const next=(await session.queryContext({...history,cursor:first.nextCursor})).value;
      a.deepEqual(next.history.map(x=>x.value),[2]);a.equal(next.hasMore,false);
      a.equal(first.sourceRevision,next.sourceRevision);
      await a.rejects(session.queryContext({...history,property:'other',cursor:first.nextCursor}),{code:'invalid_request'});
      return 'ordered-inclusive-history';
    }
    case 'context.query/as-of':{
      const result=await session.queryContext({...selector,mode:'asOf',externalEntityId:'sensor.history',asOf:when(-7000),limit:1});
      a.equal(result.value.asOf,when(-7000));a.equal(result.value.items[0].value,1);
      a.equal(result.value.history[0].value,0);
      return 'historical-instant';
    }
    case 'context.query/explain':
    case 'context.query/conflict':{
      const explain=name.endsWith('/explain');
      const item=(await session.queryContext({...current,mode:explain?'explain':'current',
        externalEntityId:'sensor.conflict',detail:'evidence'})).value.items[0];
      a.equal(item.knowledgeState,'conflicted');a.equal(item.evidenceRefs.length,2);
      a.equal(item.contradictions.length,2);
      a.deepEqual(new Set(item.contradictions.map(x=>x.value)),new Set([true,false]));
      return explain?'evidence-and-contradictions':'conflicted-not-current';
    }
    case 'context.query/search':{
      const result=(await session.queryContext({mode:'search',text:'SENSOR.',limit:2})).value;
      a.equal(result.matches.length,2);a.equal(result.items.length,0);a.ok(result.limitations.length);
      a.ok(result.matches.every(x=>x.siteRef===siteRef));
      const missing=(await session.queryContext({mode:'search',text:'absent'})).value;
      a.equal(missing.matches.length,0);a.equal(missing.knowledgeState,'unknown');
      return 'limited-catalog';
    }
    case 'context.query/stale-page':{
      if(op==='prepare'){
        s.cursor=(await session.queryContext(history)).value.nextCursor;
        a.ok(s.cursor);return {};
      }
      a.ok(s.cursor);
      await a.rejects(session.queryContext({...history,cursor:s.cursor}),{code:'cursor_stale'});
      const fresh=await session.queryContext(history);
      a.ok(fresh.isCurrent());a.ok(fresh.value.nextCursor!==s.cursor);
      return 'restart-required';
    }
    case 'context.query/outside':{
      await a.rejects(send('context.query',{siteRef:other,...current}),{code:'scope_denied'});
      const real=await send('context.query',{siteRef,...current});
      a.throws(()=>mapPwceContextResponse({...real,siteRef:other},{...binding,siteRefs:[siteRef],requestId:real.requestId,
        correlationId:real.correlationId,mode:'current',subjectRef:real.entityRef,property:real.property}),{code:'scope_mismatch'});
      return 'denied-site';
    }
    case 'evidence.get/basis':{
      const row=(await session.queryContext(current)).value.items[0];
      const evidence=await session.getEvidence(row.evidenceRefs[0]);
      a.ok(evidence.isCurrent());a.equal(evidence.value.evidenceRef,row.evidenceRefs[0]);
      a.equal(evidence.value.item.value,false);a.equal(evidence.value.item.eventTime,row.eventTime);
      return 'exact-observation';
    }
    case 'evidence.get/outside':{
      const foreign=await s.acquire([other]);
      const ref=(await send('context.query',{siteRef:other,...current},foreign)).evidenceRefs[0];
      await a.rejects(session.getEvidence(ref),{code:'scope_denied'});
      await s.renew();
      s.before=(await page()).nextCursor;
      return 'withheld-evidence';
    }
    case 'events.subscribe/join':{
      if(op==='prepare'){
        s.streamController=new AbortController();
        s.stream=stream(s.before,{signal:s.streamController.signal});
        s.replay=(await s.stream.next()).value;
        a.equal(s.replay.event,'context.invalidated');
        return {};
      }
      try{
        const live=(await s.stream.next()).value;
        a.equal(live.event,'context.invalidated');
        a.ok(Number(live.id)>Number(s.replay.id));
        const repeated=await page(s.before);
        a.deepEqual(repeated.events.map(x=>x.eventId),[s.replay,live].map(frame=>JSON.parse(frame.data).eventId));
        a.ok(!JSON.stringify(repeated.events).includes(other));
        s.last=live;
        return 'replay-to-live';
      }finally{s.streamController.abort();await s.stream.return();}
    }
    case 'events.subscribe/duplicate':{
      const test=new PwceScopedCache(binding,{isCurrent:()=>true});
      const repeated=(await page(s.before)).events.at(-1);
      a.equal(test.accept(s.last),'invalidated');
      a.equal(test.accept({...s.last,data:JSON.stringify(repeated)}),'duplicate');
      a.equal(test.accept({...s.last,data:JSON.stringify({...repeated,reason:'changed'})}),'resync');
      test.close();return 'no-duplicate-delivery';
    }
    case 'events.subscribe/invalid':{
      await a.rejects(page('-1'),{code:'invalid_request'});
      const future=stream('9007199254740991');
      try{
        const frame=(await future.next()).value;
        a.equal(frame.event,'resync.required');a.equal(JSON.parse(frame.data).reason,'cursor_ahead');
      }finally{await future.return();}
      return 'resync-required';
    }
    case 'events.subscribe/disconnect':{
      if(op==='prepare'){
        s.lease=await session.getPreparedInputs();
        const ready=Promise.withResolvers();
        s.subscription=session.subscribeInvalidations(undefined,ready.resolve);
        s.ending=s.subscription.next().then(()=>true,()=>false);
        await Promise.race([ready.promise,s.ending.then(()=>{throw Error('Stream closed before connection');})]);
        return {};
      }
      await s.ending;
      a.equal(s.lease.isCurrent(),false);a.ok(session.status().refreshRequired);
      a.ok((await session.getPreparedInputs()).isCurrent());
      return 'retired-cache';
    }
    default:throw Error('Unknown check');
  }
}
