# Candidate backup and isolated recovery

The local candidate exports a consistent SQLite snapshot, authentication and forgetting safety records, and only declared presentation-package files. Provider credentials, sign-in exports, model weights, raw source assets and live audio are excluded. The composition runner encrypts this export together with producer-owned PWCE state and incident exports on a separate local volume.

## Backup

Use the composition `candidate-backup.mjs` runner with an operator-local configuration. Its repository identity is pinned after one explicit initialization. It checks that the destination is a mounted filesystem separate from the service before opening the key or repository. The macOS adapter reads a deployment-specific 256-bit key from Keychain through a pipe. Keys never appear in command arguments, receipts or ordinary exports. Keep an independently recoverable offline key copy in separate physical custody.

A scheduled invocation checks daily incremental, weekly full-content rescan and monthly isolated restore deadlines independently. Each restic snapshot is a complete logical generation; deduplication does not require a chain of incremental restores. Weekly runs force content rescanning. Every successful backup performs a full repository data check. Deployment-scoped generations expire by wall time after 30 days, including when no fresh generation was created. Content-free receipts expire after one year. A missing disk, locked key, interrupted export or failed integrity check produces failure, not a successful-backup receipt. The Mac must be awake with the operator's login session active and the volume accessible; missed intervals are attempted after availability returns.

## Restore

Restore into a **new, isolated directory**, using the current safety directory from independent custody. Neither the live service nor an existing directory is overwritten. The Lifestream CLI is:

```sh
node scripts/candidate-recovery.mjs snapshot --candidate /operator-local/candidate --packages /operator-local/packages --destination /operator-local/new-snapshot
node scripts/candidate-recovery.mjs restore --snapshot /operator-local/new-snapshot --current-safety /operator-local/candidate/safety --destination /operator-local/recovered
```

These low-level commands create private plaintext staging and are intended for the encrypted composition runner. The runner removes staging after encryption or recovery. It verifies encrypted bytes before invoking each application's recovery rules. It cannot infer the latest forgetting history from an arbitrary older backup. Missing, changed or provably older current safety records refuse recovery. Loss of current safety custody requires a separate recovery decision; do not relabel an older journal as current.

Before access, recovery replays current forgetting and authentication changes, revokes old sessions, closes logical sessions, removes prepared context, cancels queued automatic-memory work and disables its prior collection approval. Package resources are hash checked. Endpoint defaults remain pinned; session overrides are discarded. A retired package selection is reported as unavailable and retains the renderer's neutral fallback until the owner chooses an available package. No package is silently substituted.

Recovery also reconciles experiential learning against current retained source revisions and forgetting before the restored directory becomes accessible. Unsupported workspace text, lineage summaries and inverse payloads are removed; only affected learned contributions are reversed. Independently supported workspace items and attention changes, authored seeds, provenance and spent budgets remain distinct. All old learning jobs are cancelled and fenced by a new epoch. Learning is disabled and frozen.

Restore suspension permits retention only at the exact suspended memory-policy revision. It does not permit collection, background reflection, selection in conversation or effects. To resume learning in a disposable restored copy, explicitly approve automatic memory, then enable learning and unfreeze it. Any later explicit memory-policy withdrawal, including submitting disabled while already suspended, expires this retention exception and invalidates derived learning. Newer collection withdrawal or revoked administration cannot be overridden by restore; a further isolated restore preserves only a still-current suspension.

A restored server requires loopback, local authentication and fixture World/capability bindings. Historical authority is quarantined, including proposal-mediated authority requests; no live PWCE, recorder or automatic audience adapter is rebound. The interface displays **Restored copy: device actions are quarantined** after fresh sign-in. Audience starts unknown; automatic memory requires fresh scope approval. The authenticated `/api/runtime/v1/recovery` endpoint reports this state. PWCE separately reapplies current incident expiry and prevents its restored World store from starting live. Restoring data does not approve live reactivation.

## Human recovery check

1. Keep the live candidate running. Review the backup and integrity receipt, exact revisions and isolated destination.
2. Sign in to the isolated restored Lifestream URL with current credentials. Check the restored-copy notice, Assistant/profile activation and record histories. Verify a deliberately forgotten synthetic record stays empty. Old sessions and consumed recovery codes must fail.
3. Check that audience is unknown and authority requests return `restored_authority_quarantined`. Apply an appropriate private session scope only for inspection. Check available presentation choices and any unavailable default. Keep live device bindings disabled.
4. Inspect PWCE's separate receipt and retained/expired incident counts. Confirm no recorder, action or away route started.
5. In a synthetic learning fixture, inspect a retained project and its learned attention value, a separately forgotten project with empty text, authored seed values, cancelled old jobs and unchanged call budgets. Learning must be disabled and frozen. Enabling it before fresh automatic-memory approval must fail. If explicitly testing resumption in this disposable copy, approve memory, enable learning and unfreeze; then withdraw memory approval and check dependent learned state is invalidated while authored seeds stay distinct.
6. Copy the offline backup key to separate physical custody and test decryption from that copy. A same-host key file is preparation, not disaster-recovery acceptance.

The component tests also cover partial learned-state invalidation before access, nested restore, disabled-policy withdrawal, lost administration, preserved budgets and stale-job fencing. They use synthetic stored learning and real local SQLite/HTTP, not a live model or Human learning-quality assessment. The broader tests cover data integrity, newer forgetting, recovered credentials, consumed codes, session revocation, package defaults, unavailable selections, path attacks and runtime quarantine. Database/profile/history/Dreaming/trace/secret requirements in LS-DEP-031 remain broader release criteria; a successful encrypted restore alone does not close that entire requirement.


