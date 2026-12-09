import AVFoundation
import Foundation

// Only exact digital zero is classified as silence. Unsupported formats fail open.
public final class InitialSilenceGate: @unchecked Sendable {
  private let lock = NSLock()
  private var firstSignal: Double?
  private var unavailable = false

  public init() {}

  public func observe(_ buffer: AVAudioPCMBuffer, start: Double) {
    lock.withLock {
      guard firstSignal == nil, !unavailable else { return }
      guard start.isFinite, buffer.format.sampleRate > 0,
        let channels = buffer.floatChannelData
      else {
        unavailable = true
        return
      }
      let stride = buffer.stride
      for frame in 0..<Int(buffer.frameLength) {
        for channel in 0..<Int(buffer.format.channelCount) {
          if channels[channel][frame * stride] != 0 {
            firstSignal = start + Double(frame) / buffer.format.sampleRate
            return
          }
        }
      }
    }
  }

  public func allows(end: Double) -> Bool {
    lock.withLock {
      guard end.isFinite, !unavailable else { return true }
      guard let firstSignal else { return false }
      return end > firstSignal
    }
  }
}
