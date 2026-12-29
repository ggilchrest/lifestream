# Desktop host qualification

The optional desktop host uses the public desktop-session and desktop-workspace
contracts. The application owns conversation and session state, authorization,
operation recovery and lease decisions. The deployment supplies the bound
process, a private storage volume, separate source identities and a common
physical input guard. A missing host leaves ordinary conversation available.

## Verify the candidate

Run `pnpm build`, `node scripts/generate-unified-desktop-contracts.mjs --check`
and `node --test scripts/qualify-desktop-container.test.mjs`. Then run
`node scripts/qualify-desktop-container.mjs PROFILE BINDING LOCK` against the
selected composition profile, redacted binding and generated producer pins.
The tool verifies static compatibility. Use `availability` to calculate
which actions the current host can support. Effective authority, audience and
a current control lease are independently required.

Each display requires an exact source binding, current geometry, successful
isolation and its own permission. No fallback from Browser to Desktop is
allowed. A missing audio path leaves permitted video available. Withhold
input on a failed driver, full persistent storage, changed geometry, stale
display or an unconfirmed release. A viewer grants no automation rights.

## Measure separately

`measure` evaluates one stable LAN condition. It requires a physical target,
a synchronized capture and display clock or measured offset, at least 200
independent input probes, ten minutes of motion and audio, plus a matched
foreground speech check. Record p95 visible input latency and frame age,
motion rate, maximum unrecovered audio gap, absolute A/V skew, CPU, memory,
encoder pressure, bandwidth and frame loss for each client. A constrained
network or a slow observer is a separate result. The local emulated host
cannot satisfy those physical evidence requirements.

## Reopen and roll back

Stop admissions, close attachments, release controls and require an acknowledged
flush. Keep the old deployment available and work only on a closed copy.
Recheck the deployment binding, process and source IDs, and new session epoch.
Exercise a fresh read-only attachment before an explicit control request.
Confirm the saved file by reading it through the editor and check the browser
preference through the page. Verify the same items remain absent from a
second account. Never restore an input lease or copy authentication and
conversation journals with the desktop volume. An older application must
understand all current authorization, saving and erasure records before a
route can be switched back.

Desktop-only portions of the historical mixed cases remain separate. The
retired activity does not qualify any host or viewer, and no prior Windows
installation or physical acceptance changes during this process.
