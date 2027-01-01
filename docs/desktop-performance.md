# Measuring the hosted desktop

This procedure measures the selected Linux image and the installed browser
through the signed-in Daily application. It uses disposable accounts, the
qualified loopback TLS edge, an isolated Chromium page and an offline media
source. It does not need an account password, physical microphone, camera,
speaker, public port or outside site. No browser certificate is installed.

Use the paired composition checkout and its [host procedure](desktop-container-qualification.md).
Build Lifestream first. Use Node 24, the reviewed host image digest and an
installed Playwright module. Set `OUT` to a new private directory outside
both checkouts. Set `DESKTOP_QUALIFICATION_MODULE` to the absolute path of
`orchestration/deployment/desktop/browser-qualification.mjs`. Set
`DESKTOP_QUALIFICATION_IMAGE` to the immutable image ID and `PLAYWRIGHT_MODULE`
to the installed module. Select the installed browser with `DESKTOP_TEST_ENGINE`
and, where appropriate, `DESKTOP_BROWSER_PATH`. The default selects Chrome.

Run the following from Lifestream, once for each selected condition. Use
a new output path per attempt. Inspect the test exit code and the separate
scoring exit code. A successful recording can contain a failing measurement.

```sh
umask 077
export DESKTOP_MOTION_SECONDS=610 DESKTOP_INPUT_COUNT=210
export DESKTOP_LOAD_PROFILE=loopback-baseline
export DESKTOP_MEASUREMENT_OUTPUT="$OUT/$DESKTOP_LOAD_PROFILE.json"
node --experimental-transform-types --experimental-vm-modules --test \
  --test-name-pattern="displayed motion" apps/daily-web/test/desktop-session-browser.test.mjs
node scripts/qualify-unified-desktop.mjs probe "$DESKTOP_MEASUREMENT_OUTPUT"
```

By default the viewer uses the browser's selected output. Record this
route even if it fails the budget. An additional comparison may select
`DESKTOP_QUALIFICATION_OUTPUT=browser-silent`. Only the isolated viewer
uses the browser's silent rendering destination. A missing, unsupported
or mismatched selection fails that trial. This cannot establish results
for the default route, foreground speech, a physical output or a listener.
Compare the actual output timestamps in both trials. Never subtract a
reported device delay from the measured difference.

| Condition | What the runner must demonstrate |
| --- | --- |
| `loopback-baseline` | One active controller with explicitly enabled sound and no competing suite |
| `loopback-constrained` | Each downstream desktop connection has a ceiling of 160,000 bytes/s. Input, HTTP, voice and renewals keep their usual routes. |
| `loopback-slow-observer` | A second signed-in view decodes first, then drops to 1,000 bytes/s. Require blanking, zero input and the original control lease. Repeat with fresh attachments. |
| `loopback-foreground` | Another disposable member submits the same prerecorded foreground request on each input interval. Verify rendered sound and sample accounting. |
| `loopback-foreground-competing` | Repeat while another signed-in Daily view renders an original animated sample and a worker reads synthetic retained history. Count drawings and completed reads. |

For foreground trials, set `DESKTOP_SPEECH_DIRECTORY` and
`DESKTOP_SPEECH_DIGEST` to the frozen directory and inventory digest used
for the local visual conversation comparison. The loader checks each
phrase and its PCM digest. The request goes through the production
authenticated audio service, queue, streaming reply and Daily playback.
Recognition, generation and synthesis are controlled. No production settings
are changed. Use a private output path and the identical inventory for
the speech-only reference.

```sh
DESKTOP_SPEECH_COUNT=210 DESKTOP_SPEECH_INTERVAL=2900 \
  DESKTOP_SPEECH_REPORT="$OUT/speech-only.json" \
  node --experimental-transform-types --experimental-vm-modules --test \
  --test-name-pattern="isolated foreground speech" apps/daily-web/test/desktop-pressure.test.mjs
```

## Reading a result

- The 30 fps source draws a checksum, millisecond timestamp, sequence and
  input counter into the actual picture. A trusted key event starts the
  source and is reported separately. Each later event needs a distinct
  visible counter. The viewer samples rendered pixels on presentation.
  The host must still report the original controller at the end of the
  window, after transfer of the bounded numeric snapshot and after saving
  the result. Keep a failed host check even if timing metrics were saved.
  The first and final counters must also decode from screenshots
  of the visible pane. Missing, offset or clipped video invalidates
  the result. End-to-end input timing uses one browser clock. Frame age includes the
  measured host offset with the worst of the initial and final uncertainty used for the run
  plus drift. For each matched key, the report also splits the end-to-end
  delay into the time to the first changed source picture and the time
  from there to the visible viewer frame. Report these distributions
  separately. Adding two percentiles cannot recover the end-to-end
  percentile. The report includes missed source frames, transmitted payload
  and any available local decoder samples.
