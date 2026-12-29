# Fresh visual context in a conversation

The camera and the Assistant's conversation run independently. An admitted frame can update the next eligible turn. A later frame never rewrites an already prepared prompt. Current visual data does not authorize a tool, establish identity or imply that a room is empty.

## What reaches a reply

- Scene evidence expires six seconds after the earliest credible capture time. The ephemeral grouping cache retains no more than 32 observations and 32 KiB per session, for at most 60 seconds from capture.
- The host includes at most eight observations, 8,192 UTF-8 bytes and 2,048 tokens in the existing conversation allowance. The default local counter uses UTF-8 bytes as a conservative token bound. A deployment can supply a synchronous local `countVisualTokens` for its configured tokenizer. Missing, invalid or over-budget counts omit optional detail. No selection starts an additional provider call.
- The conversation section stays untrusted. Separate appearance, inference, capture time, limitations and uncertainty survive selection. Explicit visual questions may revisit fresh evidence. Requests to withhold commentary take priority over image keywords.
- Asides require engagement. Current subject overlap can select relevant details. A new object in direct contact with a participant can also become eligible when a recent, independently captured preceding view did not show that contact. The comparison uses the same session, scope, lease and provider. It makes no automatic motion or identity claim. The conservative language filter is a selection aid for English descriptions. It cannot assess model quality.
- Completed use suppresses a repeated appearance even when a new frame changes IDs. A changed group cannot reintroduce an already exposed item. A renewal, cache expiry or transient capture restart in the same session does not grant a fresh aside. A separate session has independent suppression. The 30-second interval is charged on completed use. Preparing and then cancelling a turn does not spend it. Only bounded opaque digests and timing data survive an image refresh. At the session limit, further unsolicited details are withheld.

## Audience change and recovery

A count expires within two seconds of conservative capture. An entrant, missing count, obscured coverage, expired evidence or lost authority restricts private delivery. A still-fresh nonprivate scene may remain usable for a new group-safe turn. The same private prompt cannot be reused. One person in view cannot reauthorize disclosure. A new, current and independent qualification of the owner and coverage is required.

The software playback test in `apps/server/test/audio.test.ts` connects the audience reducer, queued private audio, playback-stop request and exact endpoint settlement. It records the synthetic capture interval, measured admission-to-restriction and admission-to-stop-request deltas separately. It does not measure a hardware device or audible stop. Browser device checks, provider recognition, blinded relevance, physical audibility and Human acceptance require separate evidence.

Run `pnpm build` and `node --experimental-transform-types --test packages/runtime/test/visual-context.test.ts apps/server/test/{visual-context,visual-turn-evidence,visual-input,audio,audience}.test.ts`. To withdraw the feature, stop the bound camera and remove the deployment binding. Retest ordinary conversation, old-session rejection and the separate audience qualification before restoring access.
