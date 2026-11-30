// Per-window editor state: selection, view mode, active tool, and undoable edits.

import GroundworkCore
import SwiftUI

enum ViewMode: String, CaseIterable, Identifiable {
    case plan = "2D", split = "2D | 3D", scene = "3D"
    var id: String { rawValue }
}

enum ShapeKind: String, CaseIterable, Identifiable {
    case house, patio, walkway, driveway, lawn, bed, deck, planter, custom, pergola
    var id: String { rawValue }
    var label: String {
        switch self {
        case .house: "House"
        case .patio: "Patio"
        case .walkway: "Walkway"
        case .driveway: "Driveway"
        case .lawn: "Lawn"
        case .bed: "Planting Bed"
        case .deck: "Wood Deck"
        case .planter: "Raised Planter"
        case .custom: "Custom Shape"
        case .pergola: "Pergola"
        }
    }
    var symbol: String {
        switch self {
        case .house: "house"
        case .patio: "square.grid.3x3"
        case .walkway: "figure.walk"
        case .driveway: "car"
        case .lawn: "leaf"
        case .bed: "camera.macro"
        case .deck: "rectangle.split.3x1"
        case .planter: "tray"
        case .custom: "cube"
        case .pergola: "square.split.diagonal"
        }
    }

    func make(_ pts: [PathPoint]) -> DesignObject {
        switch self {
        case .house: .house(Factory.house(pts))
        case .patio: .hardscape(Factory.hardscape(pts, kind: .patio))
        case .walkway: .hardscape(Factory.hardscape(pts, kind: .walkway))
        case .driveway: .hardscape(Factory.hardscape(pts, kind: .driveway))
        case .lawn: .hardscape(Factory.hardscape(pts, kind: .lawn))
        case .bed: .hardscape(Factory.hardscape(pts, kind: .bed))
        case .deck: .deck(Factory.deck(pts))
        case .planter: .planter(Factory.planter(pts))
        case .custom: .custom(Factory.custom(pts))
        case .pergola: .pergola(Factory.pergola(pts))
        }
    }
}

enum SculptMode: String, CaseIterable, Identifiable {
    case raise, lower, smooth, flatten
    var id: String { rawValue }
    var label: String { rawValue.capitalized }
    var symbol: String {
        switch self {
        case .raise: "arrow.up.circle"
        case .lower: "arrow.down.circle"
        case .smooth: "water.waves"
        case .flatten: "minus.circle"
        }
    }
}

enum Tool: Equatable {
    case select
    case rectangle(ShapeKind)
    case wall(WallKind)
    case plant(String)
    case item(String)
    case sculpt(SculptMode)
    case paint
    case terrainPoint
    case terrainLine
    case markup(MarkupKind)
    case section
    case calibrate

    /// Tools that collect clicked points until a double-click or Return.
    var isPolyline: Bool {
        switch self {
        case .wall, .terrainLine, .calibrate: true
        case .markup(let k): k.isPolyline
        default: false
        }
    }

    /// Tools that drag from one point to another.
    var isTwoPoint: Bool {
        switch self {
        case .section: true
        case .markup(let k): !k.isPolyline && k != .text && k != .symbol
        default: false
        }
    }

    var isBrush: Bool {
        switch self {
        case .sculpt, .paint: true
        default: false
        }
    }

    var hint: String {
        switch self {
        case .select: "Click to select, drag to move. On a selected shape: drag corners, drag edge middles to curve, double-click an edge to add a point, Option-click a corner to delete it."
        case .rectangle(let k): "Drag for a rectangular \(k.label.lowercased()), or click points for any shape; double-click, press Return or click the first point to finish."
        case .wall(let k): "Click to add points for the \(k.rawValue). Double-click or press Return to finish."
        case .plant: "Click to place the plant. Press Escape to stop."
        case .item: "Click to place the object. Press Escape to stop."
        case .sculpt(let m): "Drag over the ground to \(m.rawValue) it. Brush size and strength are in the sidebar."
        case .paint: "Drag to paint ground cover. Choose the material in the sidebar."
        case .terrainPoint: "Click to add an elevation point, then set its height in the inspector."
        case .terrainLine: "Click points for a terrain line; double-click or press Return to finish."
        case .markup(let k):
            switch k {
            case .line, .arrow: "Click points for the \(k.label.lowercased()); double-click or press Return to finish."
            case .text, .symbol: "Click to place \(k.label.lowercased()), then edit it in the inspector."
            case .callout: "Drag from the point you're calling out to where the note goes."
            case .cloud, .rect: "Drag a rectangle."
            case .circle: "Drag from the center outward."
            case .dimension: "Drag between the two points to dimension."
            }
        case .section: "Drag a cross-section line. The view looks to the left of the direction you drag."
        case .calibrate: "Click two points on the background whose real distance you know."
        }
    }
}

/// Box used as the undo manager's target (it needs a class instance).
final class UndoBox {}

@MainActor
@Observable
final class EditorModel {
    /// The 3D view's camera.
    let camera = OrbitCamera()
    var selection: String?
    var viewMode: ViewMode = .split
    var tool: Tool = .select
    /// Bumped to ask the plan to fit the site.
    var fitRequest = 0
    /// Terrain brush settings (meters, 0 to 1, material id).
    var brushRadius = 2.0
    var brushStrength = 0.6
    var paintMaterial = "mulch-brown"
    /// Layer for new utility lines.
    var markupLayer = "elec"
    let undoBox = UndoBox()
}
