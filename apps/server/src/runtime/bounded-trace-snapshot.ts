import {types} from 'node:util';

// Only a detached, bounded plain-data copy; the trace owners validate provenance.
export function boundedTraceSnapshot<T>(value:unknown):T|null {
  let nodes=0;const seen=new Set<object>();
  const copy=(v:unknown,depth=0):unknown=>{
    if(++nodes>4096||depth>16)throw Error('bound');
    if(v===null||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v))return v;
    if(typeof v==='string'&&Buffer.byteLength(v)<=8192)return v;
    if(!v||typeof v!=='object'||types.isProxy(v)||seen.has(v))throw Error('plain');
    const array=Array.isArray(v);if(Object.getPrototypeOf(v)!==(array?Array.prototype:Object.prototype))throw Error('prototype');seen.add(v);
    const out:Record<string,unknown>|unknown[]=array?[]:{};
    for(const key of Reflect.ownKeys(v)){if(array&&key==='length')continue;if(typeof key!=='string')throw Error('key');const descriptor=Object.getOwnPropertyDescriptor(v,key)!;if(!descriptor.enumerable||!Object.hasOwn(descriptor,'value'))throw Error('accessor');Object.defineProperty(out,key,{value:copy(descriptor.value,depth+1),enumerable:true,writable:true,configurable:true});}
    seen.delete(v);return out;
  };
  try{const result=copy(value);if(Buffer.byteLength(JSON.stringify(result))>32768)return null;return result as T;}catch{return null;}
}

export function freezeTrace<T>(value:T):T{if(value&&typeof value==='object'){for(const child of Object.values(value))freezeTrace(child);Object.freeze(value);}return value;}
