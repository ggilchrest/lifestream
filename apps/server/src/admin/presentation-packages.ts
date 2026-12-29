import {changeSharing, readSharing, type SharingOptions} from './presentation-sharing.ts';
import {captureTrustedRuntime,runtimeDescriptor,type TrustedPresentationRuntime} from './presentation-runtime-registry.ts';
import {validateWorldDeltaFields,validatePhysicsProfile,type WorldDeltaFields} from './presentation-world-delta.ts';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';
import type { Database } from '@lifestream/storage-sqlite';

export type PresentationManifest = {
  schemaVersion: '1.0.0' | '1.1.0' | '1.2.0' | '1.3.0' | '1.4.0' | '1.5.0'; id: string; version: string; label: string; renderer: 'three-glb.v1';
  model: string; resources: { path: string; sha256: string; bytes: number; mime: string }[];
  framing: { distance: number; targetHeight: number; yaw?: number; motionAnchor?: string }; animations: { idle?: string; listening?: string; preparing?: string; speaking?: string; interrupted?: string; working?: string; waiting?: string; failure?: string; mouthAmplitude?: string };
  animationLibrary?: {clip: string; label: string; group?: string; blendMode?: 'normal' | 'additive'}[];
  replaces?: string[];
  transitionSeconds?: number;
  face?: { gaze?: { nodes: {node:string;yawAxis:number[];pitchAxis:number[]}[];yawLimit:number;pitchLimit:number };blink?: {clip:string;periodSeconds:number;durationSeconds:number} };
  mouth?: { node: string; morph: string; gain: number };
  speech?: {cueSet:string;poses:Record<string,string>;transitionSeconds?:number};
  capabilities: { lipSync: 'none' | 'amplitude'; facialAnimation: boolean };
  fallback: 'neutral';
} & Partial<WorldDeltaFields>;
const identifier = /^[a-z0-9][a-z0-9._-]{0,63}$/u;
const assetPath = /^[A-Za-z0-9_-][A-Za-z0-9_./-]{0,239}\.(?:gltf|glb|bin|png|jpg|jpeg|webp)$/u;
const mimes = new Set(['model/gltf+json', 'model/gltf-binary', 'application/octet-stream', 'image/png', 'image/jpeg', 'image/webp']);
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid presentation data');
  return value as Record<string, unknown>;
}
function keys(value: Record<string, unknown>, allowed: string[]): void {
  if (Object.keys(value).some(key => !allowed.includes(key))) throw new Error('Unsupported presentation field');
}
function short(value: unknown, max = 128): value is string { return typeof value === 'string' && value.length > 0 && value.length <= max && !/[\u0000-\u001f<>]/u.test(value); }
export function validatePresentation(value: unknown): PresentationManifest {
  const m = object(value); keys(m, ['schemaVersion','id','version','label','renderer','model','resources','framing','animations','mouth','capabilities','fallback',...(['1.1.0','1.2.0','1.3.0','1.4.0','1.5.0'].includes(String(m.schemaVersion))?['transitionSeconds']:[]),...(['1.2.0','1.3.0','1.4.0','1.5.0'].includes(String(m.schemaVersion))?['face']:[]),...(['1.3.0','1.4.0','1.5.0'].includes(String(m.schemaVersion))?['speech']:[]),...(['1.4.0','1.5.0'].includes(String(m.schemaVersion))?['animationLibrary','replaces']:[]),...(m.schemaVersion==='1.5.0'?['sourceVariant','worldDelta','physics']:[])]);
  if (!['1.0.0','1.1.0','1.2.0','1.3.0','1.4.0','1.5.0'].includes(String(m.schemaVersion)) || !identifier.test(String(m.id)) || !short(m.version,32) || !short(m.label,80) || m.renderer !== 'three-glb.v1' || m.fallback !== 'neutral') throw new Error('Unsupported presentation manifest');
  if (!Array.isArray(m.resources) || !m.resources.length || m.resources.length > 256) throw new Error('Presentation resource bound exceeded');
  const paths = new Set<string>(); let total = 0;
  for (const resource of m.resources) {
    const r = object(resource); keys(r,['path','sha256','bytes','mime']);
    if (typeof r.path !== 'string' || !(assetPath.test(r.path)||m.schemaVersion==='1.5.0'&&/^[A-Za-z0-9_-][A-Za-z0-9_./-]{0,239}\.json$/u.test(r.path)) || r.path.split('/').some(part => !part || part === '.' || part === '..') || paths.has(r.path) || !/^[a-f0-9]{64}$/u.test(String(r.sha256)) || !Number.isSafeInteger(r.bytes) || Number(r.bytes) < 1 || Number(r.bytes) > 192 * 1024 * 1024 || !(mimes.has(String(r.mime))||m.schemaVersion==='1.5.0'&&r.mime==='application/json')) throw new Error('Invalid presentation resource');
    paths.add(r.path); total += Number(r.bytes);
  }
  if (total > 384 * 1024 * 1024 || typeof m.model !== 'string' || !paths.has(m.model) || !/\.(glb|gltf)$/u.test(m.model)) throw new Error('Presentation model or size is invalid');
  const frame = object(m.framing); keys(frame,['distance','targetHeight','yaw',...(['1.4.0','1.5.0'].includes(String(m.schemaVersion))?['motionAnchor']:[])]);
  if(frame.motionAnchor!==undefined&&!short(frame.motionAnchor))throw new Error('Invalid motion anchor');
  if(frame.yaw!==undefined&&(typeof frame.yaw!=='number'||!Number.isFinite(frame.yaw)||Math.abs(frame.yaw)>Math.PI))throw new Error('Invalid presentation orientation');
  if (typeof frame.distance !== 'number' || !Number.isFinite(frame.distance) || frame.distance < 0.5 || frame.distance > 4 || typeof frame.targetHeight !== 'number' || !Number.isFinite(frame.targetHeight) || frame.targetHeight < 0 || frame.targetHeight > 1) throw new Error('Invalid presentation framing');
  const animations = object(m.animations); keys(animations,['idle','listening','speaking','mouthAmplitude',...(['1.1.0','1.2.0','1.3.0','1.4.0','1.5.0'].includes(String(m.schemaVersion))?['preparing','interrupted','working','waiting','failure']:[])]);
  if (Object.values(animations).some(value => !short(value))) throw new Error('Invalid semantic animation mapping');
  if(m.transitionSeconds!==undefined&&(typeof m.transitionSeconds!=='number'||!Number.isFinite(m.transitionSeconds)||m.transitionSeconds<0||m.transitionSeconds>1))throw new Error('Invalid animation transition duration');
  if(m.animationLibrary!==undefined){
    if(!Array.isArray(m.animationLibrary)||m.animationLibrary.length>128)throw new Error('Invalid animation library bound');
    const names=new Set();for(const entry of m.animationLibrary){const clip=object(entry);keys(clip,['clip','label','group','blendMode']);if(!short(clip.clip)||!short(clip.label,80)||clip.group!==undefined&&!short(clip.group,40)||clip.blendMode!==undefined&&!['normal','additive'].includes(String(clip.blendMode))||names.has(clip.clip))throw new Error('Invalid animation library entry');names.add(clip.clip);}
  }
  if(m.replaces!==undefined&&(!Array.isArray(m.replaces)||m.replaces.length>16||m.replaces.some(hash=>typeof hash!=='string'||!/^[a-f0-9]{64}$/u.test(hash))||new Set(m.replaces).size!==m.replaces.length))throw new Error('Invalid presentation replacement digest');
  const capabilities = object(m.capabilities); keys(capabilities,['lipSync','facialAnimation']);
  if (!['none','amplitude'].includes(String(capabilities.lipSync)) || typeof capabilities.facialAnimation !== 'boolean') throw new Error('Invalid presentation capabilities');
  if (m.mouth !== undefined) { const mouth = object(m.mouth); keys(mouth,['node','morph','gain']); if (!short(mouth.node) || !short(mouth.morph) || typeof mouth.gain !== 'number' || !Number.isFinite(mouth.gain) || mouth.gain < 0 || mouth.gain > 4 || capabilities.lipSync !== 'amplitude') throw new Error('Invalid mouth mapping'); }
  if(m.speech!==undefined){
   const speech=object(m.speech);keys(speech,['cueSet','poses','transitionSeconds']);const poses=object(speech.poses);
   if(!short(speech.cueSet)||capabilities.lipSync!=='amplitude'||!m.mouth&&!animations.mouthAmplitude||!Object.keys(poses).length||Object.keys(poses).length>32||Object.entries(poses).some(([cue,clip])=>!/^[A-Za-z0-9_-]{1,32}$/.test(cue)||!short(clip)))throw Error('Invalid speech cue mapping');
   if(speech.transitionSeconds!==undefined&&(typeof speech.transitionSeconds!=='number'||!Number.isFinite(speech.transitionSeconds)||speech.transitionSeconds<0||speech.transitionSeconds>.1))throw Error('Invalid speech transition duration');
  }
  if(m.face!==undefined){
   const face=object(m.face);keys(face,['gaze','blink']);if(!Object.keys(face).length||capabilities.facialAnimation!==true)throw Error('Invalid facial motion mapping');
   if(face.gaze!==undefined){const gaze=object(face.gaze);keys(gaze,['nodes','yawLimit','pitchLimit']);if(!Array.isArray(gaze.nodes)||!gaze.nodes.length||gaze.nodes.length>4||typeof gaze.yawLimit!=='number'||!Number.isFinite(gaze.yawLimit)||gaze.yawLimit<=0||gaze.yawLimit>.35||typeof gaze.pitchLimit!=='number'||!Number.isFinite(gaze.pitchLimit)||gaze.pitchLimit<=0||gaze.pitchLimit>.25)throw Error('Invalid gaze bounds');const names=new Set();for(const target of gaze.nodes){const node=object(target);keys(node,['node','yawAxis','pitchAxis']);if(!short(node.node)||names.has(node.node))throw Error('Invalid gaze target');names.add(node.node);for(const axis of [node.yawAxis,node.pitchAxis])if(!Array.isArray(axis)||axis.length!==3||axis.some(n=>typeof n!=='number'||!Number.isFinite(n))||Math.abs(Math.hypot(...axis)-1)>.001)throw Error('Invalid gaze axis');if(Math.abs((node.yawAxis as number[]).reduce((n,v,i)=>n+v*(node.pitchAxis as number[])[i]!,0))>.01)throw Error('Invalid gaze axes');}}
   if(face.blink!==undefined){const blink=object(face.blink);keys(blink,['clip','periodSeconds','durationSeconds']);if(!short(blink.clip)||typeof blink.periodSeconds!=='number'||!Number.isFinite(blink.periodSeconds)||blink.periodSeconds<1||blink.periodSeconds>30||typeof blink.durationSeconds!=='number'||!Number.isFinite(blink.durationSeconds)||blink.durationSeconds<.08||blink.durationSeconds>1||blink.durationSeconds>=blink.periodSeconds)throw Error('Invalid blink bounds');}
  }
  if(m.schemaVersion==='1.5.0')validateWorldDeltaFields(m);
  return structuredClone(m) as PresentationManifest;
}

