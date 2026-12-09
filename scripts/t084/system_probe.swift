// Audio-only aggregate meter. It does not register screen output or save samples.
import AVFoundation
import CoreGraphics
import CoreMedia
import Foundation
import ScreenCaptureKit

final class Receiver: NSObject, SCStreamOutput, @unchecked Sendable {
  private let lock = NSLock()
  private var power = 0.0
  private var samples = 0
  func stream(_ stream: SCStream, didOutputSampleBuffer sample: CMSampleBuffer,
              of type: SCStreamOutputType) {
    guard type == .audio, sample.isValid, CMSampleBufferDataIsReady(sample),
      let desc = sample.formatDescription else { return }
    let format = AVAudioFormat(cmAudioFormatDescription: desc)
    let count = CMSampleBufferGetNumSamples(sample)
    guard count > 0, count <= 96_000,
      let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(count)) else { return }
    buffer.frameLength = AVAudioFrameCount(count)
    guard CMSampleBufferCopyPCMDataIntoAudioBufferList(sample, at: 0, frameCount: Int32(count),
      into: buffer.mutableAudioBufferList) == noErr, let channel = buffer.floatChannelData?[0] else { return }
    var p = 0.0
    for i in 0..<count { p += Double(channel[i * buffer.stride] * channel[i * buffer.stride]) }
    lock.lock(); power += p; samples += count; lock.unlock()
  }
  func snapshot() -> (Double, Int) {
    lock.lock(); defer { lock.unlock() }; return (power, samples)
  }
}

@main struct Probe {
  static func main() async {
    guard CGPreflightScreenCaptureAccess() else {
      fputs("screen preflight denied; no request made\n", stderr); exit(3)
    }
    do {
      let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
      guard let display = content.displays.first else { throw NSError(domain: "no display", code: 1) }
      let config = SCStreamConfiguration()
      config.capturesAudio = true; config.captureMicrophone = false
      config.excludesCurrentProcessAudio = true; config.sampleRate = 48_000; config.channelCount = 2
      config.width = 2; config.height = 2
      let receiver = Receiver()
      let stream = SCStream(filter: SCContentFilter(display: display, excludingApplications: [], exceptingWindows: []), configuration: config, delegate: nil)
      try stream.addStreamOutput(receiver, type: .audio, sampleHandlerQueue: DispatchQueue(label: "t084.system"))
      try await stream.startCapture()
      do {
        try await Task.sleep(for: .seconds(1))
        let before = receiver.snapshot()
        let player = Process(); player.executableURL = URL(fileURLWithPath: "/usr/bin/say")
        player.arguments = ["-v", "Luciana", "Precisamos revisar o plano de entrega amanhã antes da reunião da equipe."]
        try player.run(); player.waitUntilExit()
        try await Task.sleep(for: .milliseconds(300))
        let after = receiver.snapshot()
        guard player.terminationStatus == 0 else { throw NSError(domain: "playback", code: Int(player.terminationStatus)) }
        let count = after.1 - before.1
        let rms = count > 0 ? sqrt(max(0, after.0 - before.0) / Double(count)) : 0
        let data = try JSONSerialization.data(withJSONObject: ["samplesDuringPlayback": count, "rmsDuringPlayback": rms, "requestedSampleRate": 48000], options: [.sortedKeys])
        print(String(decoding: data, as: UTF8.self))
        try await stream.stopCapture()
      } catch { try? await stream.stopCapture(); throw error }
    } catch { fputs("system probe failed: \(error.localizedDescription)\n", stderr); exit(1) }
  }
}
