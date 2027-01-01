# Locating delays in an Assistant reply

The software comparison runs one new local account and a synthetic voice
per condition. The request is a frozen spoken question, with a scripted
transcript, a fixed inference response and the matching prerecorded reply.
It uses the application's authenticated audio endpoint, context assembly,
speech queue, delivery journal, browser playback owner and stop handling.
The connected cases use a separate disposable Studio and its actual
published Gateway. No provider is selected for the installation.

## Conditions

| Name | Work during the measurement |
| --- | --- |
| `standalone` | Assistant, history and bounded recall with no World adapter |
| `connected` | The same setup plus a local Studio with a synthetic inventory source |
| `worker` | Connected setup with a worker repeatedly reading 64 retained synthetic visual episodes from an independent in-memory store |
| `history` | Connected setup with 256 additional retained messages through the selected history owner |
| `backup` | Connected setup with the application database's online SQLite copy during each preparation. Each copy is opened and checked, then removed. This measures local storage contention only. |

Use identical frozen audio for all five groups. The instrumented test process
keeps only counters and relative times. It never exports a token, a source
address, a message, a recording or a session identifier. Each attempt has
one ordinal inside a named condition and run. An unavailable reply remains
failed. If that session cannot continue, the remaining attempts are
censored. They do not disappear from the denominator.

## Procedure

Start from clean composition, Lifestream and PWCE revisions. Use Node 24
with the application built, a local Chrome installation and the reviewed
Playwright module. Use an owner-private directory outside Git. Follow the
local fixture preparation in [visual conversation qualification](visual-conversation-acceptance.md)
for the synthetic PCM inventory and its SHA-256 digest. No camera is needed.

From the composition root use the following command. Record the current
full commit IDs before invocation. The output directory must be new.

```sh
umask 077
node --experimental-transform-types orchestration/scripts/qualify-turns.mjs \
  --composition "$COMPOSITION_REV" --lifestream "$APPLICATION_REV" \
  --pwce "$WORLD_REV" --recordings "$SPEECH_FIXTURES" --digest "$SPEECH_DIGEST" \
  --pairs 24 --inventory refreshed --output "$PRIVATE/turns"
```

Run a second series in another directory with `--inventory single`
(the default). That control has one inventory sample at startup. It must
be allowed to age. The alternative `refreshed` condition explicitly asks
the same synthetic source to report the same inventory at a new revision
before the next turn after 12 seconds. The source stamps the actual
observation. A lost source cannot report again. The report lists sample
counts and the turns before which sampling occurred. A refreshed run
requires current inventory in every connected attempt. A qualified
response describing stale data is still marked stale.

The producer's 30-second stream lifetime, the inventory's 30-second
evidence lifetime and the one-second reuse limit are separate. A new
turn can reopen an idle stream after 20 seconds with the processed
cursor, then read fresh values. Active users hold that stream until
they finish or lose eligibility. A cache hit with 800 ms or less left
is declined before turn preparation. Spoken context excludes a site
with at most three seconds of evidence or authority life left. This
allowance covers the 1.5-second first-word target and 1.5 seconds of
speech. Other usable sites can still contribute with partial coverage.
A turn with no eligible site continues with explicit unavailability
and is excluded from positive coverage. Expiry, a lost connection or
withdrawal during actual speech still invalidates the dependent output.

Read `plan.json` first. The first ordinary turn is the cold interaction
after fixture preparation and sign-in. It does not imply cold OS caches,
a model load or a cold credential store. Each scored pair has one ordinary
warm turn and a second warm turn interrupted after rendering starts. The
scorer requires at least 20 warm observations for a p95. Keep the cold
result, failed checkpoints and actual load counts alongside all reports.

## Concurrent desktop input

When a person controls a connected desktop, voice startup gives the
display driver a short opportunity to return its input acknowledgement
before synchronous preparation resumes. The three ordinary opportunities
fall after transcription, between reservation and context assembly, and
before checking the prepared input. The server requests a 2 ms timer at
each of those points only when a decoded viewer holds human control.
Scheduling can take longer on a busy system. Include that time in latency
measurements. A passive observer, closed viewer or Assistant task by
itself does not request the timer.

The last preparation check also chooses the delivery lookahead for this
reply. With an active desktop controller, a ready speech producer can
start immediately and send packets up to 250 ms ahead of their start
times. Ordinary playback retains 1,500 ms of lookahead. The producer
queue keeps its own limit. A slow producer is never rushed and the
pacer neither discards nor reorders samples. A wait is cancellable and
every packet must still clear the current input, timing and output
checks. The hint does not poll the controller during playback.

The scheduling check reads a local yes or no. It makes no host call and
cannot grant access. Stop, a changed audience and expired or withdrawn
authority still take precedence when work resumes. There is no such timer
on individual playback frames. Use the [desktop procedure](desktop-performance.md)
to compare input delay and speech under the same load. Keep the single
controller, concurrent speech and additional rendering workloads separate.

The server can reuse a compiled SQLite statement on the same connection
for session end, chat selection, Assistant access and endpoint checks.
Each use still reads the current rows. Daily checks read registration and
binding again after the audience decision. Switching chats, removing
access or ending the session takes effect on the next check, including
during a reply. A bounded audit observes both preparation and execution,
so keep diagnostic runs separate from timing runs. Count preparations and
executions independently when comparing CPU work.

## What the clocks mean

- The browser clock starts at final utterance commit. Input frames have
  already been sent. The interval to recognition includes transport,
  admission and queueing. Recognition completion, context preparation,
  prepared relationship reads, recall, World preparation, first useful
  response token, synthetic PCM, the first browser frame and the first
  nonzero rendered block remain distinct.
- The two monotonic clocks are aligned with the shortest round trip before
  and after each series. Compare small changes with the reported uncertainty.
  For a live Gateway request the HTTP timings end at receipt of headers.
  The enclosing preparation includes validation, the bounded read and
  currentness checks. Those durations overlap. Do not sum them as separate
  delays.
- The client measures local interruption at the output owner. Separate
  times track receipt at the synthetic producer and the return control
  message. Starting with report version 1.2.0, the observer counts late
  frames and lets the application handle them. Each must reach the
  production receiver with its original retired trace, leave no source
  active and schedule no playback. The terminal check requires a quiet
  software player. Earlier versions counted late packets in the harness
  and provide no proof that the application discarded them. The human listening rubric in
  [Assistant acceptance](assistant-acceptance.md) remains independent.
- Use the original token and prepared-read budgets. The render and local
  stop comparisons are software indicators only. Physical first-word and
  stop timings stay empty. No improvement changes an absolute miss.
  If setup calls dominate a deployment, compare against a partitioned
  candidate with identical bindings, authority lifetimes and contract
  pins, including withdrawal during use. This comparison changes no
  Gateway cache or authority rule.
