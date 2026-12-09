// Aggregate-only probe: checks existing mic authorization and captures no files.
import AVFoundation
import Foundation

final class Meter: @unchecked Sendable {
  private let lock = NSLock()
  private var sum = 0.0
  private var samples = 0
  func receive(_ buffer: AVAudioPCMBuffer) {
    guard let channel = buffer.floatChannelData?[0] else { return }
    var power = 0.0
    for i in 0..<Int(buffer.frameLength) { power += Double(channel[i * buffer.stride] * channel[i * buffer.stride]) }
    lock.lock()
    sum += power
    samples += Int(buffer.frameLength)
    lock.unlock()
  }
  func snapshot() -> (Double, Int) {
    lock.lock()
    defer { lock.unlock() }
    return (sum, samples)
  }
}

guard CommandLine.arguments.count == 2,
  ["plain", "voice"].contains(CommandLine.arguments[1]) else {
  fputs("usage: microphone_probe plain|voice\n", stderr); exit(2)
}
guard AVCaptureDevice.authorizationStatus(for: .audio) == .authorized else {
  fputs("microphone not already authorized; no request made\n", stderr); exit(3)
}
let engine = AVAudioEngine()
let input = engine.inputNode
let voice = CommandLine.arguments[1] == "voice"
do {
  if voice { try input.setVoiceProcessingEnabled(true) }
  let format = input.outputFormat(forBus: 0)
  guard format.channelCount > 0, format.sampleRate > 0 else {
    fputs("no input format\n", stderr); exit(4)
  }
  let meter = Meter()
  input.installTap(onBus: 0, bufferSize: 4096, format: format) { buffer, _ in
    meter.receive(buffer)
  }
  defer { engine.stop(); input.removeTap(onBus: 0) }
  try engine.start()
  Thread.sleep(forTimeInterval: 1)
  let before = meter.snapshot()
  let player = Process()
  player.executableURL = URL(fileURLWithPath: "/usr/bin/say")
  player.arguments = ["-v", "Luciana", "Precisamos revisar o plano de entrega amanhã antes da reunião da equipe."]
  try player.run()
  player.waitUntilExit()
  let after = meter.snapshot()
  guard player.terminationStatus == 0 else { throw NSError(domain: "playback", code: Int(player.terminationStatus)) }
  let count = after.1 - before.1
  let rms = count > 0 ? sqrt(max(0, after.0 - before.0) / Double(count)) : 0
  let output: [String: Any] = ["mode": CommandLine.arguments[1], "sampleRate": format.sampleRate,
    "channels": format.channelCount, "interleaved": format.isInterleaved, "samplesDuringPlayback": count, "rmsDuringPlayback": rms]
  let json = try JSONSerialization.data(withJSONObject: output, options: [.sortedKeys])
  print(String(decoding: json, as: UTF8.self))
} catch {
  fputs("probe failed: \(error.localizedDescription)\n", stderr); exit(1)
}