Unattended urgent notification recovery also quarantines the away dispatch journal. A reserved operation becomes cancelled; an attempted operation becomes unknown. Transport acceptance and explicit Human acknowledgment remain historical observations, and neither is synthesized for unfinished operations. All per-class delivery permissions and quiet bypasses stay disabled. The restore receipt reports cancelled reservations and uncertain attempts; automatic resend remains false.

## Selected message-reaction custody — first cutover hold

The exact combined97 snapshot and isolated restore plan is explicitly selected on **both** CLI commands with `--restore-plan message-reactions-combined/1`. It does not upgrade a predecessor snapshot. The current joint conversation/reaction safety proof is required; never create or substitute a missing joint proof from older files.

First migration 97 and the independent safety-file commit are separate durability domains. The ordinary host performs read-only admission of an exact closed predecessor before opening a mutable database owner, and establishes the initial joint proof immediately after migration, before ordinary owner initialization or user work. First admission of an existing predecessor is presently restricted to synthetic test configuration; the host refuses real existing-state cutover. A selected reaction host must use an explicitly admitted closed startup, not a live profile switch that would bypass first admission. Before authorizing a real cutover, separately verify a pre-upgrade backup and use a disposable candidate with current authoritative custody, no concurrent or subsequent user work until the joint proof is established, and an approved recovery plan. An interruption after SQLite migration but before joint proof leaves that candidate fail-closed; neither automatic authority recreation nor destructive in-place rollback is supported. Start the unchanged predecessor or recover from the independently verified backup under the separately approved procedure, not by relabeling stale custody. This is not an assertion of cross-file atomicity or physical-medium erasure.

## Paired owner export and independent current safety

The version 2 composition runner selects `--paired true` on both application calls. This produces a version 1.2 snapshot manifest and a closed inventory with its own dispatch and migration boundary. An active primary that has migrated to another owner or a quarantined copy cannot serve as a new source. Select the ordinary personal-lists plan by omitting the restore-plan argument. The additional exact plans for the ordinary list cohort are `conversation-delivery/1`, `object-assistance/1` and `conversation-delivery-objects/1`. Keep `message-reactions-combined/1` for the existing exact combined97 cohort. The original single-owner commands retain their own manifest versions. No old schema is relabelled as a newer plan.

For an authorized operator, the current safety export has its own destination outside the encrypted generation. Use new, private, canonical paths outside Git. The following commands illustrate the owner calls for the ordinary plan. The composition runner handles temporary plaintext, encryption and validation. The safety folder and operation record are confidential and must be retained independently. Update them together when the original owner records changes. The paired runner compares them to the current primary before and after restore. The owner command `current --candidate PRIMARY` reports the active digest without changing it.

~~~sh
node scripts/candidate-recovery.mjs safety --candidate "$PRIMARY" --destination "$NEW_SAFETY"
node scripts/candidate-recovery.mjs snapshot --paired true --candidate "$PRIMARY" --packages "$RESOURCES" --destination "$NEW_SNAPSHOT"
node scripts/candidate-recovery.mjs restore --paired true --snapshot "$NEW_SNAPSHOT" --current-safety "$NEW_SAFETY/safety" --current-operations "$NEW_SAFETY/current-operations.json" --destination "$NEW_RESTORE"
~~~

A selected optional plan requires the identical `--restore-plan` value for snapshot and restore. The paired export drops phone registration tokens and display leases from the detached copy. The primary stays unchanged. The paired restore checks both the prior and current chat safety histories. It accepts newer valid preferences, applies current erasures and refuses a missing or rolled-back journal. A reminder completed after the snapshot retains its single result and request history. Unresolved occurrences keep their identity but stay inactive. Review them before rescheduling. No caller can claim a later item’s content from an older generation. The receipt counts newer items absent from that generation. If a reminder changed its text, take a newer backup to recover that item.

When the application includes both conversation delivery and object
receipts, use `conversation-delivery-objects/1` for the original inventory.
Select `conversation-delivery-objects/2` only for that same inventory with
the optional history indexes in migration 103. Both versions require
`--paired true`. A mismatch must stop the operation. Keep a version 2
reader available for any indexed backup. A successful isolated restore
must preserve the indexes, freeze learning, keep automatic delivery off
and leave unresolved objects on hold. The older reader remains available
for version 1 snapshots.

Refresh the independent safety export before using this reader. Its `lifestream.delivery-currency.v2` record includes a digest of action identities and outcomes. An earlier independent export cannot prove the current action history. The encrypted snapshot retains the 1.2 manifest. New snapshots identify the expanded dispatch check with `dispatchVersion` 2. The owner can still verify the original snapshot check on older generations and always compares the independent current action history.

A later approval, a new action, a different reconciliation or a changed chat effect can make an older generation unsafe to restore. Keep the original, resolve any uncertain request by its existing identifier, refresh independent safety and make a new backup before proceeding. No request body or identifier is added to the independent action digest. An unresolved attempt stays unresolved through quarantine. The comparison does not recover text typed after the snapshot or unmanaged files.

Desktop viewers and controllers are revoked in the isolated copy. Pending delivery and object actions are held for status lookup by their original identity. The encrypted generation contains only the declared resources. Preserve the separately owned desktop workspace and any newer files independently. The restored authority boundary stays closed, including direct history requests. A fresh sign-in permits inspection of the recovery status. It does not reactivate grants or devices.

A backup reads the dispatch boundary twice. On a change the composition runner can request one temporary hold on new dispatch, then release it before encryption. The hold expires within 20 seconds. Existing attempts can be inspected and completed. A second mismatch requires a new job. Inspect unexpected lock files before retrying.

The isolated local rehearsals exercise application behavior and synthetic desktop input. An operational recovery schedule, independently held recovery media, physical devices and Human acceptance are separate.
