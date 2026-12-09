@preconcurrency import AVFoundation
import CoreML
import Darwin
import FluidAudio
import Foundation
import Speech

@main struct Experiment {
 static func main() async throws {
  let args = CommandLine.arguments
  guard args.count == 4 else { fatalError("audio model-or-none output") }
  FileHandle.standardError.write(Data("start\n".utf8))
  let file = try AVAudioFile(forReading: URL(fileURLWithPath: args[1]))
  let format = file.processingFormat
  guard format.sampleRate == 16000, format.channelCount == 1,
        let data = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(file.length)) else { fatalError("format") }
  try file.read(into: data)
  guard let channel = data.floatChannelData?[0] else { fatalError("float") }
  let samples = Array(UnsafeBufferPointer(start: channel, count: Int(data.frameLength)))
  FileHandle.standardError.write(Data("read audio\n".utf8))
  let locale = Locale(identifier: "pt-BR")
  guard let supported = await SpeechTranscriber.supportedLocale(equivalentTo: locale) else { fatalError("locale") }
  _ = try await AssetInventory.reserve(locale: locale)
  let stt = SpeechTranscriber(locale: supported, preset: .timeIndexedProgressiveTranscription)
  guard await AssetInventory.status(forModules: [stt]) == .installed else { fatalError("asset") }
  FileHandle.standardError.write(Data("asset ok\n".utf8))
  let analyzer = SpeechAnalyzer(modules: [stt])
  guard let speechFormat = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: false) else { fatalError("speech format") }
  try await analyzer.prepareToAnalyze(in: speechFormat)
  let (inputs, continuation) = AsyncStream<AnalyzerInput>.makeStream()
  let resultsTask = Task { var count = 0; for try await _ in stt.results { count += 1 }; return count }
  FileHandle.standardError.write(Data("prepared\n".utf8))
  try await analyzer.start(inputSequence: inputs)
  FileHandle.standardError.write(Data("started\n".utf8))
  var diarizer: SortformerDiarizer?
  if args[2] != "none" {
   let d = SortformerDiarizer(config: .balancedV2_1)
   let mlConfig = MLModelConfiguration()
   mlConfig.computeUnits = .cpuAndGPU
   let ml = try MLModel(contentsOf: URL(fileURLWithPath: args[2]), configuration: mlConfig)
   d.initialize(models: try SortformerModels(config: .balancedV2_1, main: ml))
   _ = try d.process(samples: [Float](repeating: 0, count: 32000), sourceSampleRate: 16000)
   d.reset()
   diarizer = d
  }
  var pre = rusage(); getrusage(RUSAGE_SELF, &pre)
  let clock = ContinuousClock(); let started = clock.now
  var frames = [[String: Any]]()
  var offset = 0
  while offset < samples.count {
   let count = min(1600, samples.count - offset)
   try await clock.sleep(until: started.advanced(by: .nanoseconds(Int64(offset + count) * 1_000_000_000 / 16000)))
   guard let buffer = AVAudioPCMBuffer(pcmFormat: speechFormat, frameCapacity: AVAudioFrameCount(count)), let dst = buffer.int16ChannelData?[0] else { fatalError("buffer") }
   buffer.frameLength = AVAudioFrameCount(count)
   for i in 0..<count { dst[i] = Int16(max(-32768, min(32767, Int((samples[offset+i] * 32768).rounded())))) }
   if offset == 0 { FileHandle.standardError.write(Data("yield first\n".utf8)) }
   continuation.yield(AnalyzerInput(buffer: buffer))
   if let update = try diarizer?.process(samples: samples[offset ..< offset+count], sourceSampleRate: 16000) {
    let current = started.duration(to: clock.now).components
    let received = Double(current.seconds) + Double(current.attoseconds) / 1e18
    let c = update.chunkResult
    for i in 0..<c.finalizedFrameCount {
     frames.append(["frame": c.startFrame+i, "received": received,
                    "probabilities": (0..<4).map { Double(c.probability(speaker: $0, frame: i, numSpeakers: 4)) }])
    }
   }
   offset += count
  }
  if let d=diarizer, let update=try d.finalizeSession() {
   let current=started.duration(to: clock.now).components
   let received=Double(current.seconds)+Double(current.attoseconds)/1e18
   let c=update.chunkResult
   for i in 0..<c.finalizedFrameCount { frames.append(["frame":c.startFrame+i,"received":received,"probabilities":(0..<4).map { Double(c.probability(speaker:$0,frame:i,numSpeakers:4)) }]) }
  }
  continuation.finish(); try await analyzer.finalizeAndFinishThroughEndOfInput()
  let resultCount = try await resultsTask.value
  let duration = started.duration(to: clock.now).components
  var post = rusage(); getrusage(RUSAGE_SELF, &post)
  func cpu(_ r:rusage)->Double { Double(r.ru_utime.tv_sec+r.ru_stime.tv_sec)+Double(r.ru_utime.tv_usec+r.ru_stime.tv_usec)/1e6 }
  let result:[String:Any] = ["frames":frames,"resultCount":resultCount,"cpuSeconds":cpu(post)-cpu(pre),"peakRssBytes":post.ru_maxrss,"wallSeconds":Double(duration.seconds)+Double(duration.attoseconds)/1e18]
  let json = try JSONSerialization.data(withJSONObject:result, options:[.sortedKeys,.prettyPrinted])
  try json.write(to:URL(fileURLWithPath:args[3]))
 }
}
