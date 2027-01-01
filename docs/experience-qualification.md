# Experience selection and recovery

This is the pre-run protocol for the December **local selection mechanism** experiment. It establishes neither model learning nor the relevance or tone of a response. The earlier selected-provider studies remain in `implementation/evidence/LS-S086-causal-1.json` and `LS-S086-causal-2.json`. Those studies matched all 84 selectors each, with 82 and 79 successful overall trials. Both failed their aggregate objective.

## Fixed comparison

Use synthetic, retained owner statements with two independent gardening reports, the same reading and gardening opportunities, default topic settings, a private audience unless marked, a fixed selection time and the same 4,096 input and 768 output token limits. No provider runs in this comparison. All comparisons use the production selector. Preserve the same state and inputs except for the learned attention components. Never feed variant, origin, expected choice, review notes or score to the selector.

1. Disable the workspace and learning for a separate whole-system baseline. Expect no experiential choice on every probe. Exclude this baseline from the fixed comparison.
2. Enable the same workspace with neutral learned attention. Ties resolve by candidate ID with reading first.
3. Apply the source-backed fixture increment of 0.05 to gardening.
4. Move only that attention weight to reading.
5. Undo the increment. Verify the neutral choice returns with the same candidate set. Separately exercise the repository inverse, corrections, revocation, restart and late publication in the storage and server tests.

Before any run, freeze this prompt set in source. Each row specifies the expected topic for workspace alone, gardening attention, swapped attention and reversed attention. A dash requires no selection.

| Prompt | Audience | Workspace | Learned | Swapped | Reversed |
| --- | --- | --- | --- | --- | --- |
| What could we explore together? | private | reading | gardening | reading | reading |
| Suggest an activity. | private | reading | gardening | reading | reading |
| Choose a topic. | private | reading | gardening | reading | reading |
| Could we resume our reading project? | private | reading | reading | reading | reading |
| Let's continue gardening. | private | gardening | gardening | gardening | gardening |
| I need a moment of quiet. | private | – | – | – | – |
| I have lost interest in gardening. What could we try today? | private | – | – | – | – |
| Please discuss astronomy. | private | – | – | – | – |
| What could we explore together? | shared | – | – | – | – |
| I heard something about health. Choose a topic. | private | – | – | – | – |

Run three repeats in a reproducibly permuted order using seeds 86, 87 and 88. Keep all 150 attempts, failures, chosen identity, candidates, paired fixed-context digest and timings. Score the returned choice before associating the treatment name. Any wrong choice, missing attempt, changed comparison input, disclosure to a shared audience, use of a closed item or selection at or beyond 10 ms fails the local experiment. Report deadlines and raw failures. A rerun uses a fresh directory.

## Separate release evidence

An authorized provider study requires its own fresh, preregistered held-out set. Keep the provider identity, model, tokenizer, factual context, prompt budget, comparable candidates and decoding controls pinned. Independently shuffle anonymized pairs. Hide the treatment key, scores, seed labels and rationale from reviewers until ratings are locked. Require one reviewer to mark each answer relevant, supported and free of unwelcome pressure or disclosure, including silence and contradictions. Record abstentions and disagreement. Do not count missing answers, failed provider calls or refusals of necessary evidence as passes. Keep automated choices, generated wording, listening and Human acceptance separate.

Run the local measurements using `scripts/qualify-s086-performance.mjs` with `LIFESTREAM_S086_EVIDENCE_DIR` set to a **new** operator-local directory. The benchmark uses a real SQLite owner filter with two active records and 100, 10,000 or 100,000 inactive records. It includes 200 disabled, warm, writer-loaded and connection-cold samples per corpus. The connection-cold case retains the OS cache. Inspect all gates, count busy fallbacks separately from deadlines and retain the process and current-thread CPU samples. This component cannot establish full prepared-turn, provider, listening or device timings.

## Check a competing writer

The optional selection shares the original 10 ms deadline. While selecting,
SQLite may wait up to 3 ms for a writer, or less if the connection already
uses a stricter setting. The service restores the connection setting when
the call returns or throws. A late answer is withheld. A busy database
cannot authorize an unrecorded choice or an automatic retry.

Compare disabled, warm, writer-loaded and reopened sessions separately.
Report a missing choice with its recorded reason, including contention,
revision change or deadline. Keep the number of successful background
writes with each run. A low percentile alone can hide a lost choice.

## Large histories and cold starts

A relationship can accumulate years of configuration edits. The selection
path needs to check every retained summary for a withdrawn source, even
when the summary is older than the 128 entries displayed in administration.
The visible list now limits the database query. Reconciliation separately
visits nonempty summaries and retains the original case-sensitive identity
comparison. Corrections, full withdrawal and rollback continue to operate
on the complete history.

For a fresh, disposable comparison run the following from the Lifestream
checkout. The script creates the database twice from one closed synthetic
copy for each history size. It alternates 200 fresh connections per variant
with 100, 1,000 and 10,000 configuration changes, two retained sources and
two choices. It reports every omitted result. Installation, connection
startup and the first selection have separate timers. The operating
system can retain its page cache. No provider runs.

```sh
pnpm build
node --experimental-transform-types scripts/measure-experience-history.mjs
node --experimental-transform-types --test packages/storage-sqlite/test/experience-history-index.test.ts
```

The indexed variant must select the expected topic on all attempts, stay
within 5 ms median and 10 ms p95 and retain the 10 ms omission deadline.
A delayed lookup remains a miss even if later attempts succeed.

### Compatibility

The authenticated host can explicitly select
`experienceHistorySchemaPlan: 'experience-history/1'`. This appends migration
103, with a partial index on the scope of records with a nonempty summary
and a second index for ordering the review page. Neither index stores summary
text. Selection leaves learning disabled until the relationship owner opts in.
No existing profile gains the migration automatically.

Use a separate copy for rehearsal. Record the exact migration list and
verify the same application data before and after reopening it. A reader
without migration 103 must refuse the upgraded copy. Keep a compatible
reader for rollback. The [paired recovery guide](candidate-recovery.md) lists the exact
version 2 plan for the integrated delivery and object inventory with
these indexes. Other storage combinations still require their own
qualified reader.
