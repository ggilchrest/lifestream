// SPDX-License-Identifier: Apache-2.0
import Foundation

/// One scoped manifest exchange bounds the local-minus-server monotonic
/// offset. It is not a measured acoustic latency or a synchronized wall clock.
public struct AcknowledgmentClockCalibration {
    public static let serverClock = "server-performance-now/1"
    public let timeOriginMs: Double
    public let monotonicMs: Double
    public let sentMs: Double
    public let receivedMs: Double
    public var roundTripMs: Double { receivedMs - sentMs }
    public var offsetLowerMs: Double { sentMs - monotonicMs }
    public var offsetUpperMs: Double { receivedMs - monotonicMs }

    public init?(timing: [String: Any]?, sentMs: Double, receivedMs: Double) {
        guard timing?["clock"] as? String == Self.serverClock,
              let origin = AcknowledgmentAmplitude.number(timing?["timeOriginMs"]), origin >= 0,
              let mono = AcknowledgmentAmplitude.number(timing?["monotonicMs"]), mono >= 0,
              sentMs.isFinite, receivedMs.isFinite, sentMs >= 0, receivedMs >= sentMs,
              (receivedMs-sentMs).isFinite, (sentMs-mono).isFinite, (receivedMs-mono).isFinite else { return nil }
        self.timeOriginMs = origin
        self.monotonicMs = mono
        self.sentMs = sentMs
        self.receivedMs = receivedMs
    }

    public var metadata: [String: Any] {
        ["clock": Self.serverClock, "timeOriginMs": timeOriginMs, "monotonicMs": monotonicMs,
         "localClock": "ProcessInfo.systemUptime*1000", "sentMs": sentMs, "receivedMs": receivedMs,
         "roundTripMs": roundTripMs, "localMinusServerLowerMs": offsetLowerMs,
         "localMinusServerUpperMs": offsetUpperMs]
    }
}
