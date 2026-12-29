# Integrated Assistant qualification

Version 1, December 23, 2026. Use this plan before collecting a listening score. Keep software, model, endpoint, timing and listener decisions separate. A change to the deployed source, effective profile, voice, renderer, physical route or model requires a new record for the affected claims.

## Review a definition

In Control, select the Assistant, open **Assistant profile** and choose **Import definition**. Select a JSON definition or the selected Assistant’s profile export, up to 2 MiB. For a multi-revision export the preview uses its latest saved revision, which may be a draft. A partial file preserves unmentioned fields. Review the current and proposed values. Cancel leaves the profile unchanged. **Save as draft** writes a new revision. **Apply changes** is a separate activation. Reopen on conflict or an unconfirmed write, then inspect revision history before trying again.

A minimal unbound definition may look like this.

```json
{
  "displayName": "Example Assistant",
  "corePersona": {"identityStatement": "Explain unfamiliar terms briefly."}
}
```

This is synthetic test data. Import profile settings only. An export with a different Assistant ID is rejected. Use the host’s voice and appearance controls for local assets and bindings. The export omits memory, tool grants, authority and credentials. Keep exports private. Retention and deletion of downloaded copies remain with their owner. Preparing a rollback also produces a draft and leaves the active revision in place until applied.

## Reproduce the software checks

Build with Node 24 and the frozen lockfile. Supply an installed Playwright module and Chrome. Run from a clean source checkout. Keep timing files, identification keys, developer machine settings, private profile data and any raw media outside the repository.

```sh
pnpm build
node --experimental-transform-types --test apps/server/test/assistant-continuity.test.mjs apps/server/test/assistant-response-budgets.test.mjs
node --experimental-transform-types --test --test-concurrency=1 apps/control-web/test/assistant-journey.test.mjs apps/control-web/test/endpoint-configuration.test.mjs
node --experimental-transform-types --test packages/performance/test/assistant.test.ts scripts/qualify-assistant-experience.test.mjs scripts/voice-evidence.test.mjs
node --experimental-transform-types scripts/qualify-assistant-fixture.mjs > "$PRIVATE_RUN/assistant-timing.json"
node scripts/qualify-assistant-experience.mjs "$PRIVATE_RUN/assistant-timing.json"
```

The fixture executes one cold and sixty warm submissions through the voice session. It uses scripted providers, an in-memory prepared view, simulated output, a delayed local read and no hardware. It observes offer time, accepted frames and stop requests. Its expected timing verdict is `incompleteEvidence` (exit 2). Exit 1 means a missed objective or failed attempt. Exit 3 rejects a malformed report. Exit 0 confirms only the recorded measured objectives. Review the environment, trace provenance, sample counts and any missing observations even on exit 0. A JSON label cannot attest to a real microphone, loudspeaker or selected model.

For browser endurance, use the isolated test host, set `VOICE_TEST_URL` to its Control conversation page, `VOICE_FIXTURE_PCM` to a private 48 kHz mono signed-16 synthetic phrase, `VOICE_EXPECT_TRANSCRIPT` to the expected recognition pattern and `LIFESTREAM_VOICE_ARTIFACTS` to a new private directory. Run `VOICE_SOAK_SECONDS=1800 VOICE_NEGATIVE_SECONDS=600 node scripts/soak-browser-voice.mjs`. Check background noise for false turns, later replies, barge-in, reconnect, transcript matching, zero scheduling gaps, no duplicates and no late samples. The input window closes at the scheduled boundary. A final drain accounts for work already in flight under the original turn deadline. Retain the earlier failed or censored runs. A generator terminal and a locally interrupted playback can both occur for one turn.

## Timing protocol

Use the closed input format in [the measurement code](../packages/performance/src/assistant.ts) and [the example collector](../scripts/qualify-assistant-fixture.mjs). Register the run ID, time, image, code and contract revisions, environment, provider location and revision, settings digest, audio format, concurrency, endpoint, power mode, input inventory and intended number of attempts before the run. Use a single monotonic time domain per interaction. Correlation without clock alignment does not justify subtracting timestamps across machines.

