import AVFoundation
import Speech
import Synchronization
import Testing

@testable import MeetingCopilotAudio

private func analyzerFormat() throws -> AVAudioFormat {
  // Match a supported SpeechTranscriber format without loading language assets.
  try #require(
    AVAudioFormat(
      commonFormat: .pcmFormatInt16, sampleRate: 16_000, channels: 1, interleaved: false))
}

@available(macOS 26.0, *)
private func silence(sampleRate: Double = 48_000) throws -> AVAudioPCMBuffer {
  let format = try #require(AVAudioFormat(standardFormatWithSampleRate: sampleRate, channels: 1))
  let buffer = try #require(AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 1024))
  buffer.frameLength = 1024
  let channels = try #require(buffer.floatChannelData)
  channels[0].update(repeating: 0, count: 1024)
  return buffer
}

@Test @MainActor @available(macOS 26.0, *)
func microphoneTapAcceptsAudioFromBackgroundQueue() async throws {
  let format = try analyzerFormat()
  let errors = Mutex<[AudioFailure]>([])
  let ingress = AudioIngress(format: format) { error in errors.withLock { $0.append(error) } }
  let tap = makeMicrophoneTap(ingress: ingress)

  try await Task.detached {
    let buffer = try silence()
    tap(buffer, AVAudioTime(sampleTime: 0, atRate: 48_000))
  }.value

  ingress.finish()
  var received = 0
  for await _ in ingress.inputs { received += 1 }
  #expect(received == 1)
  #expect(errors.withLock { $0.isEmpty })
}

@Test(arguments: [8_000.0, 16_000.0, 44_100.0, 48_000.0, 96_000.0])
func microphoneTapRequestsSupportedDuration(sampleRate: Double) throws {
  let frames = try #require(microphoneTapBufferSize(sampleRate: sampleRate))
  #expect(Double(frames) / sampleRate == 0.2)
}

@Test(arguments: [0.0, -1.0, .nan, .infinity, -.infinity, .greatestFiniteMagnitude])
func microphoneTapRejectsInvalidSampleRate(sampleRate: Double) {
  #expect(microphoneTapBufferSize(sampleRate: sampleRate) == nil)
}

@Test @MainActor @available(macOS 26.0, *)
func microphoneCaptureRejectsMissingDefaultInputBeforeInstallingTap() async throws {
  let format = try analyzerFormat()
  let ingress = AudioIngress(format: format) { _ in Issue.record("Unexpected ingress failure") }
  let capture = MicrophoneCapture(ingress: ingress, defaultInputAvailable: { false })
  do {
    try await capture.start()
    Issue.record("Expected missing input to fail before tap installation")
  } catch AudioFailure.audioFormat {
    // Expected safe failure: AVAudioEngine installTap is never called.
  } catch {
    Issue.record("Unexpected failure: \(type(of: error))")
  }
  ingress.finish()
}

@Test @available(macOS 26.0, *)
func conversionOwnsBuffersAndFinishRejectsLateAudio() async throws {
  let errors = Mutex<[AudioFailure]>([])
  let format = try analyzerFormat()
  let ingress = AudioIngress(format: format) { error in errors.withLock { $0.append(error) } }
  let input = try silence()
  ingress.receive(input)
  ingress.finish()
  ingress.receive(input)
  var count = 0
  for await item in ingress.inputs {
    let converted = item.buffer
    #expect(converted.format == format)
    #expect(converted.frameLength > 0)
    #expect(converted !== input)
    count += 1
  }
  #expect(count == 1)
  #expect(errors.withLock { $0.isEmpty })
}

@Test @available(macOS 26.0, *)
func slowConsumerFailsClosedWithBoundedQueue() async throws {
  let errors = Mutex<[AudioFailure]>([])
  let input = try silence()
  let ingress = AudioIngress(format: try analyzerFormat()) { error in
    errors.withLock { $0.append(error) }
  }
  for _ in 0..<100 { ingress.receive(input) }
  ingress.finish()
  var count = 0
  for await _ in ingress.inputs { count += 1 }
  #expect(count == 32)
  #expect(errors.withLock { $0 } == [.audioOverflow])
}

@Test @available(macOS 26.0, *)
func sourceClocksAreIndependentAndMonotonic() async throws {
  let input = try silence()
  let format = try analyzerFormat()
  let first = AudioIngress(format: format) { _ in Issue.record("Unexpected conversion error")
  }
  let second = AudioIngress(format: format) { _ in Issue.record("Unexpected conversion error")
  }
  first.receive(input)
  first.receive(input)
  second.receive(input)
  first.finish()
  second.finish()
  var firstTimes: [Double] = []
  for await item in first.inputs { firstTimes.append(try #require(item.bufferStartTime).seconds) }
  var secondTimes: [Double] = []
  for await item in second.inputs { secondTimes.append(try #require(item.bufferStartTime).seconds) }
  #expect(firstTimes.count == 2)
  #expect(firstTimes[0] == 0)
  #expect(firstTimes[1] > firstTimes[0])
  #expect(secondTimes == [0])
  #expect(first.statistics().buffers == 2)
  #expect(second.statistics().buffers == 1)
}

@Test @available(macOS 26.0, *)
func invalidBufferFailsOnceAndRejectsSubsequentInput() throws {
  let errors = Mutex<[AudioFailure]>([])
  let input = try silence()
  let ingress = AudioIngress(format: try analyzerFormat()) { error in
    errors.withLock { $0.append(error) }
  }
  input.frameLength = 0
  ingress.receive(input)
  input.frameLength = 1024
  ingress.receive(input)
  #expect(errors.withLock { $0 } == [.audioFormat])
  #expect(ingress.statistics().buffers == 0)
}

@Test @available(macOS 26.0, *)
func ingressTracksConvertedSignalWithoutChangingClockOrSource() async throws {
  let input = try silence(sampleRate: 16_000)
  let format = try analyzerFormat()
  let first = AudioIngress(format: format) { _ in Issue.record("Unexpected conversion error")
  }
  let second = AudioIngress(format: format) { _ in Issue.record("Unexpected conversion error")
  }
  first.receive(input)
  #expect(!first.initialSilenceGate.allows(end: 0.064))
  let samples = try #require(input.floatChannelData)
  samples[0][512] = 0.5
  first.receive(input)
  second.receive(try silence(sampleRate: 16_000))
  #expect(!first.initialSilenceGate.allows(end: 0.064))
  #expect(first.initialSilenceGate.allows(end: 0.128))
  #expect(!second.initialSilenceGate.allows(end: 0.128))
  first.finish()
  var times: [Double] = []
  for await item in first.inputs { times.append(try #require(item.bufferStartTime).seconds) }
  #expect(times == [0, 0.064])
  second.finish()
}
