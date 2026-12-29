import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {chmodSync, cpSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, symlinkSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {test, type TestContext} from 'node:test';
import {Database} from '../../../packages/storage-sqlite/src/database.ts';
import {PresentationPackages, PresentationSelection} from '../src/admin/presentation-packages.ts';
import {presentationFixture} from './fixtures/presentation.ts';

function fixture(t: TestContext) {
  const f = presentationFixture();
  t.after(f.close);
  const stateDirectory = join(f.root, 'auth');
  mkdirSync(stateDirectory, {mode: 0o700});
  const owner = randomUUID(), member = randomUUID(), other = randomUUID();
  const enabled = new Set([owner, member, other]);
  const options = {
    directory: f.root, ownerPrincipalId: owner,
    sharing: {stateDirectory, accountEnabled: (id: string) => enabled.has(id)}
  };
  const open = () => new PresentationPackages(options);
  return {...f, open, options, enabled, owner, member, other, path: join(stateDirectory, 'presentation-sharing.json')};
}

test('only the catalog owner can share a specific appearance with an enabled account', t => {
  const f = fixture(t), {owner, member, other} = f;
  const second = join(f.root, 'another');
  cpSync(f.directory, second, {recursive: true});
  writeFileSync(join(second, 'manifest.json'), JSON.stringify({...f.manifest, id: 'another', label: 'Another'}));
  writeFileSync(join(f.root, 'index.json'), JSON.stringify([f.manifest.id, 'another']));
  const catalog = f.open(), {id, digest, label} = catalog.list(owner)[0]!;
  assert.deepEqual(catalog.sharing(owner), {revision:'0', packages:[{id, label, digest, principalIds:[]},
    {id:'another', label:'Another', digest:catalog.list(owner)[1]!.digest, principalIds:[]}]});
  assert.equal(catalog.sharing(member), null);
  assert.equal(catalog.isCatalogOwner(member), false);
  assert.deepEqual(catalog.list(member), []);
  assert.throws(() => catalog.setShared(owner, owner, id, digest, true, '0'));
  assert.throws(() => catalog.setShared(owner, randomUUID(), id, digest, true, '0'));
  assert.throws(() => catalog.setShared(owner, member, id, '1'.repeat(64), true, '0'));
  assert.throws(() => catalog.setShared(owner, member, 'another', digest, true, '0'));
  catalog.setShared(owner, member, id, digest, true, '0');
  const first = catalog.sharing(owner)!;
  assert.deepEqual(first.packages[0]!.principalIds, [member]);
  assert.deepEqual(first.packages[1]!.principalIds, []);
  assert.equal(statSync(f.path).mode & 0o777, 0o600);
  assert.deepEqual(f.open().list(member), [catalog.list(owner)[0]]);
  assert.deepEqual(catalog.list(other), []);
  assert.deepEqual(catalog.resource(member, id, 'model.gltf'), catalog.resource(owner, id, 'model.gltf'));
  assert.throws(() => catalog.resource(member, 'another', 'model.gltf'));
  assert.throws(() => catalog.setShared(member, other, id, digest, true, first.revision));
  assert.throws(() => catalog.setShared(owner, member, id, digest, false, '0'));
  catalog.setShared(owner, member, id, digest, true, '0');
  assert.equal(catalog.sharing(owner)!.revision, first.revision);
  f.enabled.delete(member);
  assert.deepEqual(catalog.list(member), []);
  assert.throws(() => catalog.resource(member, id, 'model.gltf'));
  f.enabled.add(member);
  f.enabled.delete(owner);
  assert.deepEqual(catalog.list(member), []);
  f.enabled.add(owner);
  const metadata = new PresentationPackages({...f.options, catalogOnly:true});
  assert.equal(metadata.matches(member, id, digest), true);
  assert.throws(() => metadata.resource(member, id, 'model.gltf'));
  metadata.setShared(owner, member, id, digest, false, first.revision);
  assert.equal(catalog.matches(member, id, digest), false);
  assert.throws(() => catalog.setShared(owner, member, id, digest, true, first.revision));
  assert.deepEqual(f.open().list(member), []);
});

test('replacing or revoking a package blocks use of the saved choice, preserving the user’s own revisions', t => {
  const f = fixture(t), {owner, member} = f;
  const catalog = f.open(), {id, digest} = catalog.list(owner)[0]!;
  const db = new Database({path: join(f.root, 'choices.sqlite')});
  t.after(() => db.close());
  db.migrate();
  const selections = new PresentationSelection(db);
  const choose = (packages: PresentationPackages, expectedRevision: number) =>
    selections.select(member, 'endpoint', 'session', {scope:'default', id, digest, expectedRevision}, packages);
  const state = (packages: PresentationPackages) =>
    selections.runtimeState(member, 'endpoint', 'session', packages, true).state;
  assert.throws(() => choose(catalog, 0));
  catalog.setShared(owner, member, id, digest, true, '0');
  choose(catalog, 0);
  assert.equal(state(catalog), 'configuredNotObserved');
  f.manifest.label = 'Changed';
  f.save();
  const replaced = f.open();
  assert.equal(state(replaced), 'unavailable');
  assert.deepEqual(replaced.list(member), []);
  assert.throws(() => replaced.resource(member, id, 'model.gltf'));
  assert.throws(() => replaced.setShared(owner, member, id, digest, true, replaced.sharing(owner)!.revision));
  const next = replaced.list(owner)[0]!;
  replaced.setShared(owner, member, id, next.digest, true, replaced.sharing(owner)!.revision);
  assert.equal(replaced.matches(member, id, next.digest), true);
  assert.equal(catalog.matches(member, id, digest), false);
  replaced.setShared(owner, member, id, next.digest, false, replaced.sharing(owner)!.revision);
  assert.equal(state(catalog), 'unavailable');
  assert.deepEqual(selections.readVisible(member,'endpoint','session',replaced).default,
    {scope:'default',id:'neutral',digest:'neutral-v1',revision:1});
  assert.equal(selections.read(member,'endpoint','session').default?.id,id);
  assert.throws(() => choose(catalog, 1));
  assert.throws(() => replaced.resource(member, id, 'model.gltf'));
  const neutral = selections.select(member, 'endpoint', 'session',
    {scope:'default', id:'neutral', digest:'neutral-v1', expectedRevision:1}, replaced);
  assert.equal(neutral.default?.revision, 2);
});

test('malformed, foreign, loose or linked policy files never convey a grant', t => {
  const f = fixture(t), {owner, member, other} = f;
  const catalog = f.open(), {id, digest} = catalog.list(owner)[0]!;
  catalog.setShared(owner, member, id, digest, true, '0');
  const bytes = readFileSync(f.path, 'utf8');
  const check = () => {
    assert.deepEqual(catalog.list(member), []);
    assert.equal(catalog.matches(member, id, digest), false);
    assert.throws(() => catalog.resource(member, id, 'model.gltf'));
    assert.throws(() => catalog.sharing(owner));
    assert.equal(catalog.list(owner).length, 1);
  };
  writeFileSync(f.path, '{');
  check();
  writeFileSync(f.path, bytes.replace(owner, other));
  check();
  writeFileSync(f.path, bytes);
  chmodSync(f.path, 0o644);
  check();
  chmodSync(f.path, 0o600);
  renameSync(f.path, f.path + '.other');
  symlinkSync(f.path + '.other', f.path);
  check();
});

test('a trusted adapter requires the same live package grant as its manifest and resources', t => {
  const f = fixture(t), {owner, member} = f;
  const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
  const gltf = readFileSync(join(f.directory, 'model.gltf'));
  const glb = Buffer.alloc(20 + gltf.length);
  [0x46546c67, 2, glb.length, gltf.length, 0x4e4f534a].forEach((n, i) => glb.writeUInt32LE(n, i * 4));
  gltf.copy(glb, 20);
  const profile = Buffer.from(JSON.stringify({
    id:'demo', hairBones:['Hair'], softBones:['Soft'], colliders:[{bone:'Base', a:[0,0,0], b:[0,1,0], radius:1}],
    limits:[], derivation:{headNeckDistance:1, shoulderWidth:1, weightedJointsAndAncestors:1}
  }));
  for (const path of ['rest.glb', 'clip.glb', 'profile.json']) {
    const bytes = path.endsWith('.glb') ? glb : profile;
    writeFileSync(join(f.directory, path), bytes);
    f.manifest.resources.push({path, sha256:hash(bytes), bytes:bytes.length,
      mime:bytes === glb ? 'model/gltf-binary' : 'application/json'});
  }
  const modelSha256 = hash(gltf), profileSha256 = hash(profile), id = f.manifest.id;
  const sourceVariantId = 'mod:demo:' + id;
  Object.assign(f.manifest, {
    schemaVersion:'1.5.0',
    sourceVariant:{packageId:'demo', variantId:id, catalogId:sourceVariantId, modelSha256},
    physics:{profileResource:'profile.json', profileSha256, sourceVariantId, modelSha256},
    worldDelta:{
      adapter:'world-delta.v1', family:'demo', rotationY:0, transitionSeconds:0,
      basis:[1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1], boneMap:{Target:'Source'}, referenceResource:'rest.glb',
      animations:[{sourceAnimationId:'clip', clipName:'Idle', resource:'clip.glb', playback:'finite-once-clamp'}],
      families:[{id:'Demo', members:['clip']}], cycle:['clip']
    }
  });
  f.save();
  const path = join(realpathSync(f.root), 'synthetic.mjs'), bytes = Buffer.from('export {};');
  writeFileSync(path, bytes, {mode:0o400});
  const catalog = new PresentationPackages({...f.options, trustedRuntime:{
    kind:'world-delta.v1', module:{path, sha256:hash(bytes), bytes:bytes.length},
    bindings:[{sourceVariantId, modelSha256, profileSha256}]
  }});
  assert.deepEqual(catalog.failures, []);
  const {digest, trustedRuntime} = catalog.list(owner)[0]!;
  assert.ok(trustedRuntime);
  const get = () => catalog.runtime(member, id, digest, 'world-delta.v1');
  assert.throws(get);
  catalog.setShared(owner, member, id, digest, true, '0');
  assert.deepEqual(get(), bytes);
  assert.throws(() => catalog.runtime(member, id, '2'.repeat(64), 'world-delta.v1'));
  catalog.setShared(owner, member, id, digest, false, catalog.sharing(owner)!.revision);
  assert.throws(get);
});

test('revocation and a changed resource invalidate a shared choice before any new selection or sharing revision',t=>{
 const f=fixture(t),catalog=f.open(),entry=catalog.list(f.owner)[0]!;
 catalog.setShared(f.owner,f.member,entry.id,entry.digest,true,'0');
 const atGrant=catalog.sharing(f.owner)!.revision;
 const db=new Database({path:join(f.root,'share-select.sqlite')});db.migrate();t.after(()=>db.close());
 const selection=new PresentationSelection(db);
 const choose=()=>selection.select(f.member,'screen','session',{scope:'default',id:entry.id,digest:entry.digest,expectedRevision:0},catalog);
 writeFileSync(join(f.directory,'model.gltf'),Buffer.alloc(f.manifest.resources[0]!.bytes));
 assert.throws(choose);
 assert.throws(()=>catalog.setShared(f.owner,f.other,entry.id,entry.digest,true,atGrant));
 assert.equal(selection.read(f.member,'screen','session').default,null);
 assert.equal(catalog.sharing(f.owner)?.revision,atGrant);
 // Withdrawal is still available even if validation of the asset no longer succeeds.
 catalog.setShared(f.owner,f.member,entry.id,entry.digest,false,atGrant);
 assert.notEqual(catalog.sharing(f.owner)?.revision,atGrant);assert.deepEqual(catalog.list(f.member),[]);
 assert.throws(choose);
});
