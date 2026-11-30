// Construction markup objects (stored as raw JSON, type "markup", same shape as the web app):
// utility lines on layers, dimensions, text, callouts, clouds, rectangles, circles and arrows.

import Foundation

public enum MarkupKind: String, CaseIterable, Sendable {
    case line, dimension, text, callout, cloud, rect, circle, arrow, symbol
    /// Kinds drawn by clicking several points (the rest use two points or one click).
    public var isPolyline: Bool { self == .line || self == .arrow }
    public var label: String {
        switch self {
        case .line: "Utility Line"
        case .dimension: "Dimension"
        case .text: "Text"
        case .callout: "Callout"
        case .cloud: "Revision Cloud"
        case .rect: "Rectangle"
        case .circle: "Circle"
        case .arrow: "Arrow"
        case .symbol: "Symbol"
        }
    }
}

public enum Markup {
    public static func make(_ kind: MarkupKind, layer: String, points: [Vec2], text: String? = nil, fontSize: Double? = nil) -> DesignObject {
        var o: [String: JSONValue] = [
            "id": .string(uid("mk")), "type": .string("markup"), "kind": .string(kind.rawValue), "layer": .string(layer),
            "points": .array(points.map { .object(["x": .number($0.x), "y": .number($0.y)]) }),
        ]
        if let text { o["text"] = .string(text) }
        if let fontSize { o["fontSize"] = .number(fontSize) }
        return .other(type: "markup", raw: .object(o))
    }

    /// The default markup layers (same as the web app's).
    public static let defaultLayers: JSONValue = .array([
        layer("dim", "Dimensions", "#1d3557"), layer("text", "Text & Callouts", "#222222"),
        layer("elec", "Electrical", "#d62828", dash: "dash", label: "E"), layer("water", "Plumbing", "#1971c2", dash: "dash", label: "W"),
        layer("gas", "Gas", "#e09f00", dash: "dashdot", label: "G"), layer("irr", "Irrigation", "#2b8a3e", dash: "dot", label: "IR"),
        layer("notes", "Notes", "#5f3dc4"),
    ])

    static func layer(_ id: String, _ name: String, _ color: String, dash: String = "solid", label: String? = nil) -> JSONValue {
        var o: [String: JSONValue] = ["id": .string(id), "name": .string(name), "color": .string(color), "visible": .bool(true), "locked": .bool(false), "dash": .string(dash)]
        if let label { o["lineLabel"] = .string(label) }
        return .object(o)
    }

    /// Plan points of a markup or section object.
    public static func points(_ raw: JSONValue) -> [Vec2] {
        if case .array(let a)? = raw["points"] {
            return a.compactMap { p in p["x"]?.doubleValue.flatMap { x in p["y"]?.doubleValue.map { Vec2(x, $0) } } }
        }
        return ["a", "b"].compactMap { k in raw[k].flatMap { p in p["x"]?.doubleValue.flatMap { x in p["y"]?.doubleValue.map { Vec2(x, $0) } } } }
    }
}

extension JSONValue {
    /// A copy with one key of an object set (or removed with nil).
    public func setting(_ key: String, _ value: JSONValue?) -> JSONValue {
        guard case .object(var o) = self else { return self }
        o[key] = value
        return .object(o)
    }

    /// Moves "points" and "a"/"b" plan coordinates in a raw object.
    func translatedPoints(dx: Double, dy: Double) -> JSONValue {
        guard case .object(var o) = self else { return self }
        func mv(_ p: JSONValue) -> JSONValue {
            guard let x = p["x"]?.doubleValue, let y = p["y"]?.doubleValue else { return p }
            return p.setting("x", .number(x + dx)).setting("y", .number(y + dy))
        }
        if case .array(let a)? = o["points"] { o["points"] = .array(a.map(mv)) }
        for k in ["a", "b"] { if let p = o[k] { o[k] = mv(p) } }
        return .object(o)
    }
}

extension Project {
    /// Markup layers, with the defaults when the project has none.
    public var markupLayerList: JSONValue {
        if case .array(let a) = layers, !a.isEmpty { return layers }
        return Markup.defaultLayers
    }
}
