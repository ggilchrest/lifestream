# Private object assistance

## Find an item

In Daily choose **Conversation options** and **Find or remember an item**.
In Control use the button with the same name in Conversation. Check the account,
Assistant and site, especially after a handoff. Look up a label or your own
saved description. If several objects match, choose one or give a more
specific description. General world queries never import these descriptions.

“Last seen” refers to the stated occurrence. Conflicting observations show
the alternatives. No camera opens for a stored lookup. Only a separately
reviewed **Search now** action can check selected sources. Read the actual
coverage in the result. A missed detection cannot establish absence.

## Remember or identify

Keep a private session active. In **Remember an item**, select a source for
one frame or use a qualified sighting supplied by PWCE. Review frame capture
and physical enrollment separately. Choosing an existing item updates only
the displayed revision. **Create separate item** explicitly preserves two
similar objects. Identification is another separate review and yields
unconfirmed candidates. It grants no account or authentication rights.

An optional personal description requires current relationship memory
permission and a positive review. Leave it blank for physical enrollment
alone. Lifestream stores the description through the normal memory owner with
a qualified item reference. PWCE retains physical identity and sightings.
Forgetting the local memory cannot delete the physical object. Withdrawal of
consent voids pending association requests.

**Hide items**, leaving the panel, loss of focus or a scope change clears the
private display. Stop a running request with **Stop**. After a lost connection
use **Recent actions** and **Check original result** in the original session.
Never issue a second command to resolve an uncertain first one. To retry a
pending memory link, provide the same reviewed description. This never starts
another physical operation. An expired or changed source needs a fresh review.

## Host selection

The feature is disabled by default. The local launcher accepts a private
JSON file outside Git with these fields.

| Field | Selection |
| --- | --- |
| `baseUrl` | An exact HTTP or HTTPS loopback origin with an explicit port. No path, credentials or query. |
| `worldRef`, `siteRefs` | The PWCE World and one to four explicitly permitted sites. |
| `profileRef`, `recipientRef` | Reviewed deployment identity and local interpretation recipient. |
| `token` | Server-side workload credential. Keep it outside source, logs and browser storage. |
| `dispatcherToken` | A separate trusted dispatcher credential, required for any effect. Omit for read-only use. |
| `enabled` | Select from `item.lookup`, `context.watch`, `camera.captureFrame`, `vision.identifySubject`, `world.enrollItem` and `world.searchForObject`. |
| `replay` | Explicit boolean. Test hosts require true and a synthetic source. |
| `requestTimeoutMs` | Optional bounded transport timeout. |

Use `node scripts/sync-pwce-objects.mjs --producer=/absolute/path/to/PWCE`
to verify the generated public mapping. Selection requires the exact profile
and contract digest. A trusted host supplies independent source permissions,
physical leases and provider policy. The caller cannot install a source or
enable a provider by sending text. There is no fallback to unreviewed local
capture. Active search needs lookup, frame capture and identification. A
watch simply invalidates the original authorized selector. Release it when
the requesting scope ends.

## Recovery

Selecting the feature appends migration 0102. Use the same schema selection
or **storage-only** on restart. Older strict readers refuse this inventory.
Keep a compatible reader for rollback and retain the current journal. The
local table holds opaque operation receipts and a temporary digest for any
permitted pending memory association. The original owner, context, expiry
and revision must still match to use an approval. Unknown attempts stay
unresolved until the producer can show the original result. A restored host
must stay quarantined until reviewed. No physical, visual-quality, deployment
or Human acceptance is implied by the synthetic tests.
