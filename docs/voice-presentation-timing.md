# Speech timing and mouth motion

Open **Session → Effective endpoint configuration** in the shared administration view after confirming a private audience. The timing section lists the adapter and its revision, configured cue set, renderer pose names, rate, calibration, declared tolerance and fallback. A refresh reads the selected configuration without starting playback. A compatible configuration does not certify the sound or appearance of an actual turn.

| Source | Clock and eligibility | When it cannot run |
| --- | --- | --- |
| Ordinary speech level | The endpoint samples the scheduled PCM within the current segment. The existing wire profile is 48,000 Hz, mono, signed PCM16. | Close the mouth when no sample is playing. A renderer with no matching mouth binding can still play speech. |
| Recorded acknowledgment | Verify the selected voice, clip bytes, timing digest and cue set against the live renderer. Use the segment sample within that recording. | Skip an unavailable required pairing. Audio-only fallback needs the existing explicit permission. The ordinary answer can still play. |
| Timed ordinary speech | A host that supplies `ServerOptions.speechTiming` selects a local adapter for already available timing. Alignments must match the output owner, interaction, endpoint, voice revision, frame, segment, rate and mapping. | Missing alignment, unknown tolerance, unavailable adapter, unsupported clock or excessive error withdraws the track. Ordinary speech and permitted amplitude playback continue. |

## Integrating a timing source

The development conversation page uses the same schedule as Control for
replies and voice previews. Allow 80 ms after the first audio chunk arrives.
If another chunk arrives before the queue empties, it continues at the end
of the previous chunk. A drained queue gets 20 ms to resume. Stop clears
the old schedule. Changing this lead time does not measure the sound
at the speaker or qualify a renderer.

The interface lives in `packages/runtime/src/voice/segment-timing.ts`. Keep its configuration reference a public opaque label. Credentials and raw voice material stay with the provider. Select the adapter at host composition. The current amplitude-only path needs no separate service. Supplying a renderer map alone cannot generate a timed speech track.

1. Declare the adapter revision and supported sample rates, cue and mapping revisions, health, measured adjustment in milliseconds, and the maximum tolerated error. A missing tolerance remains unqualified.
2. On the existing PCM path, `observe` receives only current frame coordinates. Read already prepared alignment metadata synchronously. Never call another model, read a device or fetch over the network on this path.
3. Return the same coordinates, the observed sample index and at most 64 ordered, non-overlapping cue spans intersecting this frame. Each span includes its first sample and excludes its end sample. Preserve the original start of a cue spanning multiple buffers. Sample zero is the start of the current speech segment. Read-aloud keeps a separate aggregate count for endpoint settlement.
4. The clock subtracts the declared calibration from the observed offset. Drift is the change from the first accepted offset of this segment. Either value outside the declared tolerance retires the track for this segment. Timing cannot extend an expired lease or make an incomplete response successful.
5. Web output uses `AudioContext.currentTime`. The native phone uses a validated `AVAudioPlayerNode.playerTime`. Each queued buffer keeps its own coordinates. A drained buffer rebases on the next playable audio. Stop, mute, interruption, profile replacement and handoff withdraw the old motion. A timeline reset never authorizes a new output owner.
6. Three package schema 1.3 limits pose transitions to 100 ms on the selected sample clock, including when the user has chosen slower amplitude smoothing. The mouth overlay restores the underlying pose every frame. Blink and gaze keep their own targets.

## Verification

Use a fixture provider for repeatable software timing. Record the clock, profile, cue source, provider and asset revisions, queue restarts, offset, drift, tolerance and outliers. In a rendered browser, record the sample time at pose submission. Do not interpret that value as speaker latency. For perceptual qualification use the approved voice, renderer and physical route, and record a separate listening and visual decision. A fallback cannot satisfy the timed-provider claim.
