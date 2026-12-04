import Foundation

public enum WaterKind: String, Codable, CaseIterable, Identifiable, Sendable {
    case pool, spa, pond, stream
    public var id: Self { self }
    public var label: String {
        switch self {
        case .pool: "Swimming Pool"
        case .spa: "Spa"
        case .pond: "Pond"
        case .stream: "Stream"
        }
    }
}

/// A water feature uses the same editable, arc-aware outline as other hardscape.
public struct WaterFeature: Codable, Equatable, Sendable {
    public var kind: WaterKind
    public var depth: Double
    public var color: String
    public var spilloverEdge: Int?
    public var entryEdge: Int?
    public var light: Bool
    public var fountain: Bool

    public init(_ kind: WaterKind) {
        self.kind = kind
        depth = switch kind { case .pool: 1.5; case .spa: 0.85; case .pond: 0.65; case .stream: 0.25 }
        color = switch kind { case .pool: "#318fae"; case .spa: "#458e9e"; case .pond: "#65826c"; case .stream: "#789394" }
        light = kind == .pool || kind == .spa
        fountain = false
    }
}

extension Factory {
    public static func water(_ points: [PathPoint], kind: WaterKind) -> HardscapeObj {
        var basin = hardscape(points, kind: .other)
        basin.height = kind == .spa ? 0.55 : 0.04
        basin.surface = MatRef(kind == .pool || kind == .spa ? "tile-glass-mosaic" : "river-rock")
        basin.coping.enabled = kind == .pool || kind == .spa
        basin.coping.width = kind == .spa ? 0.20 : 0.30
        basin.water = WaterFeature(kind)
        return basin
    }
}
