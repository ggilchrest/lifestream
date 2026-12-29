import {installIncidentReview as install} from '/control/incidents.js';

// Use the daily owner's effective-user transport for every private read,
// including binary downloads. No independent session or authority is created.
export function installIncidentReview(options){
 return install({...options,
  readMedia:(path,init)=>options.api(path,{...init,responseType:'blob',cache:'no-store'}),
  onRoute:()=>options.embedded?options.embedded.current():['#conversation','#outcomes'].includes(location.hash)
 });
}
