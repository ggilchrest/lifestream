import {randomUUID} from 'node:crypto';
import {readPwceHealth} from '../packages/providers-pwce/src/health.ts';
import {PwceTraceQueue} from '../packages/providers-pwce/src/trace.ts';
import {PwceConditionClient} from '../packages/providers-pwce/src/conditions.ts';

export async function traceAndHealth({name},s,a){
  const {binding,client,fixture,acquire,send}=s;
  const health=b=>readPwceHealth(client,{...b,siteRefs:[b.siteRef]},()=>true);
  const event=()=>({correlationId:randomUUID(),classification:'operational',version:'1.0.0',
    reason:'ok',outcome:'completed',durationMs:1,sessionRef:randomUUID()});
  switch(name){
    case 'trace.publish/bounded':{
      const trace=s.trace=new PwceTraceQueue(client,binding,()=>true,{qualification:true});
      const first=event();
      a.ok(trace.offer(first));a.ok(trace.offer(event()));
      await trace.flush();
      a.equal(trace.stats().accepted,2);a.equal(trace.stats().dropped,0);
      return {observed:'correlated-count',correlationId:first.correlationId};
    }
    case 'trace.publish/many':
    case 'trace.publish/large':{
      const many=name.endsWith('/many');
      const events=many?Array.from({length:101},event):[{syntheticPadding:'0'.repeat(65536)}];
      await a.rejects(send('trace.publish',{traceNamespace:'lifestream.qualification',events}),{code:'invalid_request'});
      return many?'over-count-rejected':'over-bytes-rejected';
    }
    case 'trace.publish/shape':{
      const before=s.trace.stats();
      a.equal(s.trace.offer({...event(),prompt:'untrusted synthetic text'}),false);
      await s.trace.flush();
      a.equal(s.trace.stats().dropped,before.dropped+1);
      a.equal(s.trace.stats().accepted,before.accepted);
      return 'unknown-fields-withheld';
    }
    case 'health.get/scoped':{
      const read=await health(binding);
      a.equal(read.sourceCount,2);a.equal(read.unavailableSourceCount,0);
      a.ok(read.sources.every(x=>x.siteRef===binding.siteRef));
      a.deepEqual(new Set(read.sources.map(x=>x.sourceRef)),new Set(fixture.sourceRefs.slice(0,2)));
      return 'scoped-source-counts';
    }
    case 'health.get/missing':{
      const read=await health(await acquire([fixture.siteRefs[2]]));
      a.equal(read.sourceCount,0);a.equal(read.status,'missing');
      return 'unavailable-source';
    }
    case 'health.get/offline':
      await a.rejects(health(binding),{code:'unavailable'});
      return 'unavailable-transport';
    case 'health.get/optional':{
      const optional=new PwceConditionClient({baseUrl:s.url,token:s.token,siteRef:binding.siteRef,worldRef:binding.worldRef,replay:true});
      await a.rejects(optional.snapshot(fixture.identity,()=>true),{code:'conditions_not_configured'});
      a.equal((await health(binding)).status,'healthy');
      return 'unnegotiated-profile';
    }
    default:throw Error('Unsupported case');
  }
}