- Measure from the end of the user’s turn. Capture STT request, first partial if available, commitment, prepared read, inference request, first useful token, safe segment, synthesis request, first PCM, endpoint receipt, first sample, first audible sample of the answer word, interruption, stop and terminal outcome. The fixture uses input commit as its synthetic reference. Measure the physical turn end independently on an eligible device.
- Score warm ordinary turns separately from tool work. Include warm barge-ins with the same no-tool speech workload. Keep cold distributions, queue times, attempted counts, dropped speech, gaps, duplicates, failures, timeouts and censored observations. Use nearest rank and at least 20 samples to compute p95. A larger scenario minimum still applies. Keep absolute misses when reporting paired improvements.
- Supply the first useful token after framing, the first audible answer word, and audible stop only from the appropriate observation. A cue, server send, frame acceptance, player scheduling or stop command cannot substitute. Record slow-tool offer, actual acknowledgment and result separately. Capture renderer request and applied-state acknowledgment from the same active revision.
- Require these p50 / p95 ceilings in milliseconds. First useful token 450 / 800. First audible answer 900 / 1,500. Barge-in to audible stop 150 / 250. Slow-tool acknowledgment 700 / 1,200. Local prepared read 15 / 40. Renderer apply 50 / 100. Missing audio measurements remain open even when a software path meets its own budget.

## Listening plan v1

Before listening, pin both profiles privately, the approved reference voice, the comparison revision, output levels, devices, renderer state, audio route, mode-to-expression mapping and listener instructions. Calibrate with known good, degraded and wrong-voice samples. Blind the ordering of reference and candidate. Keep the same inputs and replay conditions across both passes and every selected endpoint. Include the original and long passages in [the stabilization corpus](../scripts/voice-stabilization-corpus.json), plus the following fixed lines.

| Mode | Test line |
|---|---|
| Neutral | The blue folder contains seven pages. |
| Conversational | Shall we start with the short version? |
| Reassuring | Your draft is here. Take your time. |
| Concerned | I lost the connection. Please check the display. |
| Celebratory | You finished the final step. Well done! |
| Warning | The last change is still pending. Check it before continuing. |
| Emergency | This is a simulated alert. Please acknowledge the test. |

Run continuous speech, two handoffs, an interruption midway through a sentence, an acknowledgment overtaken by a reply, standalone voice loss and independent renderer loss. Confirm text remains available where supported and recovery starts only with current scope and ownership. Use neutral fixtures unless private material is separately approved. Keep devices and outbound effects isolated during simulations.

Record each axis per line and per endpoint. Use 1 for unusable, 2 for a serious issue, 3 for a noticeable distraction, 4 for a minor issue and 5 for consistent delivery. This proposed local rubric requires calibration and review before it supports an acceptance decision.

| Axis | Required observation |
|---|---|
| Identity | Recognizable approved speaker throughout the line, across the long passage and after a handoff. |
| Intelligibility | Correct words, numbers, negation and intent on first hearing. Record any omitted or altered words. |
| Expression | Tone and emphasis fit the authored persona and requested mode. No pressure to respond or inappropriate alarm. |
| Continuity | No overlap, clipped onset, duplicate phrase, abrupt change in identity or stale continuation after interruption. |
| Naturalness | Comfortable pacing, breaks, pronunciation and prosody without clicks, buzz or unstable volume. |
| Synchronization | Speech and visible motion agree throughout, including final mouth closure, interruption and restored playback. |

Require at least 4 on every applicable axis for each scored item, no speaker substitution, no meaning-changing omissions, no stale output and no missed critical alert words. A voice-only session carries no visual score and cannot qualify a visual profile. Keep disagreements, unavailable items, calibration notes and repeated attempts. Obtain the actual listener's explicit decision for the exact configuration. Leave the decision pending until then.
