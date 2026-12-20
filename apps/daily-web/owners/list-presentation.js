// Only the host's explicit fallback metadata can replace assistant text.
// Ordinary model prose and older/unrecognized protocol payloads are untouched.
export function listPresentation(value,text){
 if(typeof value?.intro!=='string'||value.intro.length>512||typeof value.fallbackText!=='string'||!value.fallbackText||typeof text!=='string'||!text.endsWith(value.fallbackText))return null;
 return {intro:value.intro,fallbackText:value.fallbackText};
}
export function listDisplayText(text,presentation,phase){
 const p=listPresentation(presentation,text);
 if(!p||phase==='fallback')return text;
 const prose=text.slice(0,-p.fallbackText.length);
 if(phase==='pending'||!p.intro)return prose;
 return prose+(prose&&!/\s$/.test(prose)?'\n\n':'')+p.intro;
}
