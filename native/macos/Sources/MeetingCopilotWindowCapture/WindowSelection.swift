import CoreGraphics
import Foundation

/// Metadata only. The ordered list must be front-to-back and limited to on-screen windows.
struct WindowCandidate: Equatable {
  let id: CGWindowID
  let owner: pid_t
  let layer: Int
  let alpha: Double
  let width: Double
  let height: Double
}

func activeWindowID(
  candidates: [WindowCandidate], frontmostOwner: pid_t?, excludedOwners: Set<pid_t>
) -> CGWindowID? {
  guard let owner = frontmostOwner, owner > 0, !excludedOwners.contains(owner) else { return nil }
  return candidates.first {
    $0.owner == owner && $0.layer == 0 && $0.alpha > 0 && $0.width > 0 && $0.height > 0
  }?.id
}

func eligibleForSelection(_ candidate: WindowCandidate, excludedOwners: Set<pid_t>) -> Bool {
  candidate.id > 0 && candidate.owner > 0 && !excludedOwners.contains(candidate.owner)
    && candidate.layer == 0 && candidate.alpha > 0 && candidate.width > 0 && candidate.height > 0
    && candidate.width <= 8192 && candidate.height <= 8192
    && candidate.width * candidate.height <= 32_000_000
}
