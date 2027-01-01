# Daily, Browser and Desktop qualification

Use this guide to reproduce the local candidate or decide whether a deployment
can change its starting view. The active profile covers ordinary chat, the
Assistant presentation, a managed browser and the approved notes application.
It does not enable a general computer executor, background capture, arbitrary
applications, clipboard access, file transfer or a connection to an external
site. The original Control and packaged launch paths remain available.

Read the [qualification record](../implementation/evidence/LS-S103.json)
and the [rendered inventory](../implementation/evidence/unified-desktop-candidate.json)
before selecting a build. A pass applies only to the listed case, versions
and environment. Preserve all earlier failures and all unqualified conditions.
No deployment, perceptual judgment or new Human decision is recorded here.

## Reproduce the seven journeys

Start from the exact revisions in the record. Use a clean build, one new
private directory per run and synthetic accounts. See [setup](candidate-desktop.md)
for the application, and use composition's `orchestration/deployment/desktop`
for the display, volume, private HTTPS and input guard. The browser tests in
`apps/daily-web/test` set up their own disposable installations.

| Case | Exercise | Required observation and entry points |
| --- | --- | --- |
| 1. Ordinary member | Sign in, send text, start and stop a test voice turn, reload, search an older message, pin, rename, archive, restore and resume. | The correct saved turn and original chat return. Search on a narrow screen clears when protected. See `desktop-journeys.test.mjs` and [interrupted sends](conversation-delivery.md). |
| 2. Activity layout | Select Assistant, Browser and Desktop. Expand and enter or decline fullscreen. Return by keyboard and repeat in a narrow window. | The selected presentation only appears on Assistant. Chat, drafts and control status survive layout changes. See `desktop-activity-browser.test.mjs` and the running viewer in `desktop-session-browser.test.mjs`. |
| 3. Change of control | While the Assistant is working, take over, edit the page, return control, review the changed submission and interrupt a held key. | One controller at most. Require a fresh observation, a newly approved write, one submission and neutral controls on loss. Reconnect as an observer. See `desktop-session-browser.test.mjs` and the server's `desktop-session-control.test.ts`. |
| 4. Account repair | In the original administrator account, switch to the signed-in member. Send an attributed reply, correct a memory, inspect it, change the member's profile and take over that same desktop. Return from fullscreen. | Both identities remain attributable. The member can still observe. Input is released, the old frame is gone and the administrator's original conversation returns. See the administrator case in `desktop-session-browser.test.mjs` and `administrator-workspace-browser.test.mjs`. |
| 5. Restricted administrator | Use an Assistant-scoped administrator, stale account reference, retired session generation and revoked role. Exercise protected reads and actions. | No global switch or inherited credentials. Old media, input, approvals and interactive results cannot follow a switch. Check `apps/server/test/{admin-access,effective-subject-http,administrator-grants-http,administrator-repair-http,desktop-session-http}.test.ts`. |
| 6. Migrated setting | Open a saved link, change a draft from two sessions, lose an acknowledgement and inspect the original operation. Reopen after a conflict. | Revision and saved state agree with the canonical owner. A draft stays inactive. See `settings-families-browser.test.mjs`, `settings-workflows-browser.test.mjs` and the [field map](unified-settings-migration.md). |
| 7. Host recreation | Write an ordinary file and browser setting. Recreate the host with the same owned volume. Test a second writer, display loss, guard failure, blocked sound, decoder loss, a cut stream and owner disconnect. | Only the right account can reopen the file. An unconfirmed stop prevents a new writer. A failed viewer does not establish display loss. See composition's `qualify.mjs`, `qualify-editor.mjs` and `qualify-failures.mjs`, plus `desktop-session-browser.test.mjs`. |

The chat tests start tasks from the selected conversation. Check the
browser's visible form before submitting, the original receipt on a lost
reply, and one recorded effect after confirmation. Decline and an expired
review must leave the form unsubmitted. Reopen an edited note to verify
the actual file. A prepared change is still pending. Follow the
[activity instructions](desktop-activities.md).

Also stop a request before its first word. When the original delivery
result is still pending, use **Check again** to look up that same request.
The saved interruption should replace its own empty placeholder. There
should be one interruption and one copy of the next reply. A nonempty
local prefix must remain when no saved text exists. A row from another
user, conversation, turn or modality must never replace the local copy.

