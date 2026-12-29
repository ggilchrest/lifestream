import {execFile, spawn} from 'node:child_process';
import {copyFile, cp, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';

const ios = fileURLToPath(new URL('../../../ios/', import.meta.url));
const source = join(ios, 'ios/App/CapApp-SPM/Sources/CapApp-SPM');
const run = promisify(execFile);

// The local Swift package owns the complete module graph and processed resources.
// Build a console target only. No app project, signing identity or application data.
export async function withVoiceProbe(use, {core = join(ios, 'native'), scratch = tmpdir()} = {}) {
  const root = await mkdtemp(join(scratch, 'ls-swift-preview-'));
  try {
    const packagePath = join(root, 'AssistantCore');
    const sources = join(root, 'Sources/VoiceProbe');
    await mkdir(sources, {recursive: true});
    await mkdir(packagePath);
    for (const part of ['Package.swift', 'Sources', 'Tests']) {
      await cp(join(core, part), join(packagePath, part), {recursive: true});
    }
    const manifest = await readFile(join(packagePath, 'Package.swift'), 'utf8');
    const version = manifest.match(/^\/\/ swift-tools-version:\s*(\d+\.\d+(?:\.\d+)?)/)?.[1];
    const mac = manifest.match(/\.macOS\(\.(v\d+(?:_\d+)*)\)/)?.[1];
    if (!version || !mac) throw Error('Unsupported AssistantCore package manifest');
    await writeFile(join(root, 'Package.swift'), `// swift-tools-version: ${version}
import PackageDescription
let package = Package(name: "VoiceProbeKit", platforms: [.macOS(.${mac})],
  dependencies: [.package(path: "AssistantCore")],
  targets: [.executableTarget(name: "VoiceProbe", dependencies: [
    .product(name: "AssistantCore", package: "AssistantCore")
  ])])
`);
    for (const name of ['NativeTransport.swift', 'ConnectionStore.swift', 'NativeAudience.swift', 'NativeVoicePreview.swift']) {
      await copyFile(join(source, name), join(sources, name));
    }
    await copyFile(join(ios, 'test/native-voice-preview-probe.swift'), join(sources, 'main.swift'));
    const args = ['build', '-c', 'debug', '--package-path', root, '--scratch-path', join(root, 'build')];
    const swift = async (...flags) => {
      try {
        const result = await run('swift', [...args, ...flags], {encoding: 'utf8', timeout: 180_000, maxBuffer: 4_194_304});
        return result.stdout.trim();
      } catch (e) {
        if (e.code === 'ENOENT') throw Error('blockedEnvironment: SwiftPM is required for the macOS voice preview');
        throw Error('SwiftPM voice preview build failed\n' + [e.message, e.stdout, e.stderr].join('\n').slice(-8192));
      }
    };
    await swift('--jobs', '4', '--product', 'VoiceProbe');
    const bin = await swift('--show-bin-path');
    return await use(join(bin, 'VoiceProbe'));
  } finally {
    await rm(root, {recursive: true, force: true});
  }
}

export function runVoiceProbe(input) {
  return withVoiceProbe(binary => new Promise((resolve, reject) => {
    // Pass the synthetic session by stdin. Never put its data into argv or diagnostics.
    const child = spawn(binary, [], {stdio: ['pipe', 'pipe', 'ignore'], timeout: 45_000});
    let output = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      output += chunk;
      if (output.length > 4096) child.kill();
    });
    child.stdin.on('error', () => child.kill());
    child.on('error', () => reject(Error('Unable to launch the native preview probe')));
    child.on('close', code => {
      if (code !== 0 || output.length > 4096) return reject(Error('Native preview probe failed'));
      try {
        const plan = JSON.parse(output);
        const keys = ['ok', 'draft', 'saved', 'cancelled', 'lateCallbackFenced', 'physicalPlayback'];
        if (Object.keys(plan).length !== keys.length || keys.some(k => typeof plan[k] !== 'boolean')) throw Error();
        resolve(plan);
      } catch {
        reject(Error('Unexpected native preview result'));
      }
    });
    child.stdin.end(JSON.stringify(input) + '\n');
  }));
}
