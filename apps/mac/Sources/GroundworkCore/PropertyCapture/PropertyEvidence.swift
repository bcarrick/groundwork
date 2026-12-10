import Foundation

/// Surveyed geometry and identified plants expressed in the design’s local meter coordinates.
public struct PropertyEvidence: Codable, Equatable, Sendable {
    public struct Facade: Codable, Equatable, Sendable {
        public var houseID: String?
        public var outline: [PathPoint]?
        public var wallHeight: Double?
        public var openings: [Opening]?
    }

    public struct Plant: Codable, Equatable, Sendable {
        public var species: String
        public var location: Vec2
        public var height: Double?
        public var spread: Double?
    }

    public var source: String
    public var facade: Facade?
    public var plants: [Plant]?
    public var replaceEstimatedPlants: Bool?

    public func apply(to project: inout Project) throws {
        var result = project
        guard !source.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { throw ToolError("Include the source of the field measurements.") }
        if let facade {
            let index = facade.houseID.flatMap(result.index(of:)) ?? (facade.houseID == nil ? result.objects.firstIndex {
                if case .house = $0 { return true }
                return false
            } : nil)
            guard let index, case .house(var house) = result.objects[index], !result.isLocked(result.objects[index]) else {
                throw ToolError("Select an editable house that matches the supplied façade survey.")
            }
            if let outline = facade.outline {
                guard outline.count >= 3, PathOps.area(outline) >= 0.01, facade.openings != nil else {
                    throw ToolError("Supply a valid footprint and its openings together so the edge numbers stay aligned.")
                }
                house.points = outline
                house.roof.gableEdges = []
                house.roof.hipEdges = []
                house.roof.shedEdge = 0
            }
            if let wallHeight = facade.wallHeight {
                guard wallHeight.isFinite, wallHeight > 0.2 else { throw ToolError("Wall height must be positive.") }
                house.wallHeight = wallHeight
            }
            if let openings = facade.openings {
                guard Set(openings.map(\.id)).count == openings.count, openings.allSatisfy({ opening in
                    guard house.points.indices.contains(opening.edge), opening.width > 0.14, opening.height > 0.14,
                          opening.sill >= 0, opening.sill + opening.height <= house.wallHeight + 0.001 else { return false }
                    let a = house.points[opening.edge], b = house.points[(opening.edge + 1) % house.points.count]
                    let length = hypot(b.x-a.x, b.y-a.y)
                    return opening.offset >= opening.width/2 && opening.offset <= length-opening.width/2
                }) else { throw ToolError("A surveyed opening doesn’t fit its wall or repeats an opening ID.") }
                house.openings = openings
            }
            result.objects[index] = .house(house)
        }
        if let plants {
            let mapped = try plants.map { record -> DesignObject in
                guard let species = Catalog.shared.plant(record.species), record.location.x.isFinite, record.location.y.isFinite,
                      (record.height ?? 1) > 0, (record.spread ?? 1) > 0 else {
                    throw ToolError("A field plant has an unknown species ID or invalid dimensions.")
                }
                var plant = Factory.plant(record.species, x: record.location.x, y: record.location.y)
                plant.estimatedExisting = true
                plant.identifiedBy = source
                if let height = record.height, species.height > 0 { plant.scale = height / species.height }
                if let spread = record.spread, species.spread > 0, plant.scale > 0 { plant.crownScale = spread / (species.spread * plant.scale) }
                return .plant(plant)
            }
            if replaceEstimatedPlants == true {
                let unlockedEstimates = Set(result.objects.compactMap { object -> String? in
                    guard case .plant(let plant) = object, plant.estimatedExisting == true, plant.identifiedBy == nil, !result.isLocked(object) else { return nil }
                    return object.id
                })
                result.objects.removeAll { unlockedEstimates.contains($0.id) }
            }
            result.objects += mapped
        }
        var sources = result.propertyEvidenceSources ?? []
        if !sources.contains(source) { sources.append(source) }
        result.propertyEvidenceSources = sources
        project = result
    }
}
