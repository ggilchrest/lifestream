# Current iOS development project

Use `apps/ios/ios/App/Lifestream.xcodeproj`, shared scheme and target **Lifestream**.
This repository is the single maintained iOS codebase. `App/` remains an internal
source-folder name for Capacitor compatibility, not a second project.

The November 12 consolidation recovered the advanced native HealthKit, Calendar,
Reminders and UI sources from the source snapshot used for installed build 37.
The older repository copy was incomplete. Historical packaged projects are recovery
artifacts, not independent development roots. Do not edit or install those copies.

- Bundle ID stays `org.lifestream.assistant`; signing team and automatic signing stay unchanged.
- HealthKit capability and the operator's Health read-purpose text are retained.
- Use the regular build for Apple Health sharing. The recovery packaging flavor disables native Health setup. Sharing begins when the user turns it on in Settings.
- Private resources are outside Git. The project's ignored `App/public` link references
  a preserved build-37 resource snapshot. Do not commit this link or resources.
- Generic `npm run sync` deliberately refuses to overwrite linked private resources.
  The private packager emits `Lifestream.xcodeproj`; all-assets verification and a
  fresh build are still required before any installation.
- Keep the app's data container intact; never uninstall to resolve packaging issues.

Consolidation checks: packaging and Health entitlement/project tests pass (4/4).
A full unsigned iPhoneOS build of target/scheme Lifestream succeeded. The native
copy check includes 161 source/project/resource files. Earlier sandbox failure,
missing Swift resource declaration (corrected), and interrupted build logs were
preserved. No installation, signed build, deployment or human acceptance was
performed for this cleanup. Signed/device/all-assets release gates remain required.

## Matched checkout checks

Use a fresh project and a disposable local data directory. Keep the installed app, its container and its separately maintained assets intact. Run the application build from the repository root first. The default phone build uses the generic appearance. The package checker requires an independently selected inventory and audio clip even for the generic build.

```sh
umask 077
pnpm install --frozen-lockfile
pnpm build
npm --prefix apps/ios ci --ignore-scripts
npm --prefix apps/ios run sync
npm --prefix apps/ios run test:native
npm --prefix apps/ios run test:current
```

On macOS the current-checkout command builds the Swift package and its resources, checks Foundation against the matching local server, and uses the installed browser for the rendered phone. The Calendar and Health tests use the original account, consent, control and storage handlers. Device permissions, sensor reads and protected storage failures use synthetic ports. No system calendar or Health records are needed. Review the individual results, including skips.

- A private session must stay locked for every frame after Lock, including when a response from an earlier foreground check arrives. Unlock requires server confirmation. It restores the selected chat. Network recovery and foreground entry may restore an unsent draft only under the same account, session, phone, Assistant and chat. Neither sends it.
- For Health, verify the device permission, selected source, allowed purposes, saved preference and last confirmed delivery independently. If a Stop write fails before or after replacement, the original owner retains the pending work. The screen reports an unconfirmed preference and removes the stale action. Preserve the original store and check its state before another setup.
- For Calendar, reopen the picker, inspect prior choices, and confirm the timezone and sync window. Permission alone cannot discover or import events. On a lost reply, reconcile the existing operation. A new action requires current policy and a new review. Inspect selected records, partial delivery and revocation independently.
- The rendered asset test uses original synthetic shapes, two embedded tracks and one separately registered test adapter. It exercises each ordered pair and an explicit graphics loss. It never installs that catalog into the checked-out application.

### Native Health controls on the matching host

On macOS, run the Health controls independently of device setup.

```sh
node --experimental-transform-types --test --test-concurrency=1 \
  apps/ios/test/current-health-transactions.test.mjs
```

This builds the checked-in Swift probes, including the inactive recovery
configuration. They talk to the matching server in the test process. Each
source uses a disposable account, local storage and simulated device
responses. The server checks real grants, revisions and receipts without
listening for network connections.

- Lose an enrollment reply, reopen the host and recover the original action.
  A changed response digest, late reply or cancelled write cannot submit it
  again. A missing control schema must prevent activation.
- Check an existing source against the wrong endpoint, context and revision.
  A saved pause or an unresolved decision survives reopening.
