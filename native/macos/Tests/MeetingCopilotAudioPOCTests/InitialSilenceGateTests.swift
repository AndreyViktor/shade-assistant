import AVFoundation
import Testing

@testable import MeetingCopilotAudio

@Test func initialSilenceIsSourceLocalAndUsesResultEnd() throws {
  let format = try #require(AVAudioFormat(standardFormatWithSampleRate: 16_000, channels: 2))
  let buffer = try #require(AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 160))
  buffer.frameLength = 160
  let channels = try #require(buffer.floatChannelData)
  channels[0].update(repeating: 0, count: 160)
  channels[1].update(repeating: 0, count: 160)
  let gate = InitialSilenceGate()
  let otherSource = InitialSilenceGate()
  gate.observe(buffer, start: 0)
  #expect(!gate.allows(end: 0.01))
  channels[1][80] = 0.001
  gate.observe(buffer, start: 0.01)
  #expect(!gate.allows(end: 0.015))
  #expect(gate.allows(end: 0.016))
  #expect(!otherSource.allows(end: 1))
  #expect(gate.allows(end: .nan))
}

@Test func unknownFormatFailsOpen() throws {
  let format = try #require(
    AVAudioFormat(
      commonFormat: .pcmFormatInt32, sampleRate: 16_000,
      channels: 1, interleaved: false))
  let buffer = try #require(AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 16))
  buffer.frameLength = 16
  let gate = InitialSilenceGate()
  gate.observe(buffer, start: 0)
  #expect(gate.allows(end: 0.01))
}
