// swift-tools-version: 6.2
import PackageDescription

// Local checkout, pinned and prepared as documented in T086.md.
let package = Package(
  name: "T086",
  platforms: [.macOS(.v26)],
  dependencies: [.package(path: "/private/tmp/t086-fluidaudio", traits: ["Diarizer"])],
  targets: [
    .executableTarget(
      name: "Experiment", dependencies: [.product(name: "FluidAudio", package: "t086-fluidaudio")])
  ])