- Change the remote settings and separately confirm a local selection.
  A new category needs its own grant. Withholding or revoking the grant
  must prevent local activation.
- Compare observer completion, storage and delivery. A lost response after
  delivery must be distinguished from a failure before the write.

Two optional files expand the checks. Set `IOS_MATCHED_HEALTH_STORAGE`
to the original synthetic `legacy-share-fixture-from-core-regression-r1.json`
and `IOS_MATCHED_HEALTH_WIRE` to the original
`AUTHENTIC-NO-GRANT-HEALTH-CONTROL-VECTORS-r3.json`. The test checks
the recorded digests and uses only read-only copies. Check the diagnostic
for each group to see which inputs were used. Neither file is required
for the ordinary checkout. The matching host cannot establish the results
for an older producer, a signed phone or actual system permissions.

### Test a chat-only account

On a private test host, give one user chat access to a single active Assistant
without granting administration. Keep another Assistant private. Sign in on
the phone under **Settings → Connection & privacy**. Choose **Assistant
profile** if more than one choice is available. Open the Chat list and select
the same conversation as on the desktop. Check that you can send text on a
host without speech providers. Only **Start listening** requests audio.
While the saved appearance loads, the Chat list remains available and
the phone does not show a Stop button for a recording that never began.
A conversation with its original default title appears as **Saved chat**
with its last activity time. **New chat** starts a separate conversation.

The phone reads the current user's active chat choices from
`GET /api/runtime/v1/phone/assistants`. Each choice contains only an ID and
display name. Access requires a current, private phone session for the
original account. The read neither edits an Assistant nor grants access to
its settings, other people's chats or voice references.

Lock the phone session. The names and chat contents must disappear.
Remove the assignment and reconnect. A previous selection must not bring
it back or send a waiting draft to a different Assistant. Older hosts
without the phone directory can still list the active profiles the account
manages. A denied read must not switch to that older lookup.

### Check a message after losing the connection

With delivery tracking enabled on the host, the phone asks about the
original send. **Check again** reads its status. It never sends the
message again. While the outcome is unknown, you can keep typing an unsent
note or choose **New chat**. A different chat or sign-in cannot use the
previous message as a draft.

**Retry original message** appears only when the host confirms that it
did not accept the original request, the original text is still in this
open view and the input is empty. Review the message marked **You · not sent**.
Clear a new draft only if you no longer need it. The retry keeps the same request ID and uses the revision the
host just confirmed. A reload can recover a status, never the original
text for a retry. The temporary lookup reference contains no message text.
If tab storage is unavailable, the phone checks for unresolved submissions
in the authorized chat. A server without the delivery extension keeps the
existing history path and cannot confirm a lost response by text alone.

For a test account, disconnect after sending a message. Check the same
conversation from a separately signed-in desktop. When the phone returns,
choose **Check again** if offered. Verify one message and at most one
reply, with unsent notes confined to the device where you typed them.
Repeat while choosing another conversation or locking the phone. A late
response must stay out of the new view.

The phone treats a saved-history read as a read. It must not announce a
settings change, cancel a reply or start recording. During a reconnect
the current chat may refresh first. Confirm that a refused message is
still visible before deciding whether to retry.

### Check the avatar and the conversation

The web layout uses the iOS safe-area values on each edge. Native scroll
insets are disabled to avoid a second offset between a visible control
and its touch coordinates. Triple-tap the picture and tap the center of
**Exit full screen** once. Chat and its reading position should return.
Repeat with the header collapsed and reopened. Check the privacy indicator,
Settings, the chat selector and the typing area in both orientations.

### Returning from another app

Type a short draft and switch to another app. Private content should be
covered as soon as Lifestream loses focus. On return, a fresh private
session check must confirm the same account, session, phone, Assistant and
chat before the text can reappear. The draft stays in memory only and
must never send itself. Test both event orders because iOS and the web
view can signal the transition at different times. Lock, sign-out and
withdrawal of access must discard the draft. This is independent of the
separate permission for continuing a spoken conversation while locked.

### Retained release qualification

For the original local control and Health captures, set the following
paths to separate copies of the synthetic test inputs. Keep source files
and captured journals unchanged.

