import assert from "node:assert/strict";
import { test } from "node:test";
import { FixtureSpeechToTextProvider, FixtureTextToSpeechProvider } from "../../providers-fixture/src/voice/providers.ts";
import { FixturePlaybackSink } from "../../providers-fixture/src/voice/playback.ts";
import { VoicePipeline } from "../src/voice/pipeline.ts";

const format = { encoding: "pcm_s16le" as const, sampleRateHz: 16000 as const, channels: 1 as const };
const audio = async function* () { yield { type: "frame" as const, audioInputId: "a", frame: { frameId: "f", sequence: 0, format, sampleOffset: 0, sampleCount: 10, dataBase64: "AAAA" } }; yield { type: "end" as const, audioInputId: "a", nextSequence: 1, sampleCount: 10 }; };

test("pipeline streams first playback before inference completes", async () => { let inferenceDone = false; const sink = new FixturePlaybackSink(2); const pipeline = new VoicePipeline(new FixtureSpeechToTextProvider(), async function* () { yield "hello"; assert.equal(inferenceDone, false); inferenceDone = true; }, new FixtureTextToSpeechProvider(), sink, (() => { let t = 0; return () => ++t; })()); const result = await pipeline.run({ audio: audio(), format, speechRequest: { deadlineAt: "2026-09-07T00:01:00Z", now: () => "2026-09-07T00:00:00Z" } }); assert.equal(result.status, "succeeded"); assert.ok(result.milestones.some((m) => m.name === "playback.accepted")); assert.equal(sink.played.length, 1); });

test("pipeline disconnect/cancellation closes playback and does not resume", async () => { const controller = new AbortController(); controller.abort(); const sink = new FixturePlaybackSink(1); const result = await new VoicePipeline(new FixtureSpeechToTextProvider(), async function* () { yield "never"; }, new FixtureTextToSpeechProvider(), sink, () => 1).run({ audio: audio(), format, speechRequest: { deadlineAt: "2026-09-07T00:01:00Z", now: () => "2026-09-07T00:00:00Z" }, signal: controller.signal }); assert.equal(result.status, "cancelled"); assert.equal(sink.closed, true); });

test("pipeline propagates one canonical expression through safe speech and trace before PCM", async () => { const trace = new (await import("../src/observability/outbox.ts")).TraceOutbox(); const sink = new FixturePlaybackSink(2); const decision = { decisionId: "expression-7", revision: 4, valence: 0.7, arousal: 0.8, urgency: "high" as const, deliveryMode: "celebration" as const, pace: 0.6, energy: 0.9 }; const result = await new VoicePipeline(new FixtureSpeechToTextProvider(), async function* () { yield "[[INTERNAL]] Great news!"; }, new FixtureTextToSpeechProvider(), sink, () => 1).run({ audio: audio(), format, interactionId: "interaction-7", expressionDecision: decision, trace, speechRequest: { deadlineAt: "2026-09-07T00:01:00Z", now: () => "2026-09-07T00:00:00Z" } }); assert.equal(result.status, "succeeded"); assert.equal(sink.played.length, 1); const events = trace.pending(); assert.deepEqual(events.map((event) => event.payload.event), ["speech.delivery.requested", "speech.delivery.applied"]); assert.equal(events[1]?.payload.decisionId, "expression-7"); assert.equal(events[1]?.payload.decisionRevision, 4); assert.equal(events[1]?.payload.segmentId, "segment-0"); });

test("provider framing and playback acceptance cannot establish first audible word", async () => {
  const sink = new FixturePlaybackSink(4);
  const pipeline = new VoicePipeline(new FixtureSpeechToTextProvider(), async function* () {
    yield "[[INTERNAL]]";
    yield "Ready.";
    assert.equal(sink.played.length, 1);
    yield "Next sentence.";
  }, new FixtureTextToSpeechProvider(), sink, (() => { let n = 0; return () => ++n; })());
  const result = await pipeline.run({ audio: audio(), format,
    speechRequest: { deadlineAt: "2026-09-07T00:01:00Z", now: () => "2026-09-07T00:00:00Z" } });
  assert.equal(result.status, "succeeded");
  assert.deepEqual(result.milestones.filter(m => m.name !== 'stt.partial').map(m => m.name),
    ["stt.request", "stt.commit", "inference.request", "inference.first-token",
     "inference.first-useful-token", "segment.first", "tts.request", "tts.first-audio", "playback.accepted"]);
  assert.equal(new Set(sink.played.map(frame => frame.segmentId)).size, 2);
});
