import Darwin
import Foundation
import MeetingCopilotHotkey
import MeetingCopilotProtocol
import MeetingCopilotWindowCapture

@main
struct TranscriberCLI {
  @MainActor
  static func main() async {
    if CommandLine.arguments.count == 4 && CommandLine.arguments[1] == "--capture-hotkey" {
      guard let parent = Int32(CommandLine.arguments[2]), parent > 0, parent == getppid(),
        let key = Int32(CommandLine.arguments[3]), (1...12).contains(key)
      else { exit(64) }
      exit(run_capture_hotkey(key))
    }
    if CommandLine.arguments == [CommandLine.arguments[0], "--readiness"] {
      writeReadinessAndExit()
    }
    if CommandLine.arguments.count == 3 && CommandLine.arguments[1] == "--capture-active-window" {
      guard let parent = Int32(CommandLine.arguments[2]), parent > 0, parent == getppid() else {
        exit(64)
      }
      await captureActiveWindow(excluding: parent)
    }
    if CommandLine.arguments.count == 3 && CommandLine.arguments[1] == "--list-windows" {
      guard let parent = Int32(CommandLine.arguments[2]), parent > 0, parent == getppid() else {
        exit(64)
      }
      do {
        let windows = try WindowCapture.selectableWindows(excludingProcessIDs: [parent])
        try FileHandle.standardOutput.write(contentsOf: JSONEncoder().encode(windows))
        exit(0)
      } catch WindowCaptureError.permissionRequired { exit(77) } catch { exit(70) }
    }
    if CommandLine.arguments.count == 5 && CommandLine.arguments[1] == "--capture-window" {
      guard let parent = Int32(CommandLine.arguments[2]), parent > 0, parent == getppid(),
        let owner = Int32(CommandLine.arguments[3]), owner > 0,
        let id = UInt32(CommandLine.arguments[4]), id > 0
      else { exit(64) }
      await captureSelectedWindow(excluding: parent, owner: owner, id: id)
    }
    // Unknown arguments never start a transcription session.
    guard CommandLine.arguments.count == 1 else { exit(64) }
    signal(SIGPIPE, SIG_IGN)
    let output: ProcessOutput
    do { output = try ProcessOutput() } catch { exit(2) }
    let input = ProcessInput()
    let session = TranscriberSession(
      factory: { source, locale, result in
        guard #available(macOS 26.0, *) else { throw HelperFailure(.unavailable) }
        return AppleTranscriptionChannel(source: source, locale: locale, result: result) {
          input.fail($0)
        }
      },
      preflight: { sources in
        guard #available(macOS 26.0, *) else { throw HelperFailure(.unavailable) }
        try await CapturePermissions.request(sources)
      },
      cancelled: { input.cancelled }, write: { try output.write($0) },
      reportFailure: { input.fail($0) })
    signal(SIGINT, SIG_IGN)
    signal(SIGTERM, SIG_IGN)
    let signals = [SIGINT, SIGTERM].map { number in
      let source = DispatchSource.makeSignalSource(signal: number, queue: .global())
      // Explicitly non-actor: Dispatch invokes this on its global queue.
      source.setEventHandler { @Sendable in input.end() }
      source.resume()
      return source
    }
    let deadline = OperationDeadline()
    // A host must send start within 30s; thereafter only active operations are timed.
    deadline.arm(seconds: 30)
    input.readStdin()
    var failed = false
    for await event in input.events {
      deadline.arm(seconds: 30)
      if input.overflowed {
        await session.finish(reason: .error, error: .invalidCommand)
        failed = true
        break
      }
      do {
        switch event {
        case .command(let command): try await session.handle(command)
        case .failure(let code):
          await session.finish(reason: .error, error: code)
          failed = true
        case .end: await session.finish(reason: .cancelled)
        }
      } catch {
        input.requestStop()
        await session.finish(reason: .error, error: HelperFailure.code(for: error))
        failed = true
      }
      deadline.cancel()
      if session.state == .stopped { break }
    }
    // Includes queue overflow and input failure before a session was established.
    await session.finish(reason: .cancelled)
    for source in signals { source.cancel() }
    exit(failed || session.failed || input.overflowed ? 2 : 0)
  }

  @MainActor
  private static func captureActiveWindow(excluding parent: pid_t) async -> Never {
    signal(SIGPIPE, SIG_IGN)
    do {
      let data = try await WindowCapture.capture(excludingProcessIDs: [parent])
      guard data.count <= 64_000_000 else { exit(75) }
      try FileHandle.standardOutput.write(contentsOf: data)
      exit(0)
    } catch let error as WindowCaptureError {
      switch error {
      case .permissionRequired: exit(77)
      case .windowUnavailable, .windowChanged: exit(69)
      case .imageTooLarge: exit(75)
      case .captureFailed: exit(70)
      }
    } catch {
      exit(70)
    }
  }

  @MainActor
  private static func captureSelectedWindow(excluding parent: pid_t, owner: pid_t, id: UInt32)
    async -> Never
  {
    signal(SIGPIPE, SIG_IGN)
    do {
      let data = try await WindowCapture.captureSelected(
        owner: owner, id: id, excludingProcessIDs: [parent])
      guard data.count <= 64_000_000 else { exit(75) }
      try FileHandle.standardOutput.write(contentsOf: data)
      exit(0)
    } catch let error as WindowCaptureError {
      switch error {
      case .permissionRequired: exit(77)
      case .windowUnavailable, .windowChanged: exit(69)
      case .imageTooLarge: exit(75)
      case .captureFailed: exit(70)
      }
    } catch { exit(70) }
  }

  private static func writeReadinessAndExit() -> Never {
    do {
      let encoder = JSONEncoder()
      encoder.outputFormatting = [.sortedKeys]
      let data = try encoder.encode(probeReadiness())
      FileHandle.standardOutput.write(data)
      FileHandle.standardOutput.write(Data([0x0A]))
      exit(0)
    } catch {
      // Never expose framework, filesystem or signing details through stderr.
      FileHandle.standardError.write(Data("READINESS_ENCODING_FAILED\n".utf8))
      exit(2)
    }
  }
}
