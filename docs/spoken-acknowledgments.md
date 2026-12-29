# Spoken acknowledgments

An acknowledgment is a short pre-rendered sound for an accepted spoken turn. It does not report the outcome of an action. It never starts capture, creates a new conversation turn, or replaces the actual answer.

## Configure and review

Open **Saved voice** and review **Spoken acknowledgments** for the selected Assistant. Check the number of available clips and compatible motion tracks. Enable preparation only for the intended voice, language and delivery settings. The default expiry is five days. Keep a clip indefinitely, extend its expiry, or remove it using the current revision. Changing the voice invalidates incompatible clips, including favorites.

Background maintenance runs at startup, after relevant changes and hourly. It visits enabled catalogs in pages of 128. The target is five complete, distinct clips, each at most eight words and three seconds. A missing provider or unqualified priority setting keeps the actual ready count visible. Repairing motion from valid stored audio preserves the original expiry.

Expiry makes an existing clip eligible for replacement. Maintenance replaces at most the oldest eligible clip per UTC day after the new clip is ready. It rechecks the oldest clip, current revision and date at publication. A backward clock cannot grant another rotation. Disabling playback preserves stored favorites.

## Playback behavior

The endpoint fetches and validates compatible clips before use. A cold cache skips the cue. In lookup-only mode the default delay is 400 ms and the configurable range is 150–500 ms. A fast answer skips the cue. The first response audio stops or supersedes the cue on the same audio clock. Duplicate callbacks or interrupted refreshes cannot restart playback. Loss of session or audience authority clears the cache.

Use the following checks with a built local application, the test profile, an installed Playwright module and Chrome.

```sh
node --experimental-transform-types --test --test-concurrency=2 apps/server/test/acknowledgments.test.ts apps/server/test/grounded-ack-host.test.mjs apps/server/test/audio.test.ts
node --experimental-transform-types --test --test-concurrency=1 apps/control-web/test/acknowledgments.test.mjs apps/control-web/test/lookup-acknowledgment-browser.test.mjs apps/control-web/test/acknowledgment-admin-retry.test.mjs apps/control-web/test/acknowledgment-renderer-capability.test.mjs
```

The acknowledgment must stop at exactly the scheduled response start.
Check the stop, handoff and answer timestamps for equality. Compare the
browser's reported audio time at the callback separately. A callback that
rounds down by floating-point precision may describe the same sample.
The check requires both the same sample and a difference within that
precision. A callback a full sample early fails. Preserve the raw times
and rate on failure.

Record scheduled cue onset, actual response audio and observed interruption separately. The [listening plan](assistant-acceptance.md) covers delivery and naturalness on each selected physical endpoint. Leave those decisions open until a listener evaluates the selected configuration.
