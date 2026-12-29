import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const reporter = new URL('./ci-case-reporter.mjs', import.meta.url).href;

function stopTree(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32') {
    const killed = spawnSync('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore', timeout: 5000 });
    if (killed.status !== 0) child.kill('SIGKILL');
  } else {
    try { process.kill(-child.pid, 'SIGKILL'); } catch { /* child already exited */ }
  }
}

async function runFile(file, i, cwd, scratch, timeoutMs, active, typeMode) {
  const log = join(scratch, `${i}.log`), cases = join(scratch, `${i}.jsonl`);
  const fd = openSync(log, 'w');
  const started = performance.now();
  let timedOut = false;
  let exit;
  try {
    console.log(`CI_FILE_BEGIN ${file}`);
    exit = await new Promise((resolve, reject) => {
      const env = { ...process.env };
      delete env.NODE_TEST_CONTEXT;
      const child = spawn(process.execPath, ['--test', '--experimental-' + typeMode + '-types',
        ...(file.endsWith('.test.mjs')?['--experimental-vm-modules']:[]),
        '--test-reporter=spec', '--test-reporter-destination=stdout',
        `--test-reporter=${reporter}`, `--test-reporter-destination=${cases}`, file],
        { cwd, env, detached: process.platform !== 'win32', stdio: ['ignore', fd, fd] });
      active.add(child);
      const timer = setTimeout(() => { timedOut = true; stopTree(child); }, timeoutMs);
      child.once('error', error => { clearTimeout(timer); active.delete(child); reject(error); });
      child.once('close', (code, signal) => { clearTimeout(timer); active.delete(child); resolve({ code, signal }); });
    });
  } finally { closeSync(fd); }
  process.stdout.write(readFileSync(log));
  const raw = existsSync(cases) ? readFileSync(cases, 'utf8') : '';
  const complete = timedOut ? raw.slice(0, raw.lastIndexOf('\n') + 1) : raw;
  const records = complete.split('\n').filter(Boolean).map(line => JSON.parse(line));
  const counts = records.find(row => row.counts)?.counts;
  const leafCases = records.filter(row => !row.counts);
  // Node reports an empty file as one successful test named after the file.
  // All historical application files carry real named cases instead.
  const registered = leafCases.some(row => row.nesting !== 0 || row.name.replaceAll('\\', '/') !== file.replaceAll('\\', '/'));
  const status = !timedOut && exit.code === 0 && counts?.tests > 0 && registered ? 'pass' : 'fail';
  const result = { file, status, timedOut, ...exit, counts, cases: leafCases, wallMs: Math.round(performance.now() - started) };
  console.log(`CI_FILE_END ${JSON.stringify({ ...result, cases: undefined })}`);
  return result;
}

// The historical selection has four workers. A stuck file cannot retain a
// worker forever or suppress all later files; even a timeout is a failed result.
export async function runFiles(files, { cwd, concurrency = 4, timeoutMs = 300_000, typeMode = 'transform', fileTimeouts = {} }) {
  if (!files.length || concurrency < 1 || timeoutMs < 1 || !['strip','transform'].includes(typeMode)) throw new Error('Invalid application test schedule');
  if(!fileTimeouts||Object.getPrototypeOf(fileTimeouts)!==Object.prototype||Reflect.ownKeys(fileTimeouts).some(file=>typeof file!=='string'||!files.includes(file)||!Number.isSafeInteger(fileTimeouts[file])||fileTimeouts[file]<1||fileTimeouts[file]>900_000))throw new Error('Invalid per-file test timeout schedule');
  const scratch = mkdtempSync(join(tmpdir(), 'application-ci-'));
  const results = new Array(files.length);
  let next = 0;
  let cancelled = false;
  const active = new Set();
  const abort = () => { cancelled = true; for (const child of active) stopTree(child); };
  process.once('SIGINT', abort);
  process.once('SIGTERM', abort);
  try {
    await Promise.all(Array.from({ length: Math.min(concurrency, files.length) }, async () => {
      while (!cancelled && next < files.length) {
        const i = next++;
        try { results[i] = await runFile(files[i], i, cwd, scratch, Object.hasOwn(fileTimeouts,files[i])?fileTimeouts[files[i]]:timeoutMs, active, typeMode); }
        catch (error) {
          console.error(`CI_FILE_ERROR ${files[i]}: ${error.message}`);
          results[i] = { file: files[i], status: 'fail', cases: [], runnerError: true };
        }
      }
    }));
    return Array.from({ length: files.length }, (_, i) => results[i] ?? { file: files[i], status: 'fail', cancelled: true, cases: [] });
  } finally {
    process.removeListener('SIGINT', abort);
    process.removeListener('SIGTERM', abort);
    rmSync(scratch, { recursive: true, force: true });
  }
}