Use the [pinned container procedure](desktop-container-qualification.md)
and [control procedure](desktop-control.md) when interpreting host results.
A synthetic host tests service behavior only. For the actual display, set
`DESKTOP_QUALIFICATION_IMAGE` to the selected local image digest and
`DESKTOP_QUALIFICATION_MODULE` to composition's absolute
`orchestration/deployment/desktop/browser-qualification.mjs` path.
Use an installed compatible browser and set `PLAYWRIGHT_MODULE` to the
absolute local module path. Select `DAILY_AXE_SOURCE` for the installed
accessibility library. Set `DESKTOP_ZOOM_TEST_BINARY` to a reviewed
Chromium binary that supports loading the disposable zoom extension.
Use a private output directory in `OUT`. Keep pressure runs separate from the
ordinary suites. Do not expose the application or open a user
profile to qualify it.

```sh
umask 077
node scripts/generate-unified-desktop-contracts.mjs --check
pnpm build
pnpm typecheck
pnpm lint
node scripts/ci-application.mjs verify
pnpm test
pnpm test:browser-surface
pnpm test:application-js
pnpm test:desktop
pnpm test:daily > "$OUT/daily.log" 2>&1
node scripts/qualify-unified-desktop.mjs settings "$OUT/daily.log"
```

### Check a real fullscreen window

A headless browser can decline a fullscreen request even when it reports
fullscreen support. For a separate windowed run, keep the same browser,
test accounts and pinned local Desktop image. Set
`DESKTOP_FULLSCREEN_WINDOW=1` for the three fullscreen journeys. Other
tests keep their usual launch mode. The setting opens a temporary browser
window and leaves the browser's permissions unchanged. Run one journey at
a time so that the window receiving the click can keep focus.

```sh
DESKTOP_FULLSCREEN_WINDOW=1 node --experimental-transform-types \
  --experimental-vm-modules --test --test-concurrency=1 \
  --test-name-pattern='real native viewer over|real fullscreen keeps|administrator uses the account|denied fullscreen keeps' \
  apps/daily-web/test/desktop-activity-browser.test.mjs \
  apps/daily-web/test/desktop-session-browser.test.mjs
```

Require all four tests to run. The three native paths must enter real
fullscreen. The refusal case deliberately denies the request on the test
page. Both identities must remain visible. Escape must restore the layout,
and **Return to my account** must work at 320 CSS pixels. Record each run
separately, including any denial, timeout or missing prerequisite.

### Check queued speech

Exercise a queued microphone burst alongside desktop control. The server
must service pending input between consecutive frames, including when the
recognizer can read every frame immediately. Verify both ordinary and
ordered capture. In the cancellation case the recognizer must stop before
the next frame, without generating a reply. In the uninterrupted case
every frame and the final partial sample count must arrive once, in order.

```sh
node --experimental-transform-types --test --test-concurrency=1 \
  apps/server/test/canonical-audio-history-http.test.mjs \
  apps/server/test/audio-long-utterance.test.mjs
```

For the phone tests, hold a synthetic speech packet at the provider.
Change access before any packet arrives, then repeat after exactly one
packet arrives. Release the held packet even after cancellation. Neither
run may emit that packet or claim completion. A text update alone cannot
tell whether an earlier audio packet is already on the wire.
With permission unchanged the same held packet and continuation must arrive.

```sh
node --experimental-transform-types --test --test-concurrency=2 \
  apps/server/test/personal-phone-{authenticated-session,composition}.test.mjs
```

Run the [sustained workload](desktop-performance.md) separately to measure
audio gaps and synchronization under load.

For a change to sign-in or control, also verify the active role journal.
A valid change of whitespace must still pass. A different authority revision,
a missing decision or a mismatch in any recorded approval must refuse the
request. Check the controller again after withdrawal. A repeated request
must reread the current source and account. See
`apps/server/test/effective-subject-http.test.ts`.

Check the test exit status before using the inventory. The parser requires
34 successful paths across 31 families and 22 successful destination links.
The two split families are 22 and 30. Check skips separately.

The member journey must actually obtain and release the isolated silent
track. A second case holds the playback clock stopped and requires a useful
error, an available editor, a complete text reply and zero microphone
requests. For the failure case alone, set `DESKTOP_TEST_NO_OUTPUT=1` on
an isolated host that has no working output device. That exercises the
browser's own pending clock. Do not use it to replace the successful
voice case. Clock startup has a five-second limit. Answering the browser's
permission prompt has no such limit. Use a new gesture after failure.
Reload also checks that the outgoing page stops making account requests
and that a delayed response cannot enter a retired view.

