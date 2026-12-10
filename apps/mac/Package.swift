// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "GroundworkNative",
    platforms: [.macOS(.v15)],
    products: [
        .executable(name: "Groundwork", targets: ["GroundworkApp"]),
        .executable(name: "groundwork-mcp", targets: ["GroundworkConnector"]),
        .executable(name: "groundwork-snapshot", targets: ["GroundworkSnapshot"]),
        .library(name: "GroundworkCore", targets: ["GroundworkCore"]),
    ],
    targets: [
        .target(name: "GroundworkCore", resources: [.copy("Resources")]),
        .executableTarget(name: "GroundworkApp", dependencies: ["GroundworkCore"]),
        .executableTarget(name: "GroundworkConnector"),
        .executableTarget(name: "GroundworkSnapshot", dependencies: ["GroundworkCore"]),
        .testTarget(name: "GroundworkCoreTests", dependencies: ["GroundworkCore"], resources: [.copy("Fixtures")]),
    ],
    swiftLanguageModes: [.v5]
)
