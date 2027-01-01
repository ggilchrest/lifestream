// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const native = name => fileURLToPath(new URL('../ios/App/CapApp-SPM/Sources/CapApp-SPM/' + name, import.meta.url));
test('the hosted phone starts native feedback after navigation and builds its simulator checks', {timeout: 120000}, async t => {
  const controller = await readFile(native('AssistantPlugin.swift'), 'utf8');
  assert.match(controller, /super\.viewDidLoad\(\)\s+if let webView[^\n]*NativeStartupView\.show\(whileLoading: webView\)/);
  const source = native('NativeStartupView.swift');
  // Simulator XCTest can also run on the explicitly chosen, already booted test device.
  // The normal suite only builds the test bundle and never boots a simulator.
  if (process.platform !== 'darwin') return;
  const root = await mkdtemp(join(tmpdir(), 'startup-view-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const run = (tool, args) => execFileSync('xcrun', ['--sdk','iphonesimulator',tool, ...args], {encoding:'utf8', timeout:90000}).trim();
  const sdk = run('--show-sdk-path', []);
  const developer = join(run('--show-sdk-platform-path', []), 'Developer');
  const frameworks = join(developer, 'Library/Frameworks');
  const arch = process.arch === 'arm64' ? 'arm64' : 'x86_64';
  const tests = fileURLToPath(new URL('./native-startup-view-probe.swift', import.meta.url));
  const support = join(developer, 'usr/lib');
  const flags = ['-sdk',sdk,'-target',arch+'-apple-ios17.0-simulator','-F',frameworks,'-I',support];
  const object = join(root, 'StartupChecks.o');
  const bundle = join(root, 'StartupChecks.xctest');
  await mkdir(bundle);
  await writeFile(join(bundle,'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>org.lifestream.startup-tests</string>
<key>CFBundlePackageType</key><string>BNDL</string>
<key>CFBundleExecutable</key><string>StartupChecks</string>
</dict></plist>`);
  run('swiftc',[...flags,'-parse-as-library','-emit-object','-whole-module-optimization',
    '-module-name','StartupChecks',source,tests,'-o',object]);
  const runtime = [frameworks,join(developer,'Library/PrivateFrameworks'),support];
  run('swiftc',[...flags,'-L',support,'-Xlinker','-bundle',
    ...runtime.flatMap(p=>['-Xlinker','-rpath','-Xlinker',p]),object,'-o',join(bundle,'StartupChecks')]);
  const device = process.env.IOS_TEST_STARTUP_SIMULATOR;
  if (!device) return;
  assert.match(device,/^[A-F0-9]{8}-(?:[A-F0-9]{4}-){3}[A-F0-9]{12}$/i);
  const result = spawnSync('xcrun', ['simctl','spawn',device,join(developer,'Library/Xcode/Agents/xctest'),bundle],
    {encoding:'utf8',timeout:45000});
  if (result.error) throw result.error;
  const report = result.stdout + result.stderr;
  assert.equal(result.status, 0, report);
  assert.match(report, /Executed 3 tests, with 0 failures/);
  t.diagnostic('Simulator XCTest passed the visible, rotated and quick navigation checks.');
});
