# Appearance packages and animation previews

An appearance changes presentation independently of Assistant identity, memory and voice. Packages remain separately supplied through the authenticated, digest-checked resource catalog. They contain bounded data and declared assets, never scripts or remote resource URLs.

## Share an appearance

1. Sign in as the installation owner and open **Users** in the control room. Under **Assistant access**, open the person’s **Edit access** row if needed.
2. Under **Appearances**, choose **Share** beside the look you want to offer. Everyone already has **Constellation**. Assistant access and appearance access are separate.
3. In Daily, the recipient opens the gear on the Assistant panel, chooses an **Appearance**, selects **This device** or **This sign-in only**, then chooses **Use appearance**. Reopen the gear if it was already open when the look was shared.

**Remove access** stops further downloads and selection. The display returns to Constellation when it detects that a shared appearance is no longer available. This preserves the saved preference. A replacement package needs a new share, even if it has the same name.

## Preview in the control room

In **Conversation**, select an **Appearance** and **Apply to** scope, then click **Apply appearance** between turns. A failed replacement retains the current display. **Restart display** recovers a failed renderer without replaying speech.

A **This session only** choice overrides **This endpoint**. Saving a new endpoint default keeps the current session override; the status identifies both selections. Click **Use endpoint default** between turns to remove the session override. The default is checked and loaded before the override is cleared. If it is unavailable or invalid, the current appearance and override remain.

Saved choices pin the package digest. Refreshing or reopening the page never adopts changed package bytes merely because the package ID is the same. For the owner, a changed or missing package reports the limitation and retains the loaded display (or the neutral reference on a fresh page). Select and apply an available appearance explicitly to accept its current revision. This does not change the Assistant identity, voice, memory or other endpoints.

Expand **Preview animations** to inspect the applied appearance. Select an **Animation state** and click **Preview animation**. The preview lasts five seconds; **End preview** returns to the conversation immediately. Starting a real turn, changing the audience, leaving the page or replacing the appearance ends the preview. Preview does not save a selection, alter the Assistant, write memory or synthesize speech. **Speaking motion only** is a visual animation preview, not an audible-speaking claim or a lip-sync test.

The status distinguishes a declared animation, an idle fallback and an absent mapping. Select a **Face motion** and click **Preview face motion** for a five-second blink, left, right, up, down or centered-gaze preview. **End preview** ends either kind of preview. An appearance without the selected mapping explains that limitation. These controls do not supply phoneme alignment. Human inspection remains required for convincing motion, transitions and appearance quality.

Package schema `1.0.0` retains its existing `idle`, `listening`, `speaking` and `mouthAmplitude` animation mappings. Schema `1.1.0` additionally supports `preparing`, `interrupted`, `working`, `waiting` and `failure`, with optional `transitionSeconds` from 0 to 1; the default is 0.15 seconds. Each mapping must name exactly one clip in the model. Missing or ambiguous mapped clips reject a replacement. Omitted mappings are allowed and reported as degradation. A zero-second transition switches immediately.

Normal speaking and mouth movement follow actual endpoint playback. Preparing text alone does not claim audible speech. All schema versions keep the same resource limits, private catalog access, hash checks and safe between-turn selection semantics.

Schema `1.2.0` adds optional `face` data with at least one `gaze` or `blink` mapping and requires `capabilities.facialAnimation: true`. Older versions reject this field. Gaze declares one to four unique node names, unit and perpendicular local yaw/pitch axes, and positive radian limits of at most 0.35 yaw and 0.25 pitch. Blink names one clip with a closed pose at its endpoint, a period of 1–30 seconds and a duration of 0.08–1 second shorter than the period. The closed pose is limited to 192 position/quaternion/scale tracks across 64 nodes. Missing or ambiguous targets, unsupported tracks, nonfinite poses and ownership overlap between mouth, gaze and blink reject the replacement. Asset-specific names and axes belong only to the separately supplied pack.

The shared `presentation-motion.js` module restores its prior overlay before each body/speech update, then layers eyelids and gaze over that frame's pose without accumulating rotations. Idle uses a small bounded gaze drift and deterministic blinks; participant attention centers gaze. Ambient face motion is disabled by the browser's reduced-motion preference. Explicit previews remain available. This is presentation animation and does not imply gaze sensing, person recognition or audience evidence.

The authenticated presentation operation `clearSessionOverride` requires the current override revision and the same CSRF, audience and between-turn checks as selection. Clearing retains an internal revision marker, so stale writes cannot recreate an older override. That marker is not an appearance package and is omitted from the effective selection; `overrideRevision` allows the next explicit session choice. Restores discard session selections and their markers while preserving endpoint defaults.

Runtime self-context reflects the saved session override or endpoint default as `configuredNotObserved` only when its pinned package is in the validated catalog (or it explicitly selects the built-in neutral presentation). A missing or changed package is `unavailable`; no saved choice is `notConfigured`. Shared/unknown protected audience state withholds the presentation configuration. Only an opaque selection revision reaches cognition: package names, paths and mappings remain outside the prepared request. This metadata does not observe renderer activity, physical visibility, camera input or playback. The same host-owned projection reaches typed and transcribed-audio requests; a client cannot supply its own presentation truth.

