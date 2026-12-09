import AppKit
import CoreGraphics
import Foundation
import ImageIO
import ScreenCaptureKit
import UniformTypeIdentifiers

public enum WindowCaptureError: Error, Equatable {
  case permissionRequired
  case windowUnavailable
  case windowChanged
  case imageTooLarge
  case captureFailed
}

/// A local primitive, not an authorization to capture or transmit. The caller must
/// enforce the session and gesture immediately before calling and discard on cancellation.
@MainActor
public enum WindowCapture {
  public static func permissionGranted() -> Bool {
    CGPreflightScreenCaptureAccess()
  }

  public static func capture(
    excludingProcessIDs: Set<pid_t>, requiringProcessID: pid_t? = nil
  ) async throws -> Data {
    try Task.checkCancellation()
    guard permissionGranted() else { throw WindowCaptureError.permissionRequired }
    let excluded = excludingProcessIDs.union([ProcessInfo.processInfo.processIdentifier])
    guard let (owner, id) = currentWindow(excluded: excluded) else {
      throw WindowCaptureError.windowUnavailable
    }
    guard requiringProcessID == nil || requiringProcessID == owner else {
      throw WindowCaptureError.windowUnavailable
    }
    do {
      let content = try await SCShareableContent.excludingDesktopWindows(
        true, onScreenWindowsOnly: true)
      try Task.checkCancellation()
      guard
        let window = content.windows.first(where: {
          $0.windowID == id && $0.owningApplication?.processID == owner
        })
      else { throw WindowCaptureError.windowUnavailable }
      let width = Int(ceil(window.frame.width))
      let height = Int(ceil(window.frame.height))
      guard width > 0, height > 0, width <= 8192, height <= 8192,
        width * height <= 32_000_000
      else { throw WindowCaptureError.imageTooLarge }
      guard permissionGranted() else { throw WindowCaptureError.permissionRequired }
      guard currentWindow(excluded: excluded).map({ $0.0 == owner && $0.1 == id }) == true else {
        throw WindowCaptureError.windowChanged
      }
      let configuration = SCStreamConfiguration()
      configuration.width = width
      configuration.height = height
      configuration.showsCursor = false
      let filter = SCContentFilter(desktopIndependentWindow: window)
      let image = try await SCScreenshotManager.captureImage(
        contentFilter: filter, configuration: configuration)
      try Task.checkCancellation()
      guard permissionGranted() else { throw WindowCaptureError.permissionRequired }
      guard currentWindow(excluded: excluded).map({ $0.0 == owner && $0.1 == id }) == true else {
        throw WindowCaptureError.windowChanged
      }
      let data = NSMutableData()
      guard
        let destination = CGImageDestinationCreateWithData(
          data, UTType.png.identifier as CFString, 1, nil)
      else { throw WindowCaptureError.captureFailed }
      CGImageDestinationAddImage(destination, image, nil)
      guard CGImageDestinationFinalize(destination) else { throw WindowCaptureError.captureFailed }
      try Task.checkCancellation()
      return data as Data
    } catch is CancellationError {
      throw CancellationError()
    } catch let error as WindowCaptureError {
      throw error
    } catch {
      // Framework errors may contain private window metadata.
      throw WindowCaptureError.captureFailed
    }
  }

  private static func currentWindow(excluded: Set<pid_t>) -> (pid_t, CGWindowID)? {
    guard let owner = NSWorkspace.shared.frontmostApplication?.processIdentifier,
      let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], 0)
        as? [[String: Any]]
    else { return nil }
    let candidates = list.compactMap { entry -> WindowCandidate? in
      guard let id = entry[kCGWindowNumber as String] as? NSNumber,
        let pid = entry[kCGWindowOwnerPID as String] as? NSNumber,
        let layer = entry[kCGWindowLayer as String] as? NSNumber,
        let alpha = entry[kCGWindowAlpha as String] as? NSNumber,
        let bounds = entry[kCGWindowBounds as String] as? [String: Any],
        let rect = CGRect(dictionaryRepresentation: bounds as CFDictionary)
      else { return nil }
      return WindowCandidate(
        id: id.uint32Value, owner: pid.int32Value, layer: layer.intValue,
        alpha: alpha.doubleValue, width: rect.width, height: rect.height)
    }
    guard
      let id = activeWindowID(
        candidates: candidates, frontmostOwner: owner, excludedOwners: excluded)
    else { return nil }
    return (owner, id)
  }
}
