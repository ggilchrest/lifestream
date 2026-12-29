export type Milestone = { name: string; clockId: string; reading: number };
export type InteractionLatencyMetrics = {
  ttft: number | null;
  ttfsw: number | null;
  firstSegment: number | null;
  firstSample: number | null;
};

/** A callback accepting a frame, a cue and an audible answer are separate observations. */
export function calculateLatency(milestones: readonly Milestone[]): InteractionLatencyMetrics {
  const clock = milestones[0]?.clockId;
  const first = new Map<string, number>();
  let previous = 0;
  for (const { name, reading, clockId } of milestones) {
    if (!clock?.trim() || clockId !== clock || !Number.isFinite(reading) || reading < previous)
      throw new Error("latency clock domain mismatch or invalid monotonic reading");
    if (name === "turn.commit" && first.has(name)) throw new Error("latency requires a single turn");
    if (!first.has(name)) first.set(name, reading);
    previous = reading;
  }
  const turn = first.get("turn.commit");
  function elapsed(name: string) {
    const end = first.get(name);
    return turn === undefined || end === undefined || end < turn ? null : end - turn;
  }
  return {
    ttft: elapsed("inference.first-useful-token"),
    ttfsw: elapsed("playback.first-audible-word"),
    firstSegment: elapsed("segment.first"),
    firstSample: elapsed("playback.first-sample")
  };
}