For the signed-in image tests, run the desktop browser test directly
with its explicit image and module selections. Record each installed
browser and its negotiated features. Check observation without sound,
sound by request, interruption, withdrawal and a new attachment. Losing
audio alone must leave the picture and current control available.
Use a separate run for physical assistive technology and the native
platform. An emulated browser engine alone cannot close that requirement.
Motion and speech loads require explicit selection and their own results.

## Check platform behavior with the person using it

Use the installed macOS browsers and native Windows x64 browsers in fresh
test profiles. Record the stable and previous major versions of Safari and
Chromium on macOS and Edge and Chrome on Windows where available. Record the
OS, assistive technology and version separately. A WebKit automation run
does not establish Safari behavior. Keep every unavailable combination open.

| Step | What the reviewer should observe |
| --- | --- |
| Start with the keyboard and VoiceOver on the Mac or a Windows screen reader. Sign in, send a message, search and reopen the result. | Each control has a name. The selected chat and the appropriate reply can be located without a pointer. Focus returns to the selected result. |
| Press Enter to send the first message in a fresh chat. Type a second note and use Shift+Enter for another line. Repeat while moving to Search as the chat opens. | The typing field is ready for a second note without clicking. Shift+Enter inserts a line break. If you moved to Search, focus stays there. |
| Open Search with the pointer. Close it with Escape, the Close button and a click outside. Repeat after narrowing or widening the window while the dialog is open. | Focus returns to Search if it is visible or the button that opens navigation on a narrow screen. Choosing a search result instead puts focus on the saved message. |
| Leave an unsent note in a saved chat. Interrupt the test connection until automatic retries end. Restore the service and choose Reconnect. | During the outage, messages and the draft are hidden and the controls are disabled. Reconnect checks access. Only a verified return to the same chat restores the draft. The note stays unsent. A manual privacy lock still applies. |
| Send a message, wait for the reply and reconnect with an empty message box. Type a second message. | The same chat reopens, the input works and each exchange appears once. |
| Type a note in chat A, choose New chat and Keep draft in this session. Send a message in chat B. Return to A. Repeat with a connection interruption in B. | B stays empty after its reply. A shows its own unsent note. No saved message contains the note. |
| Switch accounts as an authorized administrator. Change activity and request control. Enter fullscreen, then release and return to the original account. Repeat after denying fullscreen. | Both identities remain available. The current controller, waiting state and failure are announced. Escape and the visible return action work. The original account has its own chat and no previous frame or draft. |
| Withdraw the acting role with a second test sign-in. Protect the screen during search and repeat with a held key. | The stale result and frame disappear from the screen and accessibility tree. No keyboard or pointer effect reaches the host after release. A fresh grant is required. |
| Check 200% text, 400% browser zoom, keyboard composition, mixed writing directions, reduced motion, forced colors and all three theme choices. | No focus trap. Composition does not send a partial draft. Denied graphics and sound leave usable text, an honest explanation and a visible next action. |

Use the six required viewport sizes, including a 320 CSS pixel wide layout.
Check the 1440 × 900, 1280 × 800, 1024 × 768, 768 × 1024 and 390 × 844
views at their actual CSS sizes. Test loss of focus during a write and
reconnect in observation mode before any new control action.

For the retained Windows wrapper, use a new output directory outside the
checkout and an independently verified local runtime matching the exact
Electron version in `package.json`. Run
`node scripts/package-desktop-windows.mjs <output> <runtime>` on Windows
x64. On macOS use `node scripts/package-desktop.mjs <output>` with the
installed pinned runtime. Point `LIFESTREAM_TEST_DESKTOP_EXECUTABLE` to
the resulting executable and `PLAYWRIGHT_MODULE` to the local test runner.
Run the following from the Lifestream root in the selected environment.

```sh
node --experimental-transform-types --test --test-concurrency=1 apps/desktop/test/connection.test.mjs apps/desktop/test/daily-wrapper.test.mjs apps/desktop/test/runtime.test.mjs
```

Record the native offline page, retry, chosen loopback origin and successful
sign-in after reload. Keep the application and installation directory
private. This check does not authorize installation, publication or a change
to anyone’s saved endpoint. Record the actual reviewer and date only after
a person has performed the checks.

## Read the live control result

The editor check uses its real window, a second test window and a modal
dialog. Test selection, typing, pointer and scrolling, then save, close and
reopen the note. Leave typing pending during a virtual display resize.
The old command must fail and the saved text must be unchanged. Returning
to the same dimensions cannot revive an earlier lease. A notification that
never changed the pixel dimensions should keep the original controller.
Hold Shift across a rapid resize and confirm neutral input before taking
control again.

