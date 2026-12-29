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

The full `npm --prefix apps/ios test` command keeps the original frozen producer, prior reader and compatibility requirements. The `test:current` command explicitly excludes the named archived release cases. Some other tests also declare a missing fixture through the test runner. Every omitted required case remains open. Do not substitute a new producer for an archived one or point fixture commands at an operational server. Run the retained checks only with their pinned inputs and an authorized isolated host.

Use [the build checklist](ios-build-checklist.md) before any device update. An unsigned build can establish packaging, compiler and renderer behavior. Signing, the installation and its existing data, microphone and playback routes, actual pushes, background execution and user acceptance each require their own result.
