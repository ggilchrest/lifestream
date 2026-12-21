import { randomUUID } from 'node:crypto';
import { SglangInferenceProvider } from '@lifestream/providers-sglang';
import { UnderstandingWorkCoordinator } from '@lifestream/runtime/understanding/coordinator';
import { createEmailInference } from '../../dist/email/local-inference.js';
import { classifyEmail, cleanEmailExcerpt, EMAIL_EXCERPT_LIMIT, measureEmailQuality } from '../../dist/email/triage.js';
import { emailExamples, evaluateDeterministicEmail, REFERENCE_CLOCK } from './email-signal-demo.ts';

const [endpoint, model, revision, protocol = 'sglang'] = process.argv.slice(2);
if (!endpoint) {
  console.log(JSON.stringify({
    mode: 'deterministic', revision: 'synthetic-email-v1', clock: REFERENCE_CLOCK,
    excerptLimit: EMAIL_EXCERPT_LIMIT, results: evaluateDeterministicEmail(),
  }));
} else {
  const url = new URL(endpoint);
  if (url.protocol !== 'http:' || !['127.0.0.1', '[::1]'].includes(url.hostname) || url.username ||
    url.password || url.search || url.hash || !model || !revision || !['sglang', 'llama.cpp'].includes(protocol) ||
    process.env.LIFESTREAM_TEXT_TIMING_DIAGNOSTICS === '1') throw Error('A private loopback diagnostic with an explicit model revision is required');
  // This process owns its disposable local inference endpoint and runs one
  // request at a time. Completion here does not qualify shared-slot release.
  const local = new SglangInferenceProvider({
    endpoint, model, ...(protocol === 'llama.cpp' ? { protocol } : {}),
  });
  const coordinator = new UnderstandingWorkCoordinator({ pressureAllowsWork: () => true });
  const provider = createEmailInference({
    provider: local, revision, assistantId: randomUUID(), current: () => true,
    preemptionBoundMs: 0, slotReleaseBoundMs: 0,
  });
  const results = [];
  for (const example of emailExamples) {
    const started = performance.now();
    const result = await classifyEmail({
      key: 'synthetic-email-evaluation:' + example.name, provider, text: example.text,
      clock: { receivedAt: REFERENCE_CLOCK, timeZone: 'America/Chicago' },
      signal: AbortSignal.timeout(10_000), current: () => true, admitOnce: () => true,
      run: work => coordinator.run({ ...work, sharedInference: false }),
    });
    results.push({ ...example, ...(result ? { result } : {}),
      elapsedMs: Math.round(performance.now() - started),
      truncated: cleanEmailExcerpt(example.text).length < example.text.length });
  }
  console.log(JSON.stringify({
    mode: 'isolated-local-diagnostic', revision, clock: REFERENCE_CLOCK, excerptLimit: EMAIL_EXCERPT_LIMIT,
    deadlineMs: 10_000, results: measureEmailQuality(results),
    cases: results.map(row => ({ name: row.name, classification: row.result?.classification ?? 'failed', elapsedMs: row.elapsedMs })),
  }));
}
