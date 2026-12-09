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

public struct SelectableWindow: Codable {
  public let id: UInt32
  public let owner: Int32
  public let label: String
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
    return try await captureWindow(owner: owner, id: id, excluded: excluded, requireFrontmost: true)
  }

  /// Lists only visible, ordinary external windows; metadata never includes pixels.
  public static func selectableWindows(excludingProcessIDs: Set<pid_t>) throws -> [SelectableWindow]
  {
    guard permissionGranted() else { throw WindowCaptureError.permissionRequired }
    let excluded = excludingProcessIDs.union([ProcessInfo.processInfo.processIdentifier])
    return Array(
      windowEntries(excluded: excluded).prefix(100).map { candidate, label in
        SelectableWindow(id: candidate.id, owner: candidate.owner, label: label)
      })
  }

  public static func captureSelected(
    owner: pid_t, id: CGWindowID, excludingProcessIDs: Set<pid_t>
  ) async throws -> Data {
    try Task.checkCancellation()
    guard permissionGranted() else { throw WindowCaptureError.permissionRequired }
    let excluded = excludingProcessIDs.union([ProcessInfo.processInfo.processIdentifier])
    guard
      windowEntries(excluded: excluded).contains(where: { $0.0.owner == owner && $0.0.id == id })
    else { throw WindowCaptureError.windowUnavailable }
    return try await captureWindow(
      owner: owner, id: id, excluded: excluded, requireFrontmost: false)
  }

  private static func captureWindow(
    owner: pid_t, id: CGWindowID, excluded: Set<pid_t>, requireFrontmost: Bool
  ) async throws -> Data {
    func stillEligible() -> Bool {
      if requireFrontmost {
        return currentWindow(excluded: excluded).map { $0.0 == owner && $0.1 == id } == true
      }
      return windowEntries(excluded: excluded).contains { $0.0.owner == owner && $0.0.id == id }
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
      guard stillEligible() else {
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
      guard stillEligible() else {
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
    let candidates = candidates(from: list, excluded: excluded, limitSize: false).map(\.0)
    guard
      let id = activeWindowID(
        candidates: candidates, frontmostOwner: owner, excludedOwners: excluded)
    else { return nil }
    return (owner, id)
  }

  private static func windowEntries(excluded: Set<pid_t>) -> [(WindowCandidate, String)] {
    guard
      let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], 0)
        as? [[String: Any]]
    else { return [] }
    return candidates(from: list, excluded: excluded, limitSize: true)
  }

  private static func candidates(
    from list: [[String: Any]], excluded: Set<pid_t>, limitSize: Bool
  ) -> [(WindowCandidate, String)] {
    list.compactMap { entry in
      guard let id = entry[kCGWindowNumber as String] as? NSNumber,
        let pid = entry[kCGWindowOwnerPID as String] as? NSNumber,
        let layer = entry[kCGWindowLayer as String] as? NSNumber,
        let alpha = entry[kCGWindowAlpha as String] as? NSNumber,
        let bounds = entry[kCGWindowBounds as String] as? [String: Any],
        let rect = CGRect(dictionaryRepresentation: bounds as CFDictionary),
        pid.int32Value > 0, !excluded.contains(pid.int32Value), layer.intValue == 0,
        alpha.doubleValue > 0, rect.width > 0, rect.height > 0
      else { return nil }
      let candidate = WindowCandidate(
        id: id.uint32Value, owner: pid.int32Value, layer: layer.intValue,
        alpha: alpha.doubleValue, width: rect.width, height: rect.height)
      guard !limitSize || eligibleForSelection(candidate, excludedOwners: excluded) else {
        return nil
      }
      let app = (entry[kCGWindowOwnerName as String] as? String) ?? "Aplicativo"
      let title = (entry[kCGWindowName as String] as? String) ?? "Janela"
      let label = String("\(app) — \(title)".prefix(200))
      return (candidate, label)
    }
  }

}