type PresentationOptions = {
  directory: string;
  ownerPrincipalId: string | (() => string | undefined);
  catalogOnly?: boolean;
  trustedRuntime?: TrustedPresentationRuntime;
  sharing?: SharingOptions;
};

/** Only allow curated data packages. No plugin code, URLs, source archives or browser filesystem paths. */
export class PresentationPackages {
  private packages = new Map<string, { manifest: PresentationManifest; digest: string; directory: string }>();
  readonly failures: string[] = [];
  private trustedRuntime:TrustedPresentationRuntime|undefined;
  private readonly options: PresentationOptions | undefined;
  constructor(options?: PresentationOptions) {
    this.options=options;
    if (!options) return;
    if(options.trustedRuntime){try{captureTrustedRuntime(options.trustedRuntime);this.trustedRuntime=structuredClone(options.trustedRuntime);}catch{this.trustedRuntime=undefined;}}
    const root = realpathSync(options.directory), indexBytes = this.readBounded(this.contained(root,'index.json'),8192);
    if (indexBytes.length > 8192) throw new Error('Presentation index is too large');
    const index: unknown = JSON.parse(indexBytes.toString());
    if (!Array.isArray(index) || index.length > 16 || index.some(id => typeof id !== 'string' || !identifier.test(id)) || new Set(index).size !== index.length) throw new Error('Invalid presentation index');
    for (const id of index) {
      try {
        const directory = this.contained(root, id), bytes = this.readBounded(this.contained(directory,'manifest.json'), 131072);
        const manifest = validatePresentation(JSON.parse(bytes.toString()));
        if (manifest.id !== id) throw new Error('Presentation identity mismatch');
        const entry = { manifest, digest: digest(bytes), directory }; this.packages.set(id,entry);
        // A remote catalog validates metadata only; endpoint hosts validate and serve bytes.
        if (options.catalogOnly === true) continue;
        for (const resource of manifest.resources) {
          const content = this.readBounded(this.contained(directory,resource.path),resource.bytes);
          if(content.length!==resource.bytes||digest(content)!==resource.sha256)throw new Error('Presentation resource changed');
          if (/\.(gltf|glb)$/u.test(resource.path)) this.validateModel(content, resource.path, manifest);
          if(manifest.schemaVersion==='1.5.0'&&resource.path===manifest.physics?.profileResource)validatePhysicsProfile(JSON.parse(content.toString('utf8')));
        }
      } catch { this.packages.delete(id); this.failures.push(id); }
    }
  }
  private contained(root: string, path: string): string {
    const resolved = realpathSync(join(root,path)), rel = relative(root,resolved);
    if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw new Error('Presentation path escaped its package');
    return resolved;
  }
  private readBounded(path: string, max: number): Buffer { if (!statSync(path).isFile() || statSync(path).size > max) throw new Error('Presentation file bound exceeded'); const bytes=readFileSync(path); if(bytes.length>max)throw new Error('Presentation file bound exceeded'); return bytes; }
  private validateModel(bytes: Buffer, path: string, manifest: PresentationManifest,selecting=false): void {
    let data: unknown;
    if (path.endsWith('.glb')) {
      if (bytes.length < 20 || bytes.readUInt32LE(0) !== 0x46546c67 || bytes.readUInt32LE(4) !== 2 || bytes.readUInt32LE(8) !== bytes.length || bytes.readUInt32LE(16) !== 0x4e4f534a || bytes.readUInt32LE(12) > bytes.length-20) throw new Error('Invalid GLB');
      data=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString());
    } else data=JSON.parse(bytes.toString());
    const model=object(data);
    if (object(model.asset).version !== '2.0' || (Array.isArray(model.extensionsRequired) && model.extensionsRequired.some(name=>!['KHR_texture_transform','KHR_materials_clearcoat','KHR_materials_sheen','KHR_materials_specular','KHR_materials_ior','KHR_materials_transmission','KHR_materials_volume','KHR_materials_unlit'].includes(String(name))))) throw new Error('Unsupported model extension');
    if(selecting&&path===manifest.model){
      // Match the renderer's exact semantic names. Missing or ambiguous
      // names cannot be recovered by choosing a different clip implicitly.
      const occurrences=(values:unknown,name:string)=>{
        if(!Array.isArray(values))return 0;
        return values.filter(value=>object(value).name===name).length;
      };
      const clips=manifest.worldDelta?[manifest.animations.mouthAmplitude]:
        [...Object.values(manifest.animations),...(manifest.animationLibrary??[]).map(item=>item.clip)];
      for(const name of [...clips,manifest.face?.blink?.clip,...Object.values(manifest.speech?.poses??{})]){
        if(name!==undefined&&occurrences(model.animations,name)!==1)throw Error('Missing or ambiguous presentation clip');
      }
      for(const name of [manifest.framing.motionAnchor,manifest.mouth?.node,...(manifest.face?.gaze?.nodes??[]).map(v=>v.node)]){
        if(name!==undefined&&occurrences(model.nodes,name)!==1)throw Error('Missing or ambiguous presentation node');
      }
      if(manifest.mouth){
        const node=(model.nodes as Record<string,unknown>[]).find(n=>n.name===manifest.mouth!.node);
        const mesh=Array.isArray(model.meshes)&&Number.isInteger(node?.mesh)?model.meshes[Number(node?.mesh)]:undefined;
        const names=mesh?.extras?.targetNames;
        if(!Array.isArray(names)||names.filter(name=>name===manifest.mouth!.morph).length!==1)
          throw Error('Missing or ambiguous presentation mouth');
      }
    }
    const parent=path.includes('/')?path.slice(0,path.lastIndexOf('/')+1):'';
    const walk=(value: unknown, depth=0):void=>{
      if(depth>64)throw new Error('Model nesting bound exceeded');
      if(!value||typeof value!=='object')return;
      for(const [key,item] of Object.entries(value)) {
        if(/^(?:script|scripts|javascript|onload|executable)$/iu.test(key))throw Error('Unsupported executable presentation data');
        if(key==='uri' && (typeof item!=='string' || !assetPath.test(item) || item.split('/').some(p=>p==='..'||p==='.'||!p) || !manifest.resources.some(r=>r.path===parent+item)))throw new Error('Undeclared model resource'); walk(item,depth+1); }
    }; walk(model);
  }
  private owner():string|undefined {const owner=this.options?.ownerPrincipalId;return typeof owner==='function'?owner():owner;}
  isCatalogOwner(principalId: string): boolean { return !!principalId && principalId === this.owner(); }
  usesSharedCatalog(principalId:string):boolean { return !!this.options?.sharing && !this.isCatalogOwner(principalId); }
  sharing(actorId: string) {
    const options = this.options?.sharing;
    if (!options || !this.isCatalogOwner(actorId)) return null;
    const {revision, grants} = readSharing(options, actorId);
    const packages = [...this.packages].filter(([id]) => id !== 'neutral').map(([id, entry]) => ({
      id, label: entry.manifest.label, digest: entry.digest,
      principalIds: grants.filter(item => item.id === id && item.digest === entry.digest).map(item => item.principalId)
    }));
    return {revision, packages};
  }
  setShared(actorId: string, principalId: string, id: string, digest: string, shared: boolean, expectedRevision: string): void {
    const options = this.options?.sharing;
    const entry = this.packages.get(id);
    if (!options || !this.isCatalogOwner(actorId) || id === 'neutral' || !entry || entry.digest !== digest) {
      throw Error('Appearance unavailable');
    }
    // A broken asset cannot be granted, but must remain revocable.
    if(shared)this.requireSelectable(actorId,id,digest);
    changeSharing(options, actorId, {principalId, id, digest}, shared, expectedRevision);
  }
  private permitted(principalId: string): (id: string, digest: string) => boolean {
    const owner = this.owner(), options = this.options?.sharing;
    if (owner && principalId === owner) return () => true;
    if (owner && options) {
      try {
        if (options.accountEnabled(principalId)) {
          const grants = readSharing(options, owner).grants.filter(item => item.principalId === principalId);
          return (id, digest) => grants.some(item => item.id === id && item.digest === digest);
        }
      } catch { /* Unavailable or invalid policy cannot confer access. */ }
    }
    return () => false;
  }
  private authorizedEntry(principalId: string, id: string) {
    const entry = this.packages.get(id);
    return entry && this.permitted(principalId)(id, entry.digest) ? entry : undefined;
  }
  list(principalId: string): { id: string; label: string; digest: string; manifest: PresentationManifest; trustedRuntime?:{kind:'world-delta.v1';sha256:string;bytes:number} }[] {
    const permitted = this.permitted(principalId);
    return [...this.packages].filter(([id, entry]) => permitted(id, entry.digest)).map(([id, entry]) => {
      const runtime = runtimeDescriptor(this.trustedRuntime, entry.manifest);
      return {id, label: entry.manifest.label, digest: entry.digest, manifest: structuredClone(entry.manifest),
        ...(runtime ? {trustedRuntime: runtime} : {})};
    });
  }
  matches(principalId: string, id: string, digest: string): boolean {
    const entry = this.authorizedEntry(principalId, id);
    return !!entry && entry.digest === digest;
  }
  /** Admission checks run on an explicit selection or sharing grant, never
   * on a renderer tick. A metadata-only registry has no local asset files.
   * It can persist the intent but cannot establish an applied appearance. */
  requireSelectable(principalId:string,id:string,packageDigest:string):void {
    const entry=this.authorizedEntry(principalId,id);
    if(!entry||!this.options||entry.digest!==packageDigest)throw Error('Presentation selection unavailable');
    const root=realpathSync(this.options.directory);
    const indexed:unknown=JSON.parse(this.readBounded(this.contained(root,'index.json'),8192).toString());
    if(!Array.isArray(indexed)||indexed.length>16||new Set(indexed).size!==indexed.length||
      !indexed.every(key=>typeof key==='string'&&identifier.test(key))||!indexed.includes(id)||
      this.contained(root,id)!==entry.directory)throw Error('Presentation catalog changed');
    const bytes=this.readBounded(this.contained(entry.directory,'manifest.json'),131072);
    if(digest(bytes)!==entry.digest)throw Error('Presentation manifest changed');
    const manifest=validatePresentation(JSON.parse(bytes.toString()));
    if(!this.options.catalogOnly){
      if(manifest.schemaVersion==='1.5.0')this.runtime(principalId,id,packageDigest,'world-delta.v1');
      for(const resource of manifest.resources){
        const payload=this.readBounded(this.contained(entry.directory,resource.path),resource.bytes);
        if(payload.length!==resource.bytes||digest(payload)!==resource.sha256)throw Error('Presentation resource changed');
        if(/\.(gltf|glb)$/u.test(resource.path))this.validateModel(payload,resource.path,manifest,true);
        if(resource.path===manifest.physics?.profileResource)validatePhysicsProfile(JSON.parse(payload.toString('utf8')));
      }
    }
    if(!this.matches(principalId,id,packageDigest))throw Error('Appearance access changed');
  }
  runtime(principalId:string,id:string,packageDigest:string,kind:string):Buffer {
    const entry=this.authorizedEntry(principalId,id),config=this.trustedRuntime;
    if(this.options?.catalogOnly||!entry||entry.digest!==packageDigest||kind!=='world-delta.v1'||!runtimeDescriptor(config,entry.manifest)||!config)throw Error('Presentation runtime unavailable');
    return captureTrustedRuntime(config);
  }
  resource(principalId: string, id: string, path: string): { bytes: Buffer; mime: string } {
    if(this.options?.catalogOnly === true)throw new Error('Presentation resource unavailable');
    const entry=this.authorizedEntry(principalId,id), resource=entry?.manifest.resources.find(r=>r.path===path);
    if(!entry||!resource)throw new Error('Presentation resource unavailable');
    const bytes=this.readBounded(this.contained(entry.directory,path),resource.bytes);
    if(bytes.length!==resource.bytes||digest(bytes)!==resource.sha256)throw new Error('Presentation resource changed');
    return {bytes,mime:resource.mime};
  }
}

