// SPDX-License-Identifier: Apache-2.0
import Foundation
import CoreFoundation

/// The paired track describes the final PCM's actual energy, not phonemes.
public enum AcknowledgmentAmplitude {
    public static let cueSet = "lifestream-pcm-amplitude/1"
    public static let analysisRevision = "rms-20ms-q4/1"
    public static let classes = ["rest", "low", "medium", "high"]

    public struct Interval: Equatable {
        public let startMs: Double
        public let endMs: Double
        public let cue: String
        public init(startMs: Double, endMs: Double, cue: String) {
            self.startMs = startMs
            self.endMs = endMs
            self.cue = cue
        }
    }

    /// JSON booleans are not numeric timing or format values.
    public static func number(_ value: Any?) -> Double? {
        guard let value = value as? NSNumber, CFGetTypeID(value) != CFBooleanGetTypeID(),
              value.doubleValue.isFinite else { return nil }
        return value.doubleValue
    }
    public static func interval(_ raw: [String: Any]) -> Interval? {
        guard let start = number(raw["startMs"]), let end = number(raw["endMs"]),
              let cue = raw["cue"] as? String, classes.contains(cue) else { return nil }
        return .init(startMs: start, endMs: end, cue: cue)
    }

    /// Canonical 20 ms windows with adjacent equal classes coalesced, using
    /// the same normalized signed PCM16 samples and thresholds as the host.
    public static func intervals(_ samples: [Float]) -> [Interval]? {
        guard !samples.isEmpty, samples.count <= 144_000,
              samples.allSatisfy({ $0.isFinite && $0 >= -1 && $0 < 1 }) else { return nil }
        var result = [Interval]()
        for start in stride(from: 0, to: samples.count, by: 960) {
            let end = min(samples.count, start + 960)
            var energy = 0.0
            for index in start..<end {
                let sample = Double(samples[index])
                energy += sample * sample
            }
            let rms = sqrt(energy / Double(end - start))
            let cue = rms < 0.015 ? "rest" : rms < 0.06 ? "low" : rms < 0.16 ? "medium" : "high"
            let startMs = Double(start) / 48, endMs = Double(end) / 48
            if let previous = result.last, previous.cue == cue {
                result[result.count - 1] = Interval(startMs: previous.startMs, endMs: endMs, cue: cue)
            } else {
                result.append(Interval(startMs: startMs, endMs: endMs, cue: cue))
            }
        }
        return result
    }

    public static func validates(_ intervals: [Interval], samples: [Float]) -> Bool {
        // Equality rejects gaps, overlaps, wrong boundaries/classes, unknown
        // values and incomplete coverage, even with a matching artifact hash.
        guard let expected = self.intervals(samples) else { return false }
        return intervals == expected
    }
}