While watching, mark the disposable workspace's storage unavailable and
verify that the current picture remains visible. The storage warning should
replace the input instructions. Confirm that Take over, task creation and
submission approval are unavailable. Restore storage. A fresh inspection
must precede review and the user must take over again for input. Verify
that an uncertain action can still be checked by its original identity.
A stale display or changed source must clear the picture. A sound warning
alone keeps healthy input and video available.

A long display path may look connected while it is showing an old frame.
Confirm that the second stalled observer is blanked and cannot send input.
Test a blocked sound output separately from a picture failure. A browser
can warn about a delayed sound route. Keep the default and explicitly
silent browser measurements separate, with the original thresholds in
both. A warning, an empty test output or a passing software-only comparison
does not establish a synchronized speaker.

## Recover without reverting a user's current decisions

1. Keep the prior launcher, compatible backend, image and owner-controlled
   volume available. Name the intended revisions, provider configuration,
   journal readers and PWCE storage backend in the recovery plan. Keep
   installation secrets and recovery material outside the source tree.
2. Stop new tasks, suspend reminders and external delivery, end the
   controlling session and confirm neutral input. A missing acknowledgement
   requires recovery. Keep both sides paused and reconcile the original
   operation by identity. Do not retry an unknown write or sender.
3. Quiesce writers. Take owner-consistent copies with [the recovery
   procedure](candidate-recovery.md). For a connected installation use
   the paired encrypted backup through composition. Keep current privacy
   and safety records separately. Check the restored copies before use.
4. On a disposable copy, check the actual migration inventory and saving
   reader before opening it. Rehearse with `desktop-rollback.test.mjs`.
   After the first change the account saving journal requires version
   `1.1.0` support. A reader missing the elected delivery migration or
   saving version is incompatible. Refuse it and retain the current reader.
   Build the exact server being considered. Run
   `node scripts/qualify-unified-desktop.mjs reader plan.json` in its checkout.
   Supply absolute `databasePath` and `authDirectory` for the quiesced copy,
   `migrations` from that build's selected plan in order with id, name and
   digest, and `savingSchemas` listing its supported versions. Never derive
   expected versions from the copy itself. Where a mobile source journal
   exists, the installed reader must reopen the matching generations in
   memory and return the full source safety record. Missing or incompatible
   consent records, journal ownership or projection markers stop the check.
   Run the isolated service read-back as well. A relationship-only reader
   can report its own records as current without supporting source consent.
   The separate predecessor tests require their original pinned build.
5. Switch the entry route back to Control on that compatible backend.
   Keep the latest records, files, draft revisions, permission removals,
   erasures, appearance and operation ledger. Never overwrite later
   acknowledged writes with a pre-upgrade snapshot. When a conversion is
   needed, use a separate verified destination from the current state.
6. Start in isolation with no external effects and no inherited viewer
   lease. Require fresh sign-in, audience and scope. Check the saved chat,
   erased text, current policy, authorized drafts, unresolved work and
   ordinary file ownership. Test a read-only desktop before granting one
   controller. Check the outstanding reminder and its original identity
   before allowing further delivery. Confirm the post-change data again
   from Daily. Keep the prior environment while any check is unresolved.

The [isolated recovery record](../implementation/evidence/LS-S103-recovery.json)
links the controlled service checks with the signed-in Linux editor.
Keep the current primary and independent safety export. The application
checks the original receipts and action history. PWCE also checks current
actions, approvals and saved object records. If newer results cannot be
preserved, retain both copies and take a newer generation. Formal recovery
of an unavailable primary needs separate proof of current custody.

Stop on a wrong account, stale disclosure, duplicate action, overlap of
controllers, unexpected capture, missing acknowledged state or a failed
restore. Preserve the failed candidate and the last independently qualified
pair. A successful rehearsal never changes the live launcher.

## Interpretation

The [desktop measurements](../implementation/evidence/LS-S103-december-desktop.json)
cover only their declared browsers, host and workloads. Follow the
[display and sound procedure](desktop-performance.md) for the thresholds,
clock and counter checks, and the [turn timing procedure](turn-pressure.md)
for the [local conversation results](../implementation/evidence/LS-S103-turn-pressure.json).
The [rendering record](../implementation/evidence/LS-S103-render-synchronization.json)
covers the selected synthetic clock and interruption checks.
Keep all missed, interrupted and incomplete attempts in their proper group.
A captured frame is not a physical screen observation. A nonzero software
audio block cannot establish audible speech or an intelligible first word.
Manual assistive-technology checks, physical devices, selected provider
behavior, stable LAN measurements and the user's decision have independent
owners and must be supplied separately.
