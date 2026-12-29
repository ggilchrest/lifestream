# Private incident review

Conversation reviews authorized PWCE incident summaries and retained media through the pinned public contract.
In Daily, open Settings, find **Outcomes and diagnostics**, then expand
**Incident evidence**. In Control, open Conversation. Choose **Refresh
incidents** when the screen is private. If you can review details only, ask
the site owner about media permission. Reviewing evidence does not activate capture or grant a device permission.

Close retained media cancels the pending media request, invalidates its reply and stops/releases any loaded video before removing it. A new explicit review may load it again. Hide incident evidence, audience/identity/session changes, leaving Conversation, hidden-page and page-exit cleanup apply the same stopping behavior to every card. A stale download or error cannot reopen a closed card or overwrite the state of a later review.

Every open viewer checks the original grant and the record revision over
the separately pinned PWCE review contract. It must receive a current answer
within 2.5 seconds or less, bounded by the original deadline and the earliest
record expiry. Closing the section, leaving the view or losing focus clears
the media source and releases the browser URL. Sign in again or refresh
explicitly to review after an interruption. Playback requires the installation
owner acting as themselves on a healthy personal endpoint.

Legacy v1 metadata and direct authorized reads remain available. An older
producer without the current-view contract cannot open the new viewer. Run
`node scripts/sync-pwce-incidents.mjs --producer=/absolute/path/to/PWCE` to
verify both contracts and consumer locks.

The browser regression uses disposable metadata, real HTTP and a generated, decoded WebM clip; it captures no camera/microphone input. Existing authenticated producer/consumer contract checks remain separate. Actual clips, native player controls and physical/Human playback acceptance are not implied by synthetic playback evidence.
