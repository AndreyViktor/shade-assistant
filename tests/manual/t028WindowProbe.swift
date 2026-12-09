import AppKit
import CoreGraphics
import Foundation
import ImageIO

@main
struct Probe {
  @MainActor
  static func main() async {
    if CommandLine.arguments.count == 3, CommandLine.arguments[1] == "capture",
      let expected = Int32(CommandLine.arguments[2])
    {
      do {
        let windows = try WindowCapture.selectableWindows(excludingProcessIDs: [])
        guard let selected = windows.first(where: { $0.owner == expected }) else {
          print("selection=failed")
          exit(1)
        }
        let data = try await WindowCapture.captureSelected(
          owner: selected.owner, id: selected.id, excludingProcessIDs: [])
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
          let image = CGImageSourceCreateImageAtIndex(source, 0, nil),
          let colorSpace = CGColorSpace(name: CGColorSpace.sRGB)
        else {
          print("decode-failed")
          exit(1)
        }
        var pixel = [UInt8](repeating: 0, count: 4)
        guard
          let context = CGContext(
            data: &pixel, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4,
            space: colorSpace, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
        else {
          print("decode-failed")
          exit(1)
        }
        context.interpolationQuality = .none
        context.draw(
          image,
          in: CGRect(
            x: -image.width / 2, y: -image.height / 2, width: image.width, height: image.height))
        let syntheticColor = pixel[1] > 180 && pixel[0] < 80 && pixel[2] < 80
        print(
          "capture=success width=\(image.width) height=\(image.height) synthetic-color=\(syntheticColor)"
        )
        if !syntheticColor { exit(1) }
      } catch let error as WindowCaptureError {
        print("capture=failed code=\(error)")
        exit(1)
      } catch {
        print("capture=failed code=other")
        exit(1)
      }
      return
    }
    let app = NSApplication.shared
    app.setActivationPolicy(.regular)
    let window = NSWindow(
      contentRect: NSRect(x: 250, y: 250, width: 360, height: 220),
      styleMask: [.titled, .closable], backing: .buffered, defer: false)
    window.title = "Meeting Copilot T028 synthetic window"
    window.backgroundColor = NSColor(srgbRed: 0.05, green: 0.9, blue: 0.05, alpha: 1)
    window.makeKeyAndOrderFront(nil)
    app.activate(ignoringOtherApps: true)
    DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
      let pid = ProcessInfo.processInfo.processIdentifier
      let focused = NSWorkspace.shared.frontmostApplication?.processIdentifier
      let child = Process()
      child.executableURL = URL(fileURLWithPath: CommandLine.arguments[0])
      child.arguments = ["capture", String(pid)]
      let output = Pipe()
      child.standardOutput = output
      child.standardError = Pipe()
      child.terminationHandler = { process in
        let result = String(
          decoding: output.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
        DispatchQueue.main.async {
          print(result.trimmingCharacters(in: .whitespacesAndNewlines))
          let preserved = NSWorkspace.shared.frontmostApplication?.processIdentifier == focused
          print("focus-preserved=\(preserved)")
          exit(process.terminationStatus == 0 && preserved ? 0 : 1)
        }
      }
      do { try child.run() } catch {
        print("probe=failed reason=child-unavailable")
        exit(1)
      }
    }
    app.run()
  }
}
