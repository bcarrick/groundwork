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

enum Tool: Equatable {
    case select
    case rectangle(ShapeKind)
    case wall(WallKind)
    case plant(String)
    case item(String)

    var hint: String {
        switch self {
        case .select: "Click to select. Drag to move. Scroll to pan, pinch or Command-scroll to zoom."
        case .rectangle(let k): "Drag to draw a \(k.label.lowercased()). Press Escape to stop."
        case .wall(let k): "Click to add points for the \(k.rawValue). Double-click or press Return to finish."
        case .plant: "Click to place the plant. Press Escape to stop."
        case .item: "Click to place the object. Press Escape to stop."
        }
    }
}

/// Box used as the undo manager's target (it needs a class instance).
final class UndoBox {}

@Observable
final class EditorModel {
    var selection: String?
    var viewMode: ViewMode = .split
    var tool: Tool = .select
    /// Bumped to ask the plan to fit the site.
    var fitRequest = 0
    let undoBox = UndoBox()
}