// The reserved principal-wide endpoint is disjoint from generated UUID endpoints.
// Keep this preference in the existing portable presentation store so old selected
// databases and their explicit migration inventories remain usable. Default scope
// survives snapshot restoration and is never returned as an actual endpoint selection.
export const mouthSettingsEndpoint='@principal-mouth-settings-v1';
export const defaultMouthSettings={maxOpen:0.65,attackMs:75,releaseMs:135} as const;
type MouthSettings={maxOpen:number;attackMs:number;releaseMs:number};
export function validMouthSettings(value:unknown):value is MouthSettings {
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const v=value as Record<string,unknown>;
  return Object.keys(v).length===3&&Object.entries({maxOpen:[0,1],attackMs:[10,250],releaseMs:[20,500]}).every(([key,[min,max]])=>typeof v[key]==='number'&&Number.isFinite(v[key])&&Number(v[key])>=min!&&Number(v[key])<=max!);
}
export class PresentationSelection {
  private readonly database: Database;
  constructor(database: Database) {this.database=database;}
  readMouthSettings(principalId:string):MouthSettings {
    const row=this.database.connection.prepare("SELECT package_digest AS settings FROM presentation_selections WHERE principal_id=? AND endpoint_id=? AND scope_id='default' AND package_id='@mouth-settings'").get(principalId,mouthSettingsEndpoint);
    try{const value=JSON.parse(String(row?.settings));if(validMouthSettings(value))return value;}catch{/* Older database or invalid preference: use safe defaults. */}
    return {...defaultMouthSettings};
  }
  saveMouthSettings(principalId:string,value:MouthSettings):MouthSettings {
    if(!validMouthSettings(value))throw Error('Invalid mouth settings');
    this.database.durableTransaction(tx=>tx.run("INSERT INTO presentation_selections VALUES (?,?,'default','@mouth-settings',?,1) ON CONFLICT(principal_id,endpoint_id,scope_id) DO UPDATE SET package_digest=excluded.package_digest,revision=revision+1",principalId,mouthSettingsEndpoint,JSON.stringify(value)));
    return this.readMouthSettings(principalId);
  }
  read(principalId: string, endpointId: string, sessionId: string) {
    const rows=this.database.connection.prepare('SELECT scope_id AS scope, package_id AS id, package_digest AS digest, revision FROM presentation_selections WHERE principal_id=? AND endpoint_id=? AND scope_id IN (?,?)').all(principalId,endpointId,'default',sessionId) as {scope:string;id:string;digest:string;revision:number}[];
    const override=rows.find(r=>r.scope===sessionId);
    return {default:rows.find(r=>r.scope==='default')??null,override:override?.id==='@inherit'?null:override??null,overrideRevision:override?.revision??0};
  }
  readVisible(principalId:string,endpointId:string,sessionId:string,catalog:PresentationPackages,packages=catalog.list(principalId)) {
    const selection=this.read(principalId,endpointId,sessionId);
    // Keep the revision for reselection without exposing a withdrawn package or
    // overwriting the user's saved choice, including a session override.
    if (catalog.usesSharedCatalog(principalId)) {
      for (const key of ['default','override'] as const) {
        const saved=selection[key];
        if (saved && !packages.some(p=>p.id===saved.id && p.digest===saved.digest))
          selection[key]={...saved,id:'neutral',digest:'neutral-v1'};
      }
    }
    return selection;
  }
  runtimeState(principalId:string,endpointId:string|null,sessionId:string,catalog:PresentationPackages,permitted:boolean):{state:'notConfigured'|'configuredNotObserved'|'unavailable';revision:string} {
    if(!permitted)return {state:'unavailable',revision:'audience-restricted'};
    if(!endpointId)return {state:'notConfigured',revision:'unbound'};
    const selection=this.read(principalId,endpointId,sessionId),chosen=selection.override??selection.default;
    if(!chosen)return {state:'notConfigured',revision:'no-saved-selection'};
    const available=chosen.id==='neutral'?chosen.digest==='neutral-v1':catalog.matches(principalId,chosen.id,chosen.digest);
    // Only an opaque revision crosses into cognition. Asset names, paths and mappings stay endpoint-local.
    return {state:available?'configuredNotObserved':'unavailable',revision:createHash('sha256').update(JSON.stringify([selection.override?'session':'default',chosen.id,chosen.digest,chosen.revision])).digest('hex')};
  }
  select(principalId:string,endpointId:string,sessionId:string,input:Record<string,unknown>,catalog:PresentationPackages) {
    const clear=input.operation==='clearSessionOverride';
    keys(input,clear?['operation','expectedRevision']:['scope','id','digest','expectedRevision']);
    if((!clear&&!['default','session'].includes(String(input.scope)))||!Number.isSafeInteger(input.expectedRevision)||Number(input.expectedRevision)<0)throw new Error('Invalid presentation selection');
    // A reserved non-package identity retains the revision after clearing, preventing ABA writes.
    const {id, digest} = input;
    let selection: {id: string; digest: string};
    if (clear) selection = {id:'@inherit', digest:'inherit-v1'};
    else if (typeof id === 'string' && typeof digest === 'string' &&
        (id === 'neutral' ? digest === 'neutral-v1' : catalog.matches(principalId, id, digest))) {
      if(id!=='neutral')catalog.requireSelectable(principalId,id,digest);
      selection = {id, digest};
    } else throw new Error('Presentation selection unavailable');
    const scope=!clear&&input.scope==='default'?'default':sessionId;
    this.database.transaction(tx=>{
      const current=tx.get<{revision:number}>('SELECT revision FROM presentation_selections WHERE principal_id=? AND endpoint_id=? AND scope_id=?',principalId,endpointId,scope);
      if((current?.revision??0)!==input.expectedRevision)throw new Error('Presentation revision conflict');
      tx.run('INSERT INTO presentation_selections VALUES (?,?,?,?,?,?) ON CONFLICT(principal_id,endpoint_id,scope_id) DO UPDATE SET package_id=excluded.package_id,package_digest=excluded.package_digest,revision=excluded.revision',principalId,endpointId,scope,selection.id,selection.digest,Number(input.expectedRevision)+1);
    });
    return this.read(principalId,endpointId,sessionId);
  }
}
