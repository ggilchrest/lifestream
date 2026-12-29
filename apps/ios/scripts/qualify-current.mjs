// Frozen release tests can require a named historical host or a signed-off
// producer snapshot. Only an explicitly selected current-checkout run omits
// these. The unrestricted and direct test commands keep their original gates.
import test from 'node:test';

export function retainedTest(input,name,options,body){
 return test(name,{
  ...options,
  ...(process.env.LIFESTREAM_CURRENT_PHONE_ONLY==='1'?{
   skip:'Retained release qualification excluded by test:current. Requires '+input
  }:{})
 },body);
}
