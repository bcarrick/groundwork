// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "GroundworkNative",
    platforms: [.macOS(.v15)],
    products: [
        .executable(name: "LandscapeLogics", targets: ["GroundworkApp"]),
        .executable(name: "landscapelogics-mcp", targets: ["GroundworkConnector"]),
        .executable(name: "landscapelogics-snapshot", targets: ["GroundworkSnapshot"]),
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
