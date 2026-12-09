import AppKit

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let window = NSWindow(
  contentRect: NSRect(x: 250, y: 250, width: 360, height: 220),
  styleMask: [.titled, .closable], backing: .buffered, defer: false)
window.title = "Meeting Copilot T028 synthetic window"
window.backgroundColor = NSColor(srgbRed: 0.05, green: 0.9, blue: 0.05, alpha: 1)
window.makeKeyAndOrderFront(nil)
app.activate(ignoringOtherApps: true)
print("ready")
fflush(stdout)
app.run()
