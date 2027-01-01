# Interruptions and saved conversations

Daily keeps a request ID until a message resolves. If a response disappears, **Check again** asks the server what happened. It cannot post the text or perform a list operation. A new conversation remains available while a result is unknown. Only a confirmed refusal before admission enables **Retry original message** in the same live document. If you have typed a new draft, clear it first. Reloading keeps only an opaque reference in tab storage. Storage denial falls back to the server’s authorized outstanding records. Text, audio and permissions are never cached in the reference.

A delivered text response and a played speech response are different outcomes. Provisional recognition replaces the last provisional line. An approved final transcript joins the same timeline as typed messages. The client labels interrupted and failed replies. Playback needs its own matched endpoint receipt. A microphone session cannot establish a physical speaker’s identity.

**Reconnect** checks access to the signed-in account. After access returns,
the current saved chat should reopen even when its message box is empty.
If you chose **Keep draft in this session** in another chat, switch back
to that chat to see the draft. Reconnecting sends neither the draft nor a
second copy of a saved message. A sign-out, a lock or a change of account
can clear temporary drafts.

## Host and compatibility

Select `conversationDeliverySchemaPlan: 'conversation-delivery/1'` when constructing an authenticated Lifestream server. Use an offline copy to qualify the selected SQLite cohort before a deployment. Migration 100 adds metadata, event pointers and list or activity operation references. Existing migration bytes, history 1.0 and all legacy operation IDs are unchanged. A host without this selection cannot advertise the companion and refuses requests that require it. Unnegotiated clients retain the original ordinary chat path.

The host offers the generated `conversation-delivery` pin on successful catalog responses. Send that exact pin as `deliveryPin` on a private message with a fresh UUID `requestId` and on a negotiated audio start. The original final utterance trace identifies its submission. A duplicate returns an authenticated JSON receipt instead of a second event stream. A caller can ask for a pre-admission retry only by supplying the original payload, original ID, matching pin and current `retryRevision` after explicit user action.

All companion reads use the existing authenticated `POST /api/runtime/v1/conversations` envelope with the companion producer pin, request schema 1.0.0 and a separate operation ID. The host derives both identities and checks current access again before publishing. The original `getOperation` remains for catalog changes.

| Operation | Supplied payload | Behavior |
| --- | --- | --- |
| `lookupSubmission` | Conversation ID and original request ID | Returns the observed state, disposition, turn, revision and current clock. Absence is unknown. |
| `unsettledSubmissions` | Conversation ID, optional `after` | At most 50 unresolved references per page, in submission order, under the current actor and effective user. |
| `timelineSnapshot` | Conversation ID, direction, optional cursor and page size | 50 default, 100 maximum, byte-bounded. Original `page` still has its 50-entry maximum. |
| `historyChanges` | Conversation ID, context generation, `after` event sequence and optional page size | 50 default, 100 maximum, 240 KiB item budget. Older than 1,024 events, malformed or missing sequences require a new snapshot. |

Use the exact wire field names in [the published schema](../packages/contracts/src/schemas/conversation-delivery.schema.json). Entries are projected through the current privacy and retention owner. Even an old event points at the latest permissible replacement. Discard a page if user, generation or conversation changed. After a gap or reauthorization, replace the snapshot. Do not replay mutations. A disconnected provider may have no conclusive disposition. Preserve it for review. A committed list receipt proves the list transaction only.

## Hosted tasks and message recovery

Every hosted chat step gets an operation ID derived from its turn and
sequence. The task journal links it to the original turn without recording
message text, page fields or file contents. A request for approval is a
completed review step. Only a separate human decision can submit a form.
Consult the task owner for that decision's outcome.

A hosted file save reserves its effect in the same transaction as the
workspace request. Only the original operation's explicit receipt confirms
a save. A definitive rejection retires its provisional marker and keeps the
rejection in the workspace journal. A missing receipt stays unknown. A
later authorized lookup can settle the file result without changing the
recorded reply lifecycle. An interrupted reply stays interrupted.

`historyChanges` may contain several lifecycle events for one message.
The service prepares the current authorized content once per entry in
that bounded page. It retains the event order and rejects a page if the
scope, expiry or deletion state changed before release. Retry a rejected
page with a fresh read. Never resend a turn to refresh its display.

## Rehearsal and rollback

Run the delivery contract, storage and HTTP tests after building, and the Daily browser tests with a disposable authenticated workspace. Test the two speech modes with `canonical-audio-history-http.test.mjs`. Confirm both denial and expiry on the selected profile before any cutover.

Quiesce writes and take a consistent database and independent privacy journal snapshot before enabling a new plan. Keep the previous binary and configuration. An older strict-inventory binary will refuse the extended database. For a rehearsal, restore the matched snapshot to a separate location, replay current deletion fences through the original recovery owner, and check missing or unresolved receipts against the later record before resuming. Never delete the migration receipt or report unobserved effects as canceled. No routine rollback may resurrect erased text or reissue an uncertain request.
