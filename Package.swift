// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "GroundworkNative",
    platforms: [.macOS(.v15)],
    products: [
        .executable(name: "Groundwork", targets: ["GroundworkApp"]),
        .library(name: "GroundworkCore", targets: ["GroundworkCore"]),
    ],
    targets: [
        .target(name: "GroundworkCore", resources: [.copy("Resources")]),
        .executableTarget(name: "GroundworkApp", dependencies: ["GroundworkCore"]),
        .testTarget(name: "GroundworkCoreTests", dependencies: ["GroundworkCore"], resources: [.copy("Fixtures")]),
    ],
    swiftLanguageModes: [.v5]
)
