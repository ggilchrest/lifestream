// Narrow fake-DOM operations used by the installed conversation reminder wall.
// These fixtures still exercise the actual Room/History owners. No product
// privacy logic is stubbed, and dataset changes really deliver observations.
const observers=new WeakMap();
const datasetAttribute=key=>`data-${key.replace(/[A-Z]/g,c=>`-${c.toLowerCase()}`)}`;
function notify(target,attributeName){
 for(const observer of observers.get(target)??[])observer.changed(target,attributeName);
}
export function observedDataset(element){
 return new Proxy({}, {
  set(target,key,value){const result=Reflect.set(target,key,value);if(result&&typeof key==='string')notify(element,datasetAttribute(key));return result;},
  deleteProperty(target,key){const existed=Object.hasOwn(target,key),result=Reflect.deleteProperty(target,key);if(existed&&result&&typeof key==='string')notify(element,datasetAttribute(key));return result;}
 });
}
export class FixtureMutationObserver{
 #callback;#targets=new Map();#pending=[];#scheduled=false;
 constructor(callback){this.#callback=callback;}
 observe(target,options){this.#targets.set(target,options);let set=observers.get(target);if(!set)observers.set(target,set=new Set());set.add(this);}
 changed(target,attributeName){
  const options=this.#targets.get(target);if(!options?.attributes||options.attributeFilter&&!options.attributeFilter.includes(attributeName))return;
  this.#pending.push({type:'attributes',target,attributeName});
  if(!this.#scheduled){this.#scheduled=true;queueMicrotask(()=>{this.#scheduled=false;const records=this.takeRecords();if(records.length)this.#callback(records,this);});}
 }
 takeRecords(){return this.#pending.splice(0);}
 disconnect(){for(const target of this.#targets.keys())observers.get(target)?.delete(this);this.#targets.clear();this.#pending.length=0;}
}
export function beforeFixtureNodes(reference,nodes){
 const parent=reference.parentNode;if(!parent)return;
 for(const node of nodes){if(node===reference)continue;node.remove?.();node.parentNode=parent;parent.children.splice(parent.children.indexOf(reference),0,node);}
}
