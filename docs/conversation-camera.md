# Camera for this chat

If the browser cannot confirm the camera timing, the camera stays off.
A delayed timing check can also end an active session. Choose **Check again**
to refresh availability, review the source and choose **Enable camera**
only when you want to resume. Waiting, reopening the panel or reconnecting
cannot silently restart capture. Text and voice remain available.

## Use in Daily

Open **Conversation options → Camera for this chat**. The same action is also under **Appearance**. Check the source name, the interpretation route and the current chat. This read does not start media or reserve the camera. On a supported personal endpoint, choose **Enable camera**. If permission has not been granted, review camera access in the browser or device settings and check again. Chat remains usable while the camera is off.

The indicator first shows a request. **Camera on** means the selected video track started. Waiting for interpretation and available current context are separate observations. An empty, delayed or failed result does not establish sight. **Stop camera** stops this video track immediately. The conversation Stop control also ends the camera session. Permission or device loss, a hidden app, a closed tab or a session change requires a fresh review and enable action. Returning to the conversation does not re-arm it.

## Deployment input

The opt-in server constructor property `conversationVision` accepts `ConversationVisionConfiguration` in `apps/server/src/runtime/conversation-vision-binding.ts`. Omit it to disable browser capture. A deployment needs local authenticated loopback transport, a configured session environment, an independently authorized video source, a real resource broker, a provider with bounded cancellation and an interpretation policy. The old `visualInput` injection remains restricted to isolated tests. These two inputs are mutually exclusive.

- `purpose` is `conversation`. The host supplies the selected source for the authenticated actor and endpoint. It binds one opaque resource and configuration revision to the label and the SHA-256 digest of the browser's origin-scoped video input ID. Never store a raw ID in source, transcripts or public evidence. If the ID changes, review the binding and advance its revision. An ID or matching digest grants no permission.
- The browser checks current permission and the exact device in memory. It requests no audio. It refuses an implicit default device, multiple tracks, a changed selection or a frame without a credible capture timestamp. Browsers must support device enumeration, the camera permission query, bounded video capture, a frame callback with a trustworthy capture time and the local lease watchdog. A native endpoint must qualify independently.
- The broker owns device health, permission, contention and the original fencing token. The session owner enforces the personal endpoint, current Assistant access, revision and authenticated context. The deployment must also confirm foreground visibility, allowed interpretation and separate authorization for any configured remote egress. An optional camera audience source belongs to the existing audience reducer. A camera count cannot grant identity or private disclosure.
- Select a provider only through the deployment profile. An adapter sharing foreground inference must supply its measured preemption and slot-release bounds. An unqualified or busy slot omits perception. The provider's own decoder and copies require independent resource qualification. No provider, model, sensor or external connection is enabled by these changes.

## Protocol and limits

`POST /api/runtime/vision/v1/sessions/{sessionId}/browser-source` accepts the existing visual capabilities request. Its closed response contains the unmodified compact capabilities envelope and an optional browser source under profile `lifestream.conversational-vision.browser.v1`. Legacy `capabilities`, `camera` and `batches` retain their original formats. All use the same authenticated conversation, origin and request-forgery checks. Negotiation is independent of text and audio. A source change, handoff or mismatched clock retires the previous challenge. Enabling consumes a fresh one-use five-second challenge and binds an exact 60-second maximum lease. The browser renews every 20 seconds at most, subject to authorization and visibility. Offline expiry is local.

The current advertised adapter tightens encoded input to **1 MiB per frame**. It retains the 1,280-pixel long edge, at most three frames in a two-second batch and no more than three captured frames per second. The Daily sender uses single-frame batches spaced at least one second apart. Admission reserves the multipart envelope first, bounds owned encoded data to 12 MiB per session and validates projected RGBA dimensions against a 20 MiB budget. The host supports at most four active sessions with a shared optional interpretation slot. Each session keeps one running and only the latest pending batch. Queue time counts toward three seconds. Replaced or cancelled buffers are cleared and nonresponsive adapters are quarantined. No recorded frame is written to memory, ordinary prompts, PWCE or the incident store.

## Verification and rollback

Build the linked application with `pnpm build`. Run `node --experimental-transform-types --test apps/server/test/{visual-routes,conversation-vision-binding}.test.mjs packages/runtime/test/perception.test.ts`. With the test environment's installed Playwright module and Chrome, run `node --experimental-transform-types --test apps/daily-web/test/conversation-camera-browser.test.mjs apps/server/test/visual-browser-frames.test.ts`. These tests use a generated canvas stream, a controlled browser permission and capture clock, a synthetic resource broker and scripted visual observations. They exercise the browser and authenticated transport. They cannot prove actual scene recognition, physical permission handling or audio latency.

For rollback, stop capture, confirm resource release or expiry, omit the deployment camera binding and verify that negotiation reports unavailable. No camera state is restored from storage. Check ordinary authenticated text and audio. Do not migrate existing audio contracts or resume a previous capture automatically.
