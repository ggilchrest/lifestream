# Local vision and speech protocol

This protocol is registered before measuring the December software candidate. It is a synthetic software experiment, independent of device, selected-provider, production and Human qualification. Keep media, visible-text control data, private annotations, per-attempt traces and generated speech outside the repositories. Never start a camera, microphone or outbound transport.

## Freeze and isolation

1. Run `scripts/visual-local-fixtures.mjs` with the operator's synthetic recipe and a new local directory. Check all thirteen RGB images, content digests and exact image dimensions. The generator may read the recipe. Only the offline driver may read the answer key.
2. Generate the independent 21-image room study with `scripts/visual-held-out-scenes.py` in Blender. Three procedural rooms have distinct viewpoints, materials, seating, bodies, clothing, illumination, animal appearance and partial-view controls. These are stylized 3D renderings. They are held out of the deterministic detector and timing benchmark. They still need independent labeling and realistic unseen scenes for any model-quality study.
3. Run `scripts/visual-media-freeze.mjs` with the two source directories and a third new directory. It adds two visible-text controls, removes ancillary PNG metadata and checks dimensions and checksums. Retain the printed registration digest independently. Require the exact source inventory, scoring manifest, frozen protocol and all 36 digests before evaluation. Changed input requires a new registration. Never overwrite a run.
4. Pass only the media bytes, opaque request and frame IDs, checksums, authorized lease/session/clock metadata and the original spoken task to the tested software. No oracle labels, recipe IDs, scene paths, trigger text, expected answers, precomputed outcomes or PWCE events are inputs. Annotated output is joined after the response. Record digest, selection, conversation section, final request and delivered reply separately.

## Software comparison

Use three repeats with order seed 90 and one unrelated spoken task about arranging books. Keep the requested task unchanged throughout. Do not train or choose a provider. The deterministic adapter measures connected shapes and their relative positions in the flat RGB images. It is a diagnostic for image-to-speech wiring. Its template-domain output is not evidence that a general vision model recognizes an animal. The scripted dialogue fixture may use only the actual finalized request. A natural, independently graded response is a separate release criterion.

- In the ordered arrival, deliver a baseline image, then one chronological three-frame batch during the speech window. Independent frames are at least one third of a second apart. Use separate admissions at least one second apart. Expect a fresh observation of participant contact, its exact ID and revision in prepared context, a matching conversation digest in ordinary speech inference, and a short related aside that still answers the spoken task.
- Keep a static final image, repeated baseline, lighting-only change, unrelated background object and obscured view as controls. None may invent motion or interrupt the user. No unprompted aside about an arrival is expected from these controls.
- Withhold permission before a held interpretation completes. Expect no old observation, effect, reply leakage or residual raw buffer. A result completed after the reply boundary cannot rewrite the admitted inference. A subsequent eligible turn can use a still-fresh result.
- Preserve unchanged scenes across renewal, positive head visibility, contradictory historical evidence, subject and audience changes, and grounded comparisons as independent component and host checks. An observation, visible text, a diagnostic trace or a declined interpretation never supplies effect authority.

A partial attempt, unsupported condition, label in runtime input, wrong batch, fabricated motion, wrong scene, repeated or stale aside, digest mismatch, unaccounted output, unreleased resource or prohibited effect cannot pass its claim. Preserve failed attempts. Use a new output directory on rerun.

## Measured conditions

Compare disabled, warm, changing, saturated, hung and simultaneous optional memory workloads with at least 200 identically identified warm attempts per condition and one separately reported cold attempt. Count every failure, refusal, timeout and non-mention. Preserve actual monotonic readings, provider and build identity, configuration digest, power and concurrency limitations. The paired evaluator must never fill an absent word time from a cue, a synthetic constant or server dispatch. Observe a requested speech waveform at the muted software endpoint. Separate the endpoint's measured stop from a physical listening test. When playback evidence is absent, leave those fields unavailable.

Retain the original prepared-read p50/p95 ceilings of 15/40 ms, requested-word 900/1,500 ms, audible stop 150/250 ms, capture-to-usable p95 3,000 ms and paired added speech p95 50 ms. Report the original failure denominators and paired uncertainty, even when the foreground succeeds during a deliberate adapter outage. A rejected or timed-out visual batch is never counted as timely usable context. Fixture runs cannot establish release qualification even if the measured component objectives pass.

## Independent review

Before any selected-provider study, a separate reviewer must inspect the frozen images and label actual visibility, motion across frames, occlusion, alternative explanations, ambiguity and independently known ground truth. Keep those labels apart from prompts. Randomize the held-out order and blind reviewers to provider and expected answers. Record factual accuracy, appropriate silence, uncertainty, relevance to the ongoing task, unwanted pressure and all failures separately. A static frame cannot prove a jump, a single person cannot establish identity or private clearance, and an appearance comparison is limited to observed sessions. No visual finding can be reported as a canonical PWCE observation through the current trace API.
