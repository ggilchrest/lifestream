# Working on behalf of another user

## Start and return

Sign in to Daily with a local account. The installer-enrolled owner starts as the
first system administrator. An owner or current administrator can grant the
system role in Settings → Users & roles → System administrators. Review the
exact account and revision before confirming. An Assistant's Manage grant
does not convey this role. A new sign-in always starts as the signed-in person.

After a role change, Daily protects the old screen while it refreshes access.
If the confirmation disappears, reopen **System administrators** and choose
**Check current roles** before making another change. The new administrator
can verify **Switch user** in the account menu after a fresh sign-in.
**Administration history** identifies the original actor and the account
whose role changed.

On an already private personal desktop, open the account menu, choose Switch
user, search, and choose Work privately as the intended person. The button
confirms the current screen for this switch. It cannot open a locked screen,
ignore audience evidence or change the browser's saved privacy preference.
The banner identifies both people. All tabs using this sign-in change together.
A separate browser sign-in stays in its own workspace.

- Use the target's chat, history, profile, relationship and memory tools. A
  message records the administrator as its author. The text cannot enter
  automatic memory as an independent statement by the account holder.
- Review the selected source record and its current revision. Preview the
  impact of a deletion. Correct, annotate, restrict, suppress, forget or
  resolve a conflict through the original record owner. Check the effective
  request and downstream uses after a change. Refresh on revision conflict.
- Open Privacy → Someone joined me, or tell the Assistant you have company,
  to pause disclosure. The banner keeps a redacted Return to my account button.
  Return before resuming private use. A new sensor restriction takes priority.
- Return to my account restores an authorized self conversation if it remains
  available. Discarded interactive drafts, prior device controls and old
  approvals do not return. If a response is lost, check the current user
  context before starting another change. Do not replay the old mutation.

## Application boundary

Use the existing same-origin session, CSRF header on writes and current
`X-Lifestream-User-Context` reference. Read the producer pin from the generated
unified desktop bundle. The role and audit companions use schema `1.0.0`.
The server owns actor, session, role, target eligibility and generation.

| Path under `/api/auth/v1/user-context` | Contract |
| --- | --- |
| GET base · GET `/events?transport=shared-v1` | Pinned context and its existing shared generation stream |
| GET `/users` | Scoped `q`, opaque `cursor` and `pageSize` up to 50 |
| POST `/switch` | Pinned `startContext` or `switchContext` with expected generation, operation ID and target. The optional private-display proof must match the endpoint and configuration and session revisions. |
| POST `/return` | Pinned `endContext` and empty payload. Remains available after display protection. |
| GET · POST `/roles` | Current role revision and enabled administrators. A change in self context requires exact generation, revision, target, intent, operation and idempotency IDs and human confirmation. The last administrator is protected. |
| GET `/audit` | Filter by actorId, effectiveUserId, operation, outcome, correlationId, targetRef, after and before. At most 100 results, newest first. |

Audit records use operation classes, opaque resource references and available
before and after revisions. Inspect the original authorized owner for content.
An admission without a terminal receipt is unresolved. Human grants bind the
effective principal, actual issuer and that issuer's authentication evidence.
Preparation, approval and execution are separate. Changing context retires the
old session-bound approval even after switching back to the same person.

Account credentials, provider connections, personal-device unlock, sensors
and physical effects retain their own admission rules. A role cannot make a
self-only integration transferable. A profile change does not grant access to
a personal device or change a PWCE authority decision. A desktop viewer and
its input lease are separately admitted by the desktop service.

## Recovery and evidence

Revoke the system role from another authorized self context, or disable the
target account. Verify the old context no longer reads, writes or controls a
workspace. If currency cannot be established, keep the page covered, refresh
the authoritative account and sign in again if required. Preserve audit and
role history when rolling back the web client. Never restore a live session
or issue leases from a backup.

Run the real-service `effective-subject-http`, `administrator-repair-http` and
`administrator-grants-http` tests and the Daily
`administrator-workspace-browser` suite with the local browser fixture.
These checks use synthetic accounts and counted providers. Device takeover,
real-world dispatch, deployment and Human acceptance require separate evidence.
