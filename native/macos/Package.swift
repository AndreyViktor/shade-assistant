// swift-tools-version: 6.2
import PackageDescription

let package = Package(
  name: "MeetingCopilotNative",
  platforms: [.macOS(.v14)],
  products: [
    .library(name: "MeetingCopilotProtocol", targets: ["MeetingCopilotProtocol"]),
    .library(name: "MeetingCopilotWindowCapture", targets: ["MeetingCopilotWindowCapture"]),
    .executable(name: "MeetingCopilotCapabilities", targets: ["MeetingCopilotCapabilities"]),
    .executable(name: "MeetingCopilotAudioPOC", targets: ["MeetingCopilotAudioPOC"]),
    .executable(name: "MeetingCopilotSTTEvaluator", targets: ["MeetingCopilotSTTEvaluator"]),
    .executable(name: "MeetingCopilotTranscriber", targets: ["MeetingCopilotTranscriber"]),
  ],
  targets: [
    .target(name: "MeetingCopilotProtocol"),
    .target(
      name: "MeetingCopilotHotkey",
      linkerSettings: [.linkedFramework("Carbon"), .linkedFramework("CoreGraphics")]),
    .target(name: "MeetingCopilotWindowCapture"),
    .testTarget(
      name: "MeetingCopilotWindowCaptureTests", dependencies: ["MeetingCopilotWindowCapture"]),
    .testTarget(
      name: "MeetingCopilotProtocolTests", dependencies: ["MeetingCopilotProtocol"],
      resources: [.copy("Fixtures")]
    ),
    .executableTarget(name: "MeetingCopilotCapabilities"),
    .target(name: "MeetingCopilotAudio"),
    .executableTarget(name: "MeetingCopilotAudioPOC", dependencies: ["MeetingCopilotAudio"]),
    .executableTarget(name: "MeetingCopilotSTTEvaluator", dependencies: ["MeetingCopilotAudio"]),
    .executableTarget(
      name: "MeetingCopilotTranscriber",
      dependencies: [
        "MeetingCopilotAudio", "MeetingCopilotProtocol", "MeetingCopilotWindowCapture",
        "MeetingCopilotHotkey",
      ]),
    .testTarget(
      name: "MeetingCopilotTranscriberTests", dependencies: ["MeetingCopilotTranscriber"]),
    .testTarget(
      name: "MeetingCopilotAudioPOCTests",
      dependencies: ["MeetingCopilotAudioPOC", "MeetingCopilotAudio"]),
    .testTarget(
      name: "MeetingCopilotCapabilitiesTests",
      dependencies: ["MeetingCopilotCapabilities"]
    ),
    .testTarget(
      name: "MeetingCopilotSTTEvaluatorTests",
      dependencies: ["MeetingCopilotSTTEvaluator"]
    ),
  ]
)
