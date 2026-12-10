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
      guard start.isFinite, buffer.format.sampleRate > 0 else {
        unavailable = true
        return
      }
      let firstFrame: Int?
      if let channels = buffer.floatChannelData {
        firstFrame = firstNonzeroFrame(in: buffer, channels: channels, zero: 0)
      } else if let channels = buffer.int16ChannelData {
        firstFrame = firstNonzeroFrame(in: buffer, channels: channels, zero: 0)
      } else {
        unavailable = true
        return
      }
      if let firstFrame {
        firstSignal = start + Double(firstFrame) / buffer.format.sampleRate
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

private func firstNonzeroFrame<Sample: Equatable>(
  in buffer: AVAudioPCMBuffer, channels: UnsafePointer<UnsafeMutablePointer<Sample>>, zero: Sample
) -> Int? {
  let channelCount = Int(buffer.format.channelCount)
  let stride = buffer.stride
  for frame in 0..<Int(buffer.frameLength) {
    for channel in 0..<channelCount where channels[channel][frame * stride] != zero {
      return frame
    }
  }
  return nil
}
