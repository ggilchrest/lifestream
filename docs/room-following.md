# A single move between private rooms

Use **Continue on another device** in Daily Settings or **Continue on another endpoint** in Control. Manual and automatic reviews have separate choices. Automatic following starts off. A move ends the original conversation and preserves the original expiry of the bounded dialogue. It never starts a device, unlocks a screen or transfers account rights, tools, playback or consent.

1. Sign in on two independent private endpoints under the same account, Assistant and relationship. Use a fresh sign-in for the receiver. Close microphones and wait for any queued speech to stop.
2. On the receiver, choose **Receive one automatic move**. Keep this screen open and private. You can use **Stop following** on either screen.
3. On the source, select **Refresh rooms**, choose the receiving room and select **Review automatic move**. Check the person, both room names, the entry count, the thresholds and the expiry. Select **Allow one automatic move** only for that move.
4. Wait for confirmation in this room. A stable change to the chosen room must follow. On the receiver choose **Refresh endpoints & receipts** to read the result. Continue the conversation there. Starting speech is a separate choice. Each subsequent automatic move requires a new review and receiver.

## Deployment

The trusted local host supplies a session environment UUID, local authentication, an audience coordinator and an optional `roomFollowing` configuration. The integrated runtime accepts `following` alongside its recording configuration and uses the same device broker. The operator supplies the following settings outside source control.

- Set `enabled` to true only for this deployment. Select `rules` with integer `pollMs` (100 to 5000), `dwellMs` (at least two poll intervals), `hysteresisMs` (at least one interval of stable source presence), `cooldownMs` (at least one interval after a reversal or a move) and `maxAgeMs` (at least 1000 and two intervals). The maximum is 60 seconds for dwell, source presence and age and five minutes for cooldown. Set `minimumConfidence` to a probability from 0 to 1 for measured confidence. An explicit null accepts only unscored locations. No threshold is inferred.
- Supply a current binding revision and a synchronous deployment authority check for each principal, Assistant, session and endpoint. Each binding names the authorized person's display label, site, source and person references and the distinct permitted spaces and logical endpoints. Reserve only explicitly bound outputs on that broker. Receiver readiness expires within two minutes. Each screen renews its own liveness for up to six seconds at a time. Outstanding reviews retire with any incompatible change or restart.
- Select one provider. A local presence port must return attributed, revisioned current measurements. The PWCE adapter requires the pinned optional watch and person location profiles, the exact registered selector and a site-scoped application identity. Enable only `context.watch` for this reader. The adapter strips any dispatcher credential. Keep host keys and person mappings outside the application tree. There is no automatic switch to a local source.
- In test profiles, use explicit replay sources and disposable state. Run `node --experimental-transform-types --test apps/server/test/room-*.test.ts` from the prepared Lifestream checkout. Run `node --test integration/room-*.test.mjs` from the prepared composition checkout for isolated software integration. Rendered checks also require the configured browser module.

Location polling uses one read at a time. Time spent waiting for the source counts toward the configured interval. If a read takes longer than the interval, polling resumes once it completes. Missed observations are never filled in. A gap longer than three intervals cancels accumulated dwell time and requires a fresh source-room observation before a move.

## Recovery

A changed source, missed updates, low confidence or conflicting evidence cannot establish departure. Re-establish current presence in the original room. Close a busy session before retrying. A new turn or change in privacy can retire the review. Missing setup leaves manual handoff available. After a disconnect, interruption or failure, check the receipts from a private sign-in before considering another move. An uncertain write holds playback at both endpoints until the original transfer outcome and session ownership agree. Restart never re-arms following. A restored host remains quarantined.

This path qualifies software transfers with generated signals and synthetic speech. It makes no claim about real-world recognition, physical device behavior, user acceptance or a deployment.