- A repeating audio buffer carries eight different tones with one pulse
  per second. The source ties its visible flash and identity to its own
  playback clock. An isolated observer reads peak level and crossing counts
  in approximately 5 ms windows. It never sends PCM to storage. The
  browser's output timestamps relate decoded sound to displayed video.
  Render discontinuities remain gaps. Missing messages invalidate the
  clock. The observer waits at most one second for an output timestamp
  after connection before starting its first interval. The viewer gets
  eight seconds after the independent starting key to provide a first
  observation. A silent source can leave the decoder dormant until then.
  The report records this wait and the first observed signal separately.
  The complete timed input and playback window starts after this check. Loss of a timestamp after startup still fails the
  check. The nearest matching identity can be used only once. An unmatched
  interior sound or picture fails the trial. Edge pulses without a full
  observation interval are counted separately from matched pairs.
- The resource meter reads cumulative CPU use and memory for this container
  and CPU ticks for the streaming processes. Client decode timing is the
  client's mean for each reporting interval. Frame callbacks may omit the
  optional per-frame measurement. These counts cannot isolate a hardware
  encoder or establish a provider's inference cost.
- Count packet rejections before decoding separately from worklet queue
  drops and underrun samples. If a full queue is reported, the approved
  playback worklet can provide a fresh status after 20 ms, at most 16
  additional requests per 500 ms. Admission remains with the native client.
  A silent or retired viewer cannot run the observer.
- For each browser and condition require at least 600 seconds and 200
  inputs. The budgets are p95 input at most 150 ms, p95 frame age including
  clock uncertainty at most 250 ms, at least 25 delivered frames/s, maximum
  audio gap at most 250 ms and maximum absolute sound/picture skew at
  most 100 ms. The foreground comparison reports first nonzero rendered
  blocks and all scheduled gaps. Keep the first turn separate. Compare
  warm render times against 900 ms median and 1,500 ms p95. A missing
  foreground scheduling measurement or a gap above 250 ms fails the
  foreground check even when every expected sample eventually plays.
- For each scheduled observer or foreground request, the recording keeps
  the corresponding one-based input number, the elapsed time and a short
  outcome. The summary lists individual failures under `attemptOutcomes`.
  A busy foreground owner, a reply that never became available and a
  sample mismatch are distinct. Unclassified errors stay unclassified.
  A failure still counts even if the next request succeeds. Earlier
  recordings report totals and the first error only. Do not infer every
  cause from that first error.
- Keep all failed attempts and missing samples in the index. The software
  rendering clock cannot prove physical audibility or the time of the first
  intelligible word. An emulated CPU or local loopback result cannot
  establish the stable LAN target, concurrent real inference, device
  performance, perceptual quality or Human acceptance.

## Trace a sound interruption

Repeat the affected synthetic workload in a separate output directory
with `DESKTOP_TIMING_DIAGNOSTICS=1`. Keep the first measurement. This
option records when native packets arrived at the host connection and
at the sound-enabled viewer. Both observers run only in the measurement
test. The player, queue limits, input deadlines and scorer stay unchanged.

Read `deliveryTimeline` in the private measurement file. Times are in
milliseconds relative to the start of the original recording window.

- `source` observes the application end of the host stream. `viewer`
  observes message delivery in the page, before decoding. Each leg
  separates audio and video. `packets` includes startup. `gaps` lists
  start and end offsets for intervals over 50 ms inside the window.
  At most the 256 longest per channel are retained. `omitted` counts
  the excess. An absent observer or a backwards clock fails the
  diagnostic. No addresses, socket arguments or media bytes are saved.
- `largeVideo` lists the arrival offset and byte length of video messages
  at least 8,000 bytes long at each end. At the 160,000 bytes/s test limit
  that size uses 50 ms of link capacity. Both observers retain the first
  768 such messages per attachment, then exclude out-of-window samples.
  Check `largeVideoOmitted` before comparing them. Equal sizes need not
  identify the same message. No compressed frame or sound bytes are saved.
- The stream can split one picture across smaller messages. On both
  legs, count a split update once its last piece arrives, excluding the
  two-byte header of each piece. `splitVideo` lists first and last arrival
  offsets, total length and piece count for large split updates entirely
  within the window. It shares the 768-update bound with `largeVideo`.
  `pieces` counts fragments received, sequences completed, discarded
  observations and whether there is an unfinished sequence. A gap in
  coverage or a partial update limits what can be inferred from counts.
  These counters never reassemble content. Older reports without
  `pieces` counted only the unsplit messages.
- `inputStarts` lists the input number and key time inside the window.
  Use its original number to find the matching display delay in a complete
  run. The startup key is excluded. Overlap with a large message can
  suggest a transport delay. It cannot establish causality or replace
  the input or synchronization score.
- `challenges` lists the input number and actual start and end offsets
  of each completed measurement interval, including unsuccessful attempts.
  `stalls` gives the test process's late timer intervals. `signalGaps`
  gives the rounded start and end of the output gaps from the playback
  meter. The original lists of delays and output gaps are bounded to 80
  and 300 observations. Use the independent score for maxima.
- Each `queue` entry contains a timestamp, the last reported buffer
  duration, packets rejected before decoding, underrun samples and
  dropped worklet packets. Missing values stay null. Reports can be older
  than the corresponding playback block.

Look for the first interval with missing packets. A continuous input
stream and a gap at the output warrant checking decoding and playback.
If both legs pause, inspect the host and the application's event loop.
A timestamp records when the callback ran. It cannot establish when a
packet reached the network interface or what a listener heard.