| Input | Contents |
| --- | --- |
| `MOBILE_CONTROL_DRAFT_FIXTURE` | Original canonical test vectors |
| `MOBILE_CONTROL_SEALED` | Sealed producer root with its fixtures directory |
| `MOBILE_CONTROL_EDGE_FIXTURE` | Original edge-case file |
| `MOBILE_CONTROL_CAPTURE_FINAL` | Final control envelopes, responses, provenance and journals |
| `MOBILE_JOINED_FIXTURE` | Matching Health seed, responses and prior inventory |

Run from the repository root with the installed Swift toolchain. The
scripts link the current package to the checked-in probes. The captures
are data only. Check for seven passes and zero skips. Recheck the copies
against the originals after each run.

```sh
node --experimental-transform-types --test --test-concurrency=1 apps/ios/test/mobile-{control-canonical,control-captured-current,control-captured-host,control-host-fixture,control-original,health-inventory-captured,health-joined}.test.mjs
```

### Offline Calendar startup with retained data

On a Mac with Swift installed, pass the original synthetic v4 snapshot and
the approved synthetic response capture to the local verification script.

```sh
node apps/ios/scripts/verify-calendar-launch.mjs \
  "$SNAPSHOT_DIR/actual-core-generated-synthetic-v4.json" \
  "$CAPTURE_DIR/explicitApprovedSynthetic.json"
```

The script verifies both files before compilation. It only starts the
checked-in Swift probe with simulated storage, credentials and calendar
access. The normal build must retain the first binding and refuse a second
one during registration. The recovery build must stay inactive. Both
runs must preserve the snapshot. This covers startup offline. The original
producer, hidden responses, signed app upgrade and device permissions
still have separate checks.

### Earlier Health journal compatibility

The two server consent suites can exercise the original reader from before
Health source consent. Give `LIFESTREAM_LEGACY_HEALTH_JOURNAL_SOURCE` the
absolute path of the retained `apps/server/src/admin/recovery-journal.ts`
from the earlier Health policy build. Keep the archive outside the checkout.

```sh
export LIFESTREAM_LEGACY_HEALTH_JOURNAL_SOURCE="/absolute/path/to/retained/recovery-journal.ts"
node --experimental-transform-types --test --test-concurrency=1 \
  apps/server/test/legacy-health-reader.test.ts \
  apps/server/test/health-production-consent.test.ts \
  apps/server/test/health-and-calendar-production.test.ts
```

The test helper compares the source and its direct runtime dependency with
the archived file digests before loading a disposable copy. A mismatch
fails the check. Without the archive, both compatibility cases stay
skipped. A pass requires the older reader to refuse the newer consent
state without changing either the journal or the database. The independent
native tests still require their own preserved producers and device inputs.

The full `npm --prefix apps/ios test` command keeps the original frozen producer, prior reader and compatibility requirements. The `test:current` command explicitly excludes the named archived release cases. Some other tests also declare a missing fixture through the test runner. Every omitted required case remains open. Do not substitute a new producer for an archived one or point fixture commands at an operational server. Run the retained checks only with their pinned inputs and an authorized isolated host.

Use [the build checklist](ios-build-checklist.md) before any device update. An unsigned build can establish packaging, compiler and renderer behavior. Signing, the installation and its existing data, microphone and playback routes, actual pushes, background execution and user acceptance each require their own result.

### Check the first screen on iPhone

Use a new test simulator for a first launch. Keep the existing phone installation and its data intact.

1. Launch the app. If the local page takes time to load, look for **Opening Lifestream**. After eight seconds, look for **Still opening Lifestream**. The system may still be checking the page. Keep those protections enabled.
2. Open **Settings** once the home screen is ready. Confirm that you can reach **Connection & privacy** and **Server sign-in**. The waiting message should have disappeared. No sign-in is required for this check.
3. Close Settings, switch away and come back. Confirm the loading message stays gone. Record the time until the first usable screen separately from the time until the message appeared.

On a Mac with Xcode the test below builds the local XCTest bundle. To check the first rendered view, rotation at the largest text size and quick navigation, set `IOS_TEST_STARTUP_SIMULATOR` to the UUID of an already booted, disposable iOS 17 or later test simulator. The test does not install Lifestream or start a service.

```sh
node --test apps/ios/test/native-startup-view.test.mjs
```
