# Discovery and optional conversation memory

## What appears in a conversation

Ordinary replies use the current relationship’s approved baseline and corrections. Discovery may add a small, attributed, time-limited detail. The normal path never starts research. Disabling Discovery or missing its selection deadline keeps the baseline available. The current user’s correction takes priority over an earlier suggestion.

If a lookup reaches its 10 ms deadline, the current reply uses only its
ordinary authorized context. The timing diagnostic records the omission.
The next request checks Discovery again, even with the same question.
The same applies after an index error. A successful search with no
matching detail may still be reused within the original limits.
A missed lookup cannot shorten an unrelated reply or extend a real source
expiry. If a source was included, its own deadline and withdrawal rules
still apply.

The initial research choice is **Provided only**. No setting grants internet access. A preparation request must pass topic, evidence, source, authorization, freshness and resource checks. These are checked again before publication. An exclusion withdraws the affected source. A tentative explanation remains a suggestion until separately reviewed.

The reference limit is eight charged jobs per relationship per rolling 24 hours with one active background job. A retry with the original key and unchanged request returns the existing receipt. Reordering references, changing a local claim ID or submitting the same evidence with a fresh request key does not create a new source snapshot. A changed source revision is evaluated as new work. Failed and cancelled jobs retain their charge across restart. Restoring authority requires its own review.

## Recall limits and fallback

The opt-in semantic selector reads only active records already approved for this account, Assistant and relationship. It validates the inventory, checks each proposed ID and revision, and revalidates the original source and authority before use. A selected memory retains its provenance and uncertainty. The model can suggest relevance only.

- Up to 240 eligible records can be evaluated in up to eight batches. Each batch permits at most 32 records and 24,576 serialized bytes. A separate final ranking may use only references offered by those batches. Individual requests are bounded to 32,768 bytes and responses to 4,096 bytes.
- If the inventory cannot be proven complete, a batch or rank request is too large, a reference is duplicated or foreign, or a source changes, the selector declines. It never substitutes the first few records. A cache hit requires current source, scope, policy, provider and expiry.
- The ordinary conversation read has its own bounded capacity. On overflow it omits the optional memory set and reads active reviewed corrections separately through the lifecycle index. An inspection entry named `memory:optional-inventory` explains the omission. Review capacity for mandatory information and other administrative operations remains enforced.
- Idle mode makes zero foreground selection calls. An optional, explicitly configured preparation window measures elapsed time as well as timer cancellation, including synchronous work. A budget miss cannot authorize late output. After admission, normal source and privacy checks still apply. Diagnostics count actual provider calls for that attempt separately from earlier cache preparation.

## Local verification

Build first. Use a clean detached source checkout for timing runs. Put the report at a new private path. Use an isolated synthetic database and record competing activity.

```sh
pnpm build
node --experimental-transform-types --test --test-concurrency=2 apps/server/test/memory-continuity.test.ts apps/server/test/semantic-memory-context-host.test.ts packages/storage-sqlite/test/memory.test.ts
node --experimental-transform-types --test --test-concurrency=2 apps/server/test/discovery-analysis.test.ts apps/server/test/discovery-selection.test.ts apps/server/test/understanding.test.ts packages/storage-sqlite/test/understanding.test.ts
node --experimental-transform-types scripts/benchmark-discovery-local.mjs --output "$PRIVATE_RUN/lookup.json"
```

The benchmark uses 200 matched lookups per condition and 100, 10,000 and 100,000 synthetic candidates. Compare disabled, warm, background writer and cold connection runs. Check both the 5/10 ms selection distribution and the 15/40 ms total local read. Retain any deadline miss, missing detail, cancellation or failed attempt. The optional lookup drops late details at 10 ms even if p95 stays below that limit.

The provider and acoustic comparison remains separate. Use the same hardware, tokenizer, prompts, source revision, concurrency and randomized order. Preserve [the absolute response limits](assistant-acceptance.md) and require increases in p95 no greater than 50 ms to the first useful token, 75 ms to the first audible word and 10 ms to audible stop. A local lookup benchmark cannot establish those three outcomes.
