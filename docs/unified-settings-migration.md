# Finding and changing settings

In Daily, go to **Settings** and expand **Advanced settings**. Search uses authorized control descriptions and synonyms. Results show the scope of each choice. Inspecting a setting never starts a call, approves a request, shares a profile or changes the Assistant selected for chat. Optional setup reminders can be skipped and resumed.

The [route inventory](../apps/daily-web/owners/settings-migration.js) maps every registered [family](../apps/daily-web/owners/settings-routes.js) to a specific control. Use `/daily/?settings=voice&family=family-3` to open response cues or `/daily/?settings=voice` for voice candidates. Old Control links still work. **Open Daily** carries the selected section across, and the administration return link preserves eligible review IDs. Links never carry proposed changes, users, secrets or approval. A selection must pass current account, role, relationship and device checks after startup.

| Family | Destination | Control and effect |
| --- | --- | --- |
| 1 | profile | Save simple identity edits. Preview topic choices, then save an inactive revision. Review a revision before activating it or preparing a rollback. |
| 2 | voice | Compare saved candidates using the same text. Preview requires the matching speech service. Activation uses the reviewed candidate and active profile revisions. |
| 3 | voice | Inspect, build and preview response cues bound to the active voice. Audio-only playback is a separate choice. |
| 4 | person | Declare preferences, choose a subset to share, review, save and revoke. Version history offers rollback review. |
| 5 | relationship | Start, skip or resume setup. Review candidates individually. Skipping a checklist reminder leaves the relationship unchanged. |
| 6 | intake | Select files, confirm origin and choose corrected candidate content before admission. |
| 7 | records | Search, review evidence, annotate, resolve conflicts or limit use. |
| 8 | settings | Review 12 editable reply preferences and explanations for the other 27 controls. |
| 9 | settings | Run one explicit inspection and review the context budget, included and omitted records and temporary prompt disclosure. |
| 10 | initiative | Edit 33 settings in the current schema. Review the shared relationship revision and companion settings before activation. |
| 11 | discovery | Review the 29 discovery fields, sources, topics and budgets. |
| 12 | discovery | Control learning and freeze, review open items and reverse supported changes. |
| 13 | insights | Inspect supporting and opposing evidence, interventions and feedback. |
| 14 | lab | Run an isolated comparison. Any promotion produces a draft for review. |
| 15 | readiness | Review consent and dataset eligibility separately from training and provider selection. |
| 16 | privacy | Preview the exact source versions for collection, processing, personalization, training, source deletion or derived forgetting. Review cleanup receipts before a retry. |
| 17 | session | Choose privacy on this browser and review restrictions. |
| 18 | session | Inspect effective profile, voice and appearance, including their sources and endpoint ownership. |
| 19 | session | Preview an edited session definition before applying it. |
| 20 | session | Manage receiver readiness, prepare a transfer, then discard or commit it. |
| 21 | account | Sign-in, recovery, MFA and logout belong to the actual account. |
| 22 | memory, adaptations | Review source and lifecycle, propose and apply corrections, or review a separate persona proposal and its reversal history. |
| 23 | conversation | Review ordinary and visual memory consent, retention, failed processing and privacy actions. |
| 24 | conversation | Return to the composer. Microphone input and speech always require explicit controls. |
| 25 | conversation | Inspect opening history, dismiss eligible openings, apply Quiet or clear it. Timed settings require the current opt-in, profile limits and endpoint. |
| 26 | conversation | Choose an appearance independently of camera readiness and consent. |
| 27 | conversation | Configure notification rules, quiet hours, bypass and snooze. Listening is a separate session action. |
| 28 | conversation | Review personal pairing, assignments, grants, delivery and revocation separately. No automatic pairing or external test. |
| 29 | capabilities | Browse the selected provider’s requests, grants and results. Preparing, granting and executing are distinct. |
| 30 | people, skills, proposals | Manage authorized accounts and access, edit inert Skill drafts or review one exact proposed version from the current sign-in. |
| 31 | discovery | Review opening outcomes, incident evidence, processing jobs, learning history and recent local request timings. |

## Changes and recovery

Keep editing to cancel navigation. Discard applies to unsaved local edits only. Save, preview, explicit activation and rollback have separate meanings in each editor. For a stale revision, reload the owner and review the current values. A new permission or session cannot complete an old confirmation.

For a tracked settings write, `x-lifestream-settings-operation` carries an opaque operation ID. The authenticated `GET /api/auth/v1/settings-operations/{id}` returns only that ID, revision, observation time and outcome. It rechecks the actual session, user, generation, authority and resource. A successful receipt confirms the owner's response. An inactive draft is still inactive, and accepted asynchronous work still needs a final result. **Check operation** is read-only. A missing response or crash can leave an unknown outcome. Do not submit the same change again. Owners with specialized receipts, such as attention and grants, retain their own reconciliation paths.

The migration reads the original records in place. It creates no replacement store for settings. The original Control pages are available for staged rollback. Keep receipt metadata and unresolved references with the matching database. A full installation cutover and rollback rehearsal are separate from browser navigation.

## Local qualification

Run `pnpm build` before exercising the browser suite. With a matching local `PLAYWRIGHT_MODULE` and Chrome, run the rendered tests in `apps/daily-web/test/settings-families-browser.test.mjs` and `settings-workflows-browser.test.mjs`. The route checks cover all 34 destination and family pairs including both split families, all 22 small-screen links and the rejected account view. The client tests check dirty cancellation, changed revisions and revoked access. The HTTP tests in `apps/server/test/setting-operations.test.ts` verify scoped readback and stale writes. A rendered owner establishes reachability. External delivery, real providers, human judgment and installed-data migration require independent evidence.