Schema `1.3.0` adds optional `speech` data for cached acknowledgment cues: a `cueSet`, a `poses` object mapping cue symbols to named pose clips, and optional `transitionSeconds` from 0 to 0.1 (default 0.04). It requires an existing amplitude mouth mapping and retains `capabilities.lipSync: "amplitude"` for ordinary answer playback. Older schemas reject `speech`. Each cue uses the terminal pose of exactly one declared clip; it does not replay that clip on a wall-clock timer. Packages may declare up to 32 cue symbols, 192 transform tracks per pose, 64 target nodes and 2,048 ordered finite keyframes per track. Only position, quaternion and scale tracks are supported. Ambiguous targets, invalid values and overlap with blink/gaze ownership reject the replacement.

The shared `presentation-speech.js` overlay follows the same `AudioContext.currentTime` sample offset and playback-segment identity as the cached audio. It restores its previous overlay before evaluating the next body and ordinary-speech pose. Stop, silence, an incompatible cue, a new segment or a rewound sample clock drops prior transitions. When answer audio preempts a cue, its amplitude pose takes control in the same frame. Reduced motion does not suppress speech-driven mouth movement. A compatible mapping is required for synchronized cues; without one the cue is skipped unless the user explicitly allows audio-only fallback. No catalog download, alignment or asset preparation is performed on turn acceptance. Avatar-specific pose names and calibration stay in the separately supplied package; fixture verification does not establish perceptual synchronization.

## Package access

The owner can share individual packages with enabled accounts. Each grant binds the recipient, package ID and exact manifest digest. The server checks these permissions when listing packages, selecting an appearance and serving resources or trusted adapters. The owner’s local authentication directory holds `presentation-sharing.json` separately from saved display choices. Restoring a saved choice alone cannot restore access.

## Remote selection with endpoint-local assets

A host may explicitly configure `presentationPackages.catalogOnly: true` with a directory containing only `index.json` and the corresponding package manifests. This mode validates manifest schemas, identity, paths and size bounds, and uses the same account permissions and saved choices as a full installation. It does not validate model bytes or prove that a renderer has observed the appearance. Runtime self-context remains `configuredNotObserved`. The default mode still validates every resource and model.

A catalog-only server never serves resource bytes, even if files are present. A local endpoint adapter must fully validate its own packages, authorize every resource request against the server's current authenticated and audience-filtered catalog, and require an exact manifest digest match. Recheck authorization before returning bytes, reject unavailable/revoked access, and disable caching. Do not create a second selection database or bypass canonical selection, revision, CSRF, busy-turn or audience checks. Package manifests and assets remain deployment-local; no private package enters source control or publishable archives.

## Changing a displayed appearance

When selecting or newly sharing a package, the catalog rechecks membership,
manifest and asset digests, required mapping names and the trusted adapter.
The metadata-only profile checks the manifest and leaves byte and renderer
admission to the endpoint. Revocation remains available for a broken package.

Daily lists both the saved choice and the actual display. The previous scene
remains available while the new one loads. A shared appearance gets a final
authorization check after decoding. If a replacement fails its first draw,
the renderer restores the prior scene and camera unless the display has
been retired. Loss of authorization clears private content.

Choose **Appearance settings** and **Restart display** after a graphics
failure. This retries the existing saved selection with a fresh canvas
without a preference write. Text stays available. **Preview animations**
uses the applied model's own state and gaze mappings. It discloses the idle
fallback and reduced motion and never generates speech or changes a grant.
A preview is temporary and can be stopped early.

## Moving the avatar and choosing a loop

Drag to turn or tilt the avatar. Use Shift-drag or the right mouse button
to move it with the pointer. Use Shift and the arrow keys to pan without
a mouse. Scroll to zoom and press Home to reset the view. A supported
physics profile responds to how fast you move. Zoom and resizing do not
create movement in the model.

For an appearance with authored animation families, open **Appearance
motion**. Choose an **Animation loop** and select **Play loop**. All parts
play in their declared order and start again from the first part. **Animation
time** covers the entire loop. **Use default loop** returns to the family
containing the appearance's idle animation. Daily remembers your selection
for this exact appearance and account on this device when local storage is
available. Switching appearances cannot carry a loop into a different model.

## Comparing soft-tissue motion on the web

In Daily, open **Appearance settings** and find **Appearance motion**.
Choose a named animation loop and start it. In **Physics solver**, switch
between **Current** and **PlotPhysics (preview)**. The switch takes effect
immediately and leaves the loop at the same time. Try a gentle pan, a faster
pan and a turn in each mode.

- **Current** is the default. Select it again to end the comparison.
  A newly loaded appearance starts on Current. The preview choice is not
  saved, sent to the server or shared with the iPhone.
- **PlotPhysics (preview)** is for adult avatars with a compatible pair of
  soft-tissue joints. The menu is disabled if the pair cannot be identified.
  Hair and collision use the existing solver in both modes. Enable
  **Soft-tissue movement** with a nonzero intensity and choose **Apply
  physics** to see the difference. Reduce Motion still applies.
- **Reset physics defaults** restores the current solver and default values.

This comparison uses the [PlotPhysics browser implementation](https://github.com/NexRushVr/plotphysics/blob/0948178b16b4d61dc2e09fc5e6586bbfaa299b91/docs/index.html)
and its default combined preset. It drives the pair from the animated
torso and view motion. Lifestream caps the offset at 8 cm. The fit is fixed, with no measurement of the
avatar, automatic garment detection or separate arm input. It does not
install Unity or change the appearance files. See the [third-party
notices](../THIRD_PARTY_NOTICES.md) for provenance and licensing.
