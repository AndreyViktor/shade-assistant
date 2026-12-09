import CoreGraphics
import XCTest

@testable import MeetingCopilotWindowCapture

final class WindowSelectionTests: XCTestCase {
  private func window(
    _ id: CGWindowID, _ owner: pid_t, layer: Int = 0, alpha: Double = 1,
    width: Double = 400, height: Double = 300
  ) -> WindowCandidate {
    WindowCandidate(id: id, owner: owner, layer: layer, alpha: alpha, width: width, height: height)
  }

  func testSelectsOnlyFrontmostOwnersFirstEligibleWindow() {
    let windows = [
      window(1, 22), window(2, 42, layer: 1), window(3, 42, alpha: 0),
      window(4, 42, width: 0), window(5, 42), window(6, 42),
    ]
    XCTAssertEqual(activeWindowID(candidates: windows, frontmostOwner: 42, excludedOwners: []), 5)
  }

  func testNeverFallsBackToAnotherApplicationOrExcludedOwner() {
    let windows = [window(1, 22), window(2, 42, layer: 1)]
    XCTAssertNil(activeWindowID(candidates: windows, frontmostOwner: 42, excludedOwners: []))
    XCTAssertNil(activeWindowID(candidates: windows, frontmostOwner: 22, excludedOwners: [22]))
    XCTAssertNil(activeWindowID(candidates: windows, frontmostOwner: nil, excludedOwners: []))
    XCTAssertNil(activeWindowID(candidates: windows, frontmostOwner: 0, excludedOwners: []))
  }

  func testSelectableWindowsExcludeOwnHiddenAndOversizedWindows() {
    XCTAssertTrue(eligibleForSelection(window(1, 42), excludedOwners: [7]))
    XCTAssertFalse(eligibleForSelection(window(1, 42), excludedOwners: [42]))
    XCTAssertFalse(eligibleForSelection(window(0, 42), excludedOwners: []))
    XCTAssertFalse(eligibleForSelection(window(1, 0), excludedOwners: []))
    XCTAssertFalse(eligibleForSelection(window(1, 42, layer: 1), excludedOwners: []))
    XCTAssertFalse(eligibleForSelection(window(1, 42, alpha: 0), excludedOwners: []))
    XCTAssertFalse(eligibleForSelection(window(1, 42, width: 0), excludedOwners: []))
    XCTAssertFalse(eligibleForSelection(window(1, 42, width: 8193), excludedOwners: []))
    XCTAssertFalse(
      eligibleForSelection(window(1, 42, width: 8000, height: 8000), excludedOwners: []))
  }

  @MainActor
  func testCaptureFailsWithoutRequestingMissingPermission() async throws {
    guard !WindowCapture.permissionGranted() else {
      throw XCTSkip("This check requires a process without screen capture permission")
    }
    do {
      _ = try await WindowCapture.capture(excludingProcessIDs: [])
      XCTFail("Capture must fail without screen permission")
    } catch let error as WindowCaptureError {
      XCTAssertEqual(error, .permissionRequired)
    }
  }
}
