// Local-only capability projection from the committed, visible renderer.
// Renderer ownership is authoritative; never infer support from catalog fields
// or inspect private pose/mouth/star implementation details in the controller.
export const amplitudeCueSet='lifestream-pcm-amplitude/1';
export const amplitudeAnalysisRevision='rms-20ms-q4/1';
const amplitudeClasses=Object.freeze(['rest','low','medium','high']);

export function acknowledgmentMapping(renderer,{visible,privateAllowed,selectedId,loading=false}={}){
 try{
  if(!visible||!privateAllowed||loading||renderer?.disposed||renderer?.contextLost||renderer?.preparingAppearance||!renderer?.current||renderer.current.released||!selectedId||renderer.currentItem?.id!==selectedId||typeof renderer.acknowledgmentMapping!=='function'||typeof renderer.acceptsAcknowledgmentTrack!=='function')return null;
  const advertised=renderer.acknowledgmentMapping();
  if(!advertised||typeof advertised!=='object'||Array.isArray(advertised))return null;
  const mapping=Object.create(null);
  for(const [cueSet,classes] of Object.entries(advertised)){
   if(!cueSet||cueSet.length>128||!Array.isArray(classes)||!classes.length||classes.length>32||classes.some(cue=>typeof cue!=='string'||!cue||cue.length>128)||new Set(classes).size!==classes.length)continue;
   if(cueSet.startsWith('lifestream-pcm-amplitude/')){
    if(cueSet!==amplitudeCueSet||classes.length!==amplitudeClasses.length||!amplitudeClasses.every((cue,i)=>classes[i]===cue))continue;
   }
   mapping[cueSet]=[...classes];
  }
  return Object.keys(mapping).length?{acknowledgmentMouthMapping:mapping,...(mapping[amplitudeCueSet]?{acknowledgmentAmplitudeRevision:amplitudeAnalysisRevision}:{})}:null;
 }catch{return null;}
}
