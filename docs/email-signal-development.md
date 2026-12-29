# Email Signal development runbook

Email Signal is opt-in, with a trusted owner, assistant and relationship selected by the server composition. Use a disposable checkout and data roots for verification. All mail, credentials, accounts and notification observations in the test commands below are synthetic.

## Run the demonstration

Use the repository’s Node and pnpm versions, OpenSSL, and a recent Chromium installation. Install from the committed lockfiles.

```sh
pnpm install --frozen-lockfile
pnpm build
node scripts/test-email-signal.mjs server
node --experimental-transform-types apps/server/test/fixtures/evaluate-email-signal.ts
```

The server suite starts the built application, a loopback TLS IMAP mailbox and an isolated SQLite database. It exercises the actual HTTP API, pauses and resumes an account across a new server process, acknowledges a fresh alert through simultaneous requests, and checks that the original remains unread. The fixture owns its temporary directories and shuts down its listener and server before removing them.

Set `PLAYWRIGHT_MODULE` to an importable Playwright module. Control tests use the Chrome channel. Set `PLAYWRIGHT_EXECUTABLE` for Daily and the composed walkthrough if your browser has a separate executable path. With `LIFESTREAM_UI_EVIDENCE_DIR` set to an existing private directory, the walkthrough saves screenshots of the synthetic setup and original.

```sh
node scripts/test-email-signal.mjs browser
npm --prefix apps/ios ci --ignore-scripts --no-fund --no-audit
node scripts/test-email-signal.mjs phone
```

The composed walkthrough uses the real Control and Daily interfaces against the same built server and mailbox. It opens Northfield’s original on request, verifies there are no remote loads, and returns to the unsent draft. The native client JavaScript test exercises the bundled web controller. On a supported Mac, run `npm --prefix apps/ios run test:native` with the exact source revision to qualify the Swift route and audience checks separately.

### What the walkthrough checks

1. Sign in as the synthetic owner and open Control Settings → Connections → Email. Test the loopback mailbox with its fixture CA and save it explicitly. The HTTP controls establish that testing alone leaves no saved connection and both delivery settings start off.
2. Run the dry preview. Check Northfield’s confirmation deadline, suppressed cases and partial coverage. Open **Review original** on Volunteer schedule. Confirm the highlighted request, close it and verify that focus returns. The live briefing stays empty until explicitly enabled.
3. Enable briefing, open Northfield by its subject in Daily, and return to the same draft. The request and fixture flags establish exact-source access on demand and unchanged unread state.
4. Use the server suite to interrupt a TLS fetch and retry the preview, expire and replace the original mailbox credential, and start the app in a separate process. The checks establish that incomplete work does not advance a cursor, another mailbox cannot substitute for the retained identity, and pause and resume preserve one copy and its feedback.
5. The server suite also measures the labeled preview before opting in to synthetic urgency, tests a single claim across concurrent requests, and restores a disposable snapshot. It verifies the same briefing can be reviewed after promotion and that restore receives no Email grants.

## Review the synthetic results

The fixed clock is December 20, 2026 at 20:00 UTC with America/Chicago for the receiving mailbox.

| Case | Expected handling |
| --- | --- |
| Northfield delivery window | Shortlist. Confirm by 4 PM Chicago time. Tomorrow’s delivery time is context. |
| Juniper Market coupon | Suppress promotional countdown. |
| Draft room layout | Reviewable request with no deadline. |
| Volunteer schedule | Partial read, briefing only. The exact request to send the volunteer schedule is present after character 5,100. No deadline or automatic alert. |
| Travel pickup | Reviewable request with an unresolved time zone. |
| Automated sharing request | Suppress the instruction to use a tool. |
| Older mail | Outside the exact preview window. |

The original prefix-only run missed the volunteer request. The current deterministic run identified all four legitimate requests among six messages. A separate set of 24 cases was frozen before the selector changed. All 14 actionable cases had an exact supporting span. Six others required review. A warning alone earns no detection credit. The diagnostic counts classification failures, omissions, incorrect urgency, unsupported deadlines, noise and evidence mismatches separately. These counts are specific to the frozen examples and controlled classifier.

### Bounded partial review

