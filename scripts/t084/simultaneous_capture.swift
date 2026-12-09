// Experimental synthetic-only recorder. Never requests authorization or changes a route.
import AVFoundation
import CoreGraphics
import CoreMedia
import Foundation
import ScreenCaptureKit

final class Recorder: NSObject, SCStreamOutput, @unchecked Sendable {
  private let lock = NSLock()
  private let directory: URL
  private var files: [String: AVAudioFile] = [:]
  private var events: [[String: Any]] = []
  private var failure: String?
  private var closed = false
  init(directory: URL) { self.directory = directory }

  func append(_ buffer: AVAudioPCMBuffer, source: String, time: Double) {
    lock.lock(); defer { lock.unlock() }
    guard failure == nil, !closed else { return }
    do {
      if files[source] == nil {
        files[source] = try AVAudioFile(forWriting: directory.appendingPathComponent("\(source).wav"),
          settings: buffer.format.settings, commonFormat: buffer.format.commonFormat,
          interleaved: buffer.format.isInterleaved)
      }
      guard let file = files[source], file.processingFormat == buffer.format else {
        throw NSError(domain: "format changed", code: 1)
      }
      let offset = file.length
      try file.write(from: buffer)
      events.append(["source": source, "startFrame": offset, "frames": Int(buffer.frameLength),
                     "timestampSeconds": time, "sampleRate": buffer.format.sampleRate,
                     "channels": Int(buffer.format.channelCount)])
    } catch { failure = "\(source): \(error)" }
  }

  func stream(_ stream: SCStream, didOutputSampleBuffer sample: CMSampleBuffer, of type: SCStreamOutputType) {
    guard type == .audio, sample.isValid, CMSampleBufferDataIsReady(sample),
      let description = sample.formatDescription else { return }
    let format = AVAudioFormat(cmAudioFormatDescription: description)
    let count = CMSampleBufferGetNumSamples(sample)
    guard count > 0, count <= 96_000,
      let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(count)) else { return }
    buffer.frameLength = AVAudioFrameCount(count)
    guard CMSampleBufferCopyPCMDataIntoAudioBufferList(sample, at: 0, frameCount: Int32(count),
      into: buffer.mutableAudioBufferList) == noErr else { return }
    append(buffer, source: "system", time: CMSampleBufferGetPresentationTimeStamp(sample).seconds)
  }

  func finish(mode: String) throws {
    lock.lock(); defer { lock.unlock() }
    closed = true
    files.removeAll()
    if let failure { throw NSError(domain: failure, code: 1) }
    guard Set(events.compactMap { $0["source"] as? String }) == Set(["mic", "system"]) else {
      throw NSError(domain: "missing source", code: 1)
    }
    let report: [String: Any] = ["mode": mode, "events": events,
      "clockWarning": "Mic host time and system presentation time require independent calibration; concatenation does not fill gaps."]
    let data = try JSONSerialization.data(withJSONObject: report, options: [.prettyPrinted, .sortedKeys])
    try data.write(to: directory.appendingPathComponent("timestamps.json"), options: .atomic)
  }
}

@main struct Capture {
  static func main() async {
    let args = CommandLine.arguments
    guard args.count == 4, ["plain", "voice"].contains(args[1]),
      let seconds = Int(args[2]), (1...120).contains(seconds) else {
      fputs("usage: simultaneous_capture plain|voice seconds new-output-directory\n", stderr); exit(2)
    }
    guard AVCaptureDevice.authorizationStatus(for: .audio) == .authorized,
      CGPreflightScreenCaptureAccess() else {
      fputs("permissions not already available; no request made\n", stderr); exit(3)
    }
    do {
      let directory = URL(fileURLWithPath: args[3], isDirectory: true)
      guard !FileManager.default.fileExists(atPath: directory.path) else {
        throw NSError(domain: "output directory already exists", code: 1)
      }
      try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false,
        attributes: [.posixPermissions: 0o700])
      let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
      guard let display = content.displays.first else { throw NSError(domain: "no display", code: 1) }
      let config = SCStreamConfiguration()
      config.capturesAudio = true; config.captureMicrophone = false
      config.excludesCurrentProcessAudio = true; config.sampleRate = 48_000; config.channelCount = 2
      config.width = 2; config.height = 2
      let recorder = Recorder(directory: directory)
      let stream = SCStream(filter: SCContentFilter(display: display, excludingApplications: [], exceptingWindows: []), configuration: config, delegate: nil)
      try stream.addStreamOutput(recorder, type: .audio, sampleHandlerQueue: DispatchQueue(label: "t084.system"))
      let engine = AVAudioEngine()
      let input = engine.inputNode
      if args[1] == "voice" { try input.setVoiceProcessingEnabled(true) }
      let format = input.outputFormat(forBus: 0)
      guard format.channelCount > 0, format.sampleRate > 0 else { throw NSError(domain: "no input format", code: 1) }
      input.installTap(onBus: 0, bufferSize: 4096, format: format) { buffer, time in
        recorder.append(buffer, source: "mic", time: AVAudioTime.seconds(forHostTime: time.hostTime))
      }
      var tapInstalled = true
      defer { engine.stop(); if tapInstalled { input.removeTap(onBus: 0) } }
      try await stream.startCapture()
      do {
        try engine.start()
        try await Task.sleep(for: .seconds(seconds))
        engine.stop(); input.removeTap(onBus: 0); tapInstalled = false
        try await stream.stopCapture()
        try recorder.finish(mode: args[1])
      } catch { try? await stream.stopCapture(); throw error }
    } catch { fputs("capture failed: \(error)\n", stderr); exit(1) }
  }
}
