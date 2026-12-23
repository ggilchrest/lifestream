import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PresentationPackages } from '../../src/admin/presentation-packages.ts';

export function presentationFixture() {
  const root = mkdtempSync(join(tmpdir(), 'presentation-test-'));
  const directory = join(root, 'neutral-test');
  mkdirSync(directory);
  const model = Buffer.from(JSON.stringify({asset:{version:'2.0'},scenes:[{nodes:[0]}],nodes:[{name:'Reference'}],scene:0}));
  writeFileSync(join(directory, 'model.gltf'), model);
  const manifest = {
    schemaVersion: '1.0.0', id: 'neutral-test', version: '1', label: 'Synthetic reference',
    renderer: 'three-glb.v1', model: 'model.gltf',
    resources: [{path:'model.gltf',sha256:createHash('sha256').update(model).digest('hex'),bytes:model.length,mime:'model/gltf+json'}],
    framing: {distance:1.2,targetHeight:.5}, animations: {},
    capabilities: {lipSync:'none',facialAnimation:false}, fallback:'neutral'
  };
  writeFileSync(join(root, 'index.json'), JSON.stringify(['neutral-test']));
  const save = () => writeFileSync(join(directory, 'manifest.json'), JSON.stringify(manifest));
  save();
  return {
    root, directory, manifest, save,
    open: () => new PresentationPackages({directory: root, ownerPrincipalId: 'owner'}),
    close: () => rmSync(root, {recursive:true,force:true})
  };
}
