// Only public synthetic test identities and counts, never assertion payloads.
export default async function* caseReporter(source) {
  for await (const event of source) {
    const d = event.data;
    if (event.type === 'test:pass' || event.type === 'test:fail') {
      yield JSON.stringify({ name: d.name, nesting: d.nesting, kind: d.details?.type ?? 'test',
        status: event.type === 'test:pass' ? 'pass' : 'fail', skip: d.skip ?? false, todo: d.todo ?? false }) + '\n';
    } else if (event.type === 'test:summary' && !d.file) {
      yield JSON.stringify({ counts: d.counts }) + '\n';
    }
  }
}
