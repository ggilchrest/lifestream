# Structured chat

Lifestream sends the ordinary text equivalent before the optional card. The host produces the two A2UI v0.8 messages. Only the local renderer can turn data into controls. Ordinary prose and unsupported content stay readable through the text path. A voice consumer receives the same saved result. The native notification path displays a fixed generic notice.

## What the Assistant can show

| User need | Server producer in `runtime/list-surface.ts` | Trusted local components and labels | Equivalent operation |
| --- | --- | --- | --- |
| Named list or remaining work | `listSurface` | Column with list heading, task descriptions and named buttons | Show the named list or ask what is left. A page has up to 20 items. Type the displayed next-page request. |
| Change a task or acknowledge completion | `personalListReply` and `listSurface` | Text confirmation followed by the saved rows. Buttons say Done, Reopen or Snooze 10 minutes as applicable. | Name the item, qualify the list when needed or use its saved ID. Typed edits, cancellation and rescheduling remain available. |
| Reminder on a display | `reminderSurface` | A private card has the same task controls. A shared notice contains one generic Text node. | Read reminders from a personal session. Dismiss is a renderer-owned notification action. It does not complete the task. |
| Time and place form | `reminderForm` | Text prompt and date label, one required DateTimeInput, Set reminder, Next time in the shop, Next departure from home | Specify a date and time in your local zone, a configured place or departure from home. A choice is required when the request has no supported cue. |
| Compare two lists | `listOverviewSurface` | One Row per list with name and labeled counts in reading order | Ask to compare two named lists. The spoken summary has the same counts. |
| Progress | `listOverviewSurface` | Completed, open and cancelled counts for one named list | Ask for progress on a list. Each answer reflects one completed database read. |

These are the Assistant-authored card families. Pending transport, voice capture, progress receipts, identity selection, delivery checks, permission prompts, handoff, playback and cancellation belong to the client or its host. Those controls remain outside the Assistant catalog. While a card action is in flight the renderer sets `aria-busy` and disables submission. Completion, refusal and failure release that state. Replacement, cancellation and scope retirement invalidate the old action. A later promise cannot reactivate a replaced tree.

## Wire format and validation

1. Send one `surfaceUpdate` followed by one `beginRendering`. Both carry the same nonempty opaque ID. New producers identify `https://a2ui.org/specification/v0_8/standard_catalog_definition.json`. Omitting the identifier selects the historical local subset. A supplied unknown or empty identifier is invalid.
2. Build off-screen. Check the root, exact component and property names, unique IDs, one parent per child, all references and complete reachability. Allow at most 4,096 components and depth 16 with the root at zero. Render literal values as text. No remote catalog fetch, HTML, executable URL or model-supplied callback is supported.
3. Accept only `done`, `reopen`, `snooze`, `page` and `schedule` with their exact fields. The single local form binding is `/when`. Reject ambiguous, nonexistent and past local times before creating an instant. An error stays by the field and returns focus there. The host independently checks the time zone and instant.
4. Keep the fallback until a complete tree renders. Only an exact producer-supplied suffix can be compacted. History keeps a link to the retained source and reads current item revisions through `POST /api/runtime/v1/list-surfaces`. Erasing the source removes the saved link. History stays usable if that optional read is unavailable.

## Submission and reconciliation

Daily, Control and the bundled phone pass a button command directly. The editor and its draft store remain independent. They submit the usual authenticated `POST /api/runtime/v1/messages` with the original request ID, time zone, Assistant, selected chat where applicable, `listSurfaceId` and any `itemRevision`. The native transport uses its trace for the request ID. Older text clients retain their ordinary command path. A revisioned target must be an exact item ID belonging to that principal.

The server keeps up to 2,048 grants for 30 minutes in process memory. They hold fingerprints of the actions and scope plus the source turn ID. Access to the current personal session, effective user, Assistant, endpoint and selected conversation is checked independently. A control from a deleted turn, another session, another action, an expired grant or a superseded revision cannot authorize a change. After eviction or restart, reopen the saved list. A successful write, command receipt and any linked conversation effect share a SQLite transaction. A losing revision rolls back together with its tentative effect.

On conflict or an interrupted response the client can request one read-back using the original payload and `refreshListSurface: true`. That operation cannot create a turn or repeat a change. A matching receipt confirms the save. A current list without a matching receipt can show the latest state while the original outcome stays unconfirmed. An unconfirmed form is never resubmitted automatically. Normal conversation delivery recovery remains authoritative for the turn. Only a specific server refusal before execution may release the local pending marker without a success receipt.

A wall action also supplies its rendering client ID. The server checks the currently shown target, the live holder, room eligibility and the private audience before applying the item revision. A display snapshot with a superseded lease does not authorize cleanup. An offline notification dismissal is replayed only in its original installation scope while the occurrence remains active. Acknowledgment and task completion are separate.

## Reproduce locally

Create an empty list, add an item, then open the saved chat on a phone.
When a current card replaces the entire earlier list summary, the phone
says **Current list** above the card. The former empty summary should
disappear. Other reply text remains visible. A failed card restores the
full text. Someone reading earlier messages should keep their place.

Show the same list twice on a phone, then complete an item in Daily.
The saved user turn should say **Mark this item done**. The operation
still uses the exact item and revision. A typed command stays verbatim.
Existing saved turns are unchanged.
In a second Daily window, an outdated button should refresh the task.
When the server confirms that the second attempt failed without making
a change, Daily removes its provisional rows and keeps a visible notice.
An uncertain response still needs a check of the original request.
Try the old **Done** button on the phone. The host should keep the one
saved change. When the phone receives the new version, other visible
copies of that item in this conversation should lose their old actions.
They say **Earlier version. Use the updated card.** Check that **Reopen**
is available on the current version and that the draft in the message
box is unchanged. Check a second item and a separate conversation too.
Their controls should remain usable.

The clients compare the item's identifier and revision only within
the current conversation. A newer card cannot transfer its authority
to an older one. Only the host can accept a change.

Use Node 24 with the workspace dependencies built. Set `PLAYWRIGHT_MODULE` to the installed Playwright module and use an isolated browser profile. Run the following commands from Lifestream.

```sh
node --experimental-transform-types --test apps/server/test/{list-surface-summary,list-speaker,list-voice-authority,reminder-endpoint-races}.test.mjs
node --experimental-transform-types --test apps/server/test/{personal-lists,personal-lists-http,conversation-delivery-http,reminder-wall-http,reminder-fanout}.test.ts
node --experimental-transform-types --test --test-concurrency=1 apps/control-web/test/{chat-surface,reminder-dismiss}.test.mjs apps/daily-web/test/list-actions-browser.test.mjs
node --experimental-transform-types --test --test-concurrency=1 apps/ios/test/{structured-chat,text-chat,native-reminder-client,reminder-notifications}.test.mjs
swift test --package-path apps/ios/native --filter ReminderDeliveryTests
```

The phone tests pair a bundled browser client with a controlled native bridge and separately exercise the Foundation transport. Physical input, a signed release, real notification transport, live presence, actual speaker identification and Human acceptance require independent evidence.
