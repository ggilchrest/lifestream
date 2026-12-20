// SPDX-License-Identifier: Apache-2.0
#if canImport(AVFoundation)
import AVFoundation

/// AVAudioPlayerNode can return a non-nil but invalid lastRenderTime before
/// the first render or during route/graph changes. Passing it to
/// playerTime(forNodeTime:) can raise an Objective-C AVFAudio exception.
public enum PlaybackRenderClock {
    public struct Sample {
        public let render: AVAudioTime
        public let player: AVAudioTime
        public var offset: Int64 { player.sampleTime }
    }

    /// A conversion is permitted only after validating the node timestamp.
    /// Invalid or unrendered clocks are absence of presentation evidence,
    /// never a reason to delay or discard the actual answer PCM.
    public static func sample(nodeTime: AVAudioTime?, maximumSamples: Int64,
                              expectedRate: Double = 48_000,
                              convert: (AVAudioTime) -> AVAudioTime?) -> Sample? {
        guard maximumSamples > 0, expectedRate.isFinite, expectedRate > 0,
              let render = nodeTime, render.isHostTimeValid, render.isSampleTimeValid,
              render.sampleRate.isFinite, render.sampleRate > 0, render.sampleTime >= 0 else { return nil }
        guard let clock = convert(render), clock.isSampleTimeValid,
              clock.sampleRate.isFinite, clock.sampleRate == expectedRate,
              clock.sampleTime >= 0, clock.sampleTime < maximumSamples else { return nil }
        return Sample(render: render, player: clock)
    }

    public static func sample(player: AVAudioPlayerNode, maximumSamples: Int64,
                              expectedRate: Double = 48_000) -> Sample? {
        guard player.isPlaying else { return nil }
        return sample(nodeTime: player.lastRenderTime, maximumSamples: maximumSamples,
                      expectedRate: expectedRate) { player.playerTime(forNodeTime: $0) }
    }
}
#endif
