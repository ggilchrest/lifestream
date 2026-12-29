# Comparing and restoring voices

In Daily open Settings → Assistants, choose an Assistant you can manage and
open Voice → Edit voice candidates. Use the same short comparison sentence
for the current voice and each candidate. A preview can be stopped or
skipped. Saving creates an inactive candidate. Select Activate saved voice
to change the Assistant. Restore previous voice reverses the last distinct
voice change, including a first change from the configured default. Later
profile edits stay in place. Reopen Voice to review the effective selection
after a conflict, interruption or restart.

## Conditioning and playback

| Choice | Required support | Result |
| --- | --- | --- |
| Description | Description control | Bounded instructions and seed are separate from speech. |
| Reference | Reference control and an authorized sample | Only the selected host resolves the retained sample. It keeps any transcript out of this synthesis. |
| Reference with description | Both controls and explicit combined support | Applies description to the same reference, with delivery hints where available. |
| Continue with transcript | Reference control and a retained transcript | Uses continuation and reports degraded delivery dimensions. No additional description is applied. |

A reference can come from the active definition or the signed-in person's
approved host library for this Assistant. Library admission and sample
custody are separate from Daily. The selector receives labels, opaque IDs,
digests and whether a transcript exists. Samples and transcripts stay off
the comparison form and the private one-turn speech debug panel. Clearing
or changing the private session retires loaded candidates and comparisons.
Conditioning never changes model weights.

An ordinary conversation grant permits speaking to the selected Assistant
and reading an exact, currently accessible saved reply in its current
voice. It gives no candidate editing, arbitrary text preview, voice
overrides, list access or other provider permission. A system administrator
cannot inherit another person's reference library by switching users.

## Service behavior

The existing authenticated Assistant voice directory reports the current
voice, profile revision, candidate revisions, provider binding, controls,
conditioning readiness and a nullable rollback request. The provider's
runtime, model and mapping revisions must match before and after capability
discovery. A failed or outdated probe leaves existing candidates available
for review. Activation checks the candidate, reference digest, provider
binding and active revision. A stale, unsupported or canceled change cannot
replace the selected definition. A successful activation retires incompatible
previews, live output and response cues. Client playback remains an
independent result.

For rollback, submit only the current directory's rollback object to
`POST /api/admin/v1/assistants/{assistantId}/voices/rollback` with the same
current account, context and CSRF protection as activation. The service
compares the exact target against the existing profile activation history.
The operation copies just the previous voice onto a new revision of the
current profile. A deleted or incompatible definition cannot be restored.
Review the current directory after any unconfirmed response before taking
further action. Never repeat a write automatically.

Use the synthetic loopback tests in `apps/server/test/voice-access.test.ts`,
`voice-rollback.test.ts`, `voice-derive-mobile.test.ts` and
`apps/daily-web/test/voice-selection-browser.test.mjs`. They use bounded
generated PCM and disposable accounts. Selected hardware playback,
perceptual quality and listener approval require separate evidence.
