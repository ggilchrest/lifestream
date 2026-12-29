# Qualifying the connected Assistant

Keep the existing speech development candidate and historical Human decisions at their recorded revisions. A product trial is a separate software claim. The deployment owner selects the profile and compares the exact public source pair and the corresponding specification commits. Recheck the pair whenever source changes.

## Prepare a disposable build

Start from a clean Lifestream checkout, Node 24 and the package manager declared in this repository. Use a private temporary directory owned by the test account. Use an offline dependency cache and isolated fixture accounts. No user files, cameras, microphone, messaging credentials or real action targets are needed.

```sh
pnpm install --offline --frozen-lockfile --ignore-scripts
pnpm build
pnpm typecheck
pnpm lint
node scripts/ci-application.mjs verify
node --test --experimental-strip-types scripts/candidate-manifest.test.mjs
node --experimental-transform-types --test scripts/qualification-journeys.test.mjs scripts/check-pwce-owner-boundary.test.mjs
node --experimental-transform-types --test --test-concurrency=2 apps/server/test/pwce-*.test.ts packages/providers-pwce/test/*.test.ts
node scripts/workspace.mjs check
```

The manifest tests preserve the historical development claim. The two standalone scenarios separately check profile authoring and spoken-turn behavior. Recognition, inference, synthesized PCM and a software display clock are controlled. The playback, presentation, session, memory and privacy owners are real application code. A synthetic response checks the selected prompt and cannot establish semantic quality.

## Include the World owner

Use the product qualification guide in the composition repository at `orchestration/PRODUCT_QUALIFICATION.md`. The Gateway command produces a separate operation matrix for two targets. The product command reads those records, independently rebuilds the owners and starts only the selected local fixtures. Wait for cleanup and validate the output again before comparing a new run.

For focused approval checks, point `PWCE_PRODUCER_ROOT` at the reviewed local PWCE checkout. Its public qualification controller owns the synthetic target, store, grants, clock and approval state. HTTP requests use the same authenticated host paths as the application. Generated credentials are confined to the disposable test processes.

```sh
node --experimental-transform-types --test scripts/check-pwce-action-refusal.mjs
node --experimental-transform-types scripts/check-pwce-approval-recovery.mjs
PWCE_HOST_APPROVAL_RESUME=1 node --experimental-transform-types scripts/check-pwce-host-approval.mjs
```

With a prepared local Playwright module and Chrome, add `PWCE_HOST_UI=1` and set `PLAYWRIGHT_MODULE` to the module location for the approval UI. See [original action recovery](canonical-provider-boundary.md#when-a-pwce-action-review-becomes-unavailable). Keep the invocation ID while the outcome is uncertain. Losing a reply, switching accounts or retiring a permission cannot authorize another attempt.

## Keep distinct evidence

The current device list only confirms selected, registered resources. The endpoint host must still verify device permission, each operation, route ownership and active leases. A lost World connection removes dependent context without substituting local authority. Audio remains on the direct endpoint transport. Measure real-device playback, echo behavior, capture and listening separately.

Before cutover, run the broader server, Control, Daily and relevant mobile suites. Include the separately enabled desktop viewer and Linux speech-worker checks. Keep permission denials, pressure failures, skips, untested platforms, real-provider checks and the operator’s decision visible. See [candidate recovery](candidate-recovery.md) for the isolated restore boundary.
