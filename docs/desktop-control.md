# Browser and Desktop sessions

The operator explicitly chooses an already running workspace adapter and
the HTTPS edge in composition. Supply `desktop.hosts()`, `desktop.trustedProxy`
and, to enable browsing, `desktop.taskOrigins(binding)` when creating the
local-password server. No host is started by discovery or a tab change.
The original document reader and offline Notes and Calculator remain separate.
All hosted activity requires a private desktop and a selected saved conversation.

## Control and recovery

Each directory entry identifies one workspace and one resource group.
Browser and Desktop may have different viewing grants. All operations that
can affect either surface share the same control owner.

- Watch to attach a fresh, initially muted decoder. Watching sends no input.
  Use Watch with audio only for a permitted audio source. A second observer
  in that sign-in cannot open another audible attachment to this group.
  The sound attachment owns the sole native primary stream on its surface.
  Other viewers use the isolated shared role. Both connections filter the
  native control channel and require the same independent lease for input.
  Only the approved playback worklet from the pinned client may load. If
  its identity changes, update the provider pin and requalify sound first.
- Take over fences all earlier actions and releases held controls. The server
  displays control only after a correlated host acknowledgment. Control here
  transfers within one authenticated subject and conversation. A different
  signed-in person cannot take an existing human lease.
- Return to Assistant rechecks the task, authority, time, page, window,
  geometry and current input state. A missing task remains paused. Edits
  made by a person invalidate older observations and confirmations.
- Escape, focus loss and Stop withdraw input. Losing the controlling route,
  switching account or reaching lease expiry never transfers control by itself.
  Recovery required means release could not be confirmed. Stop and check
  current host state before attempting any new action.
- For an unknown handoff choose Check result. If a submission outcome is
  uncertain, check its original effect before considering another submission.
  Unresolved records remain in the journal. No background resend runs.

The host uses a three-second lease, separate one-second human and Assistant
renewals, a three-second handoff deadline, a bounded queue and a 1.5-second
hold limit. Old frames disappear when authority cannot be verified. A
reconnection requires a new one-use grant, an empty decoder and a presented
frame. The browser reports video presentation separately from effect success.
If the browser interrupts working audio, the viewer retires its sound
queue and displays a warning. Picture and control can continue. To start
fresh, select **Stop** if you have control, **Mute**, then **Watch with
audio**. Control stays off until a separate takeover succeeds.

If the browser reports more than 100 ms of output delay, the viewer
warns that sound may lag. The browser can omit this estimate. A missing
warning does not guarantee synchronization. Use a lower-latency output
if available. The workspace never selects a device for you or delays
your picture and controls to compensate.

## Resource limits and reconnection

If the view goes away, this page stops sending input. **Control unconfirmed**
means the page cannot establish current input ownership. Refresh for a new
server snapshot and choose **Watch** to request fresh video. The new
attachment starts read-only. If recovery is required, the host must first
confirm neutral input. A pending operation still needs its original result.

When capacity is limited, an active conversation has priority over watching.
The server can close optional views without removing the active controller.
If even that controller must stop, the normal host withdrawal and key release
run before another grant. A viewer may report a general disconnect when the
last packet cannot reach it. No reconnect or playback starts automatically.

Composition may supply a synchronous `desktop.viewerHeadroom` callback from
a local resource monitor. Return `available` for ordinary operation,
`limited` to reserve resources during foreground voice, or `exhausted`
to stop viewing. Invalid results and monitor failures suspend viewing.
The monitor takes no request, account, message or credentials. In addition,
a server tick delayed by more than 80 ms reserves headroom for the next
2.5 seconds when voice is active. This is a local signal of contention.
The operator still needs [measured coexistence](desktop-performance.md)
on the target host before enabling a profile.

## Contracts

Requests use the existing same-origin session, CSRF and current effective
user reference. Each producer has a separate generated pin. The authorized
directory and event pages carry the desktop-workspace pin alongside the
desktop-session pin. A cursor gap requires a complete authorized snapshot.

| Path under `/api/runtime/v1` | Owner |
| --- | --- |
| `POST desktop-clients` | One opaque instance in the current sign-in |
| `GET desktop-sessions?assistantId=…` | Current session directory and conversation positions |
| `POST desktop-sessions/{id}/operations` | Pinned control request and operation-specific result |
| `GET desktop-sessions/{id}/events?clientInstanceId=…&after=…` | Up to 64 contiguous events or a gap |
| `POST desktop-viewers/{id}/connect` | Consume one grant for the exact source, client and epoch |
| `GET desktop-viewers/{id}/client/` and `WSS desktop-viewers/{id}/stream` | Protected native viewer and application input guard |
| `POST desktop-sessions/{id}/tasks` | Pinned begin, inspect, step, approve, deny, stop or resolve |

The private delivery adapter passes native media over the bound local
transport. The server admits only a small set of engine control messages.
Human input has a separate closed sequence, client, source and lease binding.
Desktop metadata, events and task receipts use the existing SQLite ownership
tables. No raw frame, audio, form value or page body goes in the control
journal. A content-free audit identifies the real actor, effective account,
operation, resource and revision. The normal retention policy for messages
and the workspace's private files are separate.

An explicit task permits one site or editor, at most 24 steps and five
minutes. The current inference adapter can request only the advertised
surface for that task. Observe first. Subsequent actions name a current
revision and opaque references. Page content is untrusted. Authentication,
file transfer, unapproved origins and unsupported applications cannot be
authorized by a model call. A form requires a separate human decision on
the current page. The default network is disconnected.

## Local verification

Run `pnpm build` and the desktop-session, desktop-task, desktop-viewer and
storage suites. For a private joined test, supply `PLAYWRIGHT_MODULE`,
`DESKTOP_QUALIFICATION_MODULE` pointing to the matching composition
`browser-qualification.mjs`, and `DESKTOP_QUALIFICATION_IMAGE` set to
the exact local image digest. Then run
`node --experimental-transform-types --experimental-vm-modules --test apps/daily-web/test/desktop-session-browser.test.mjs`.
The browser fixture creates a temporary loopback TLS certificate and an
isolated test account. It trusts the fixture certificate in that browser
context only. No certificates are installed on the machine.

The local test uses the native GUI under x86 emulation and synthetic pages
and files. It cannot establish physical LAN timing, human listening, a real
external site or production readiness. The previous client and deployment
remain available until their separate acceptance and rollback checks pass.