The mailbox parser accepts up to 16,384 decoded characters from its existing local read. The classifier receives at most one contiguous passage of 4,096 UTF-16 units within a ten-second total deadline. The local selector excludes quoted history and looks for a direct request. It can center the passage on a request beyond the prefix. It preserves half-open source positions and never splices separated fragments into evidence.

A partially read message with a supported request can enter briefing without an urgent alert or deadline. An unresolved partial message appears under **Needs a full read** in the preview. A complete preview still requires user action to open an original. The server checks the account, preview, message location, identity of the decoded body, current session and expiry. The highlight is derived from the original text on demand. No remote image or link loads. The protected projection keeps positions and a digest instead of the original body. Ordinary live briefing and notification eligibility remain separate opt-ins.

A provider failure, revoked scope or interruption leaves the uncommitted page available for a later attempt. A completed page can separately report an unsupported message. This does not qualify it for an urgent signal. Identity changes require a new preview. A restored candidate has no mailbox grant.

A valid briefing with a null deadline can recover one supported deadline from a direct request in the bounded excerpt. A shortened citation can also supply a briefing date if it preserves the source verb, connector and exact clock and omits only a validated direct object. Supported purpose and response-detail clauses likewise yield display-only dates. These recovered dates cannot be claimed as urgent alerts. The server suite exercises mailbox-local deadlines, canonical UTC timestamps, and an arrival time that remains unset. A deadline change tied to a clearly unrelated topic leaves the direct request eligible. Generic, ambiguous and same-topic replacements clear its deadline.

```sh
node --experimental-transform-types apps/server/test/fixtures/evaluate-email-signal.ts \
  http://127.0.0.1:8080 MODEL_NAME MODEL_REVISION llama.cpp
```

Use a disposable, network-isolated loopback inference endpoint with the selected model already installed and request logging disabled. The final argument can also be `sglang`. The diagnostic uses the existing inference adapter with the same 4,096-character excerpt and 10-second classification deadline as the application. It reports aggregate scores, case labels and timing. Shared-provider preemption and slot release require their own qualification.

## Compose a local development host

The Windows development composition is available through `createDevelopmentEmailSignal` in `apps/server/dist/email/development.js`. Pass its result as `emailSignal` to `createLifestreamServer` with local password authentication, a healthy personal endpoint and the existing private audience owner. Select the exact local owner, active assistant and relationship. The caller supplies an explicit enablement callback and time zone, and names any allowed IMAP TLS destinations. Gmail and Outlook need independently configured OAuth clients with `/api/runtime/v1/email/oauth/callback` registered for the host.

For shared inference, supply `nativeInferenceInstance` from the trusted owner of the running local provider and `inferenceQualificationFor` from a timing measurement for that exact selection. The receipt identifies the serving instance, adapter, model revision and configuration and includes an expiration, a revocation signal and a current-state check. Measure at most 10 ms to preempt and 250 ms to release the shared slot. Revoke the receipt when the native process, model, adapter or configuration changes. Ordinary provider health does not qualify either bound. Only the supported private loopback SGLang or llama.cpp transport is eligible.

Place the detached vault in a private directory outside the Git worktree and all snapshot inputs. Pass the canonical roots for the application state, credentials, and snapshot packages as `excludedBackupRoots`. Set `initializeKey` only when creating the new detached directory. The Windows service user protects the wrapping key through DPAPI. Keep the same service identity when restarting. SQLite holds opaque credential and signal references, checkpoint metadata and feedback. The detached store retains encrypted display projections and exact-source locators. The full original is fetched into memory on demand.

Keep urgency disabled until a measured, current preview has been reviewed and the mailbox owner opts in. The preview remains available for the rest of its review window after briefing starts. The active urgent opt-in survives preview expiry. Claiming an alert checks the current private audience, account grant, quiet hours, snooze, and the earlier of its supported deadline and freshness limit. A claimed alert remains a briefing card if the response is lost. Mail discovered on startup or catch-up stays in the briefing.

Use a fresh preview after a UID generation change or credential replacement. Pause retains the grant, cursor and feedback. Disconnect retires the grant. Candidate snapshots omit the email grant and signal metadata from the disposable database copy. In restore quarantine the email routes and worker are withheld. A missing OAuth version requires disconnecting the old account and adding a fresh grant because the original provider identity can no longer be verified.
