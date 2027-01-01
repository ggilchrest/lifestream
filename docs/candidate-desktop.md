# Run a local candidate with a managed desktop

A desktop is optional. Lifestream owns account checks, conversation selection,
task permission and control. Composition owns the image, private display
sockets, HTTPS origin, shared input guard and workspace volume. The regular
application and Electron launch defaults are unchanged.

## Select the application first

Use a private directory outside all source checkouts. Set up a new **test**
installation only in a fresh directory. For an existing installation keep its
original provider profile, elected migration set, authority files, saving
journal and endpoint choices. Stop its current writer before changing
launchers. Never open the operator's data for a qualification run.

```sh
umask 077
pnpm build
pnpm candidate --directory "$CANDIDATE" --profile test \
  --delivery conversation-delivery/1 --history initializeEmpty
```

The command prints a loopback address and the path to the installation
token file. It never prints the token. Use the ordinary initial setup
screen, create and activate an Assistant, and enroll the desired user.
On an existing profile use its already enrolled identity. A chat grant
and an administration grant remain distinct. Use the installation ID
from the current user context, the target account ID and the activated
Assistant ID for the private deployment binding. Choose new, distinct IDs
for the workspace, shared resource group, endpoint reference and each
surface and source. Stop this setup process before starting composition.

| Selection | Effect |
| --- | --- |
| `--profile test` | Explicitly synthetic providers |
| `--profile ai5090` or `--config PRIVATE_FILE` | The operator's already selected development profile or validated local configuration. Never substitute it for an unavailable provider. |
| `--delivery conversation-delivery/1` | Selects the versioned interrupted-send reader and its additive migration. Omit only on a compatible profile without it. |
| `--experience-history experience-history/1` | Adds the optional indexes for long histories. The indexed launcher uses the paired version 2 reader. It leaves each user’s learning choice unchanged. |
| `--history initializeEmpty` | For first initialization of the independent consent journal on new state. Never use it to replace lost evidence. |
| `--history requireExisting` | Reopens that journal on restart. Missing or incompatible records prevent startup. |
| No history selection | Keeps the original disabled policy. The desktop launcher refuses this mode when an existing consent journal needs a reader. |

Read [delivery compatibility](conversation-delivery.md) before adding a
migration. For an upgrade, qualify a quiesced synthetic copy with the
intended reader and an isolated restore before changing the original.
History settings stay with the user. Provisioning cannot approve a browser
task, start an audio input, enable cameras or consent to a site submission.

For an isolated indexed rehearsal, select the following three options
together on a disposable installation. The storage-only object setting
preserves local receipts without connecting a provider.

```text
--delivery conversation-delivery/1 --objects storage-only --experience-history experience-history/1
```

Keep the same selection after an upgrade. The startup description
identifies `conversation-delivery-objects/2` as the [paired restore
plan](candidate-recovery.md). An earlier reader will refuse the upgraded
inventory. Leave the index option out on installations that need the
original reader. The [history measurement](experience-qualification.md)
can be run separately without upgrading a working installation.

## Start and stop

Follow `orchestration/deployment/desktop/README.md` in composition.
Use `npm run desktop:start` with the local profile, the same directory
and provider selection, and the corresponding readers. Composition
imports `prepareCandidate` from `scripts/start-candidate.mjs`. Preparing
the application does not listen or open a desktop. After the application
starts, `desktopEligible` checks the active installation, account, Assistant
and quarantine state. Only composition starts the selected host. A positive
result grants no session, task, viewer or input authority.

Use the printed HTTPS Daily link. Select **Browser** or **Desktop** and
choose **Watch**. The frame starts muted and read-only. To grant input use
**Take over** on a permitted surface. Check the visible owner, return to
the Assistant explicitly, or choose **Stop**. A disconnected view needs a
fresh read-only attachment. See [control and recovery](desktop-control.md)
and [task boundaries](desktop-activities.md).

For shutdown, use Ctrl-C and allow the application and workspace to close.
The launcher withdraws availability, shuts down the application, closes
the edge and checks neutral controls and flushed storage. If shutdown is
unconfirmed, keep the volume closed for recovery. A restored installation
cannot start a desktop while quarantine is present. Resolve recovery using
the authoritative installation procedure. Never remove a marker as a
shortcut or start a second volume writer.

## Verification scope

The launch test uses synthetic identities, a private one-use certificate
and the real Linux application in a dedicated test volume. It signs in,
sends a message, watches the selected viewer, requests control and exits
with a lease active. Final release, LAN performance, physical devices,
speech quality and human decisions are separate from this lifecycle check.
