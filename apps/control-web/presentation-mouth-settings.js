// Playback-only presentation preference (per principal, not per appearance package).
export const defaultMouthSettings=Object.freeze({maxOpen:0.65,attackMs:75,releaseMs:135});
export const mouthSettingsRanges=Object.freeze({maxOpen:Object.freeze([0,1]),attackMs:Object.freeze([10,250]),releaseMs:Object.freeze([20,500])});
export function validMouthSettings(value){return !!value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===3&&Object.entries(mouthSettingsRanges).every(([key,[min,max]])=>typeof value[key]==='number'&&Number.isFinite(value[key])&&value[key]>=min&&value[key]<=max);}
export function normalizeMouthSettings(value){return validMouthSettings(value)?Object.freeze({...value}):defaultMouthSettings;}
