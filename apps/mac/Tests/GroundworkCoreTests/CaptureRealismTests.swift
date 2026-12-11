import Foundation
import Testing
@testable import GroundworkCore

/// The landscape-first capture: plant IDs, walls as numbered edges, the Street View camera model,
/// the context.md order and prompt, and importing the survey Claude returns.
@Suite struct CaptureRealismTests {
    func report() -> PropertyReport {
        var r = PropertyReport(address: "1 Test Lane", resolvedAddress: "1 Test Lane", lat: 43.2, lon: -77.5, createdAt: Date(timeIntervalSince1970: 1_800_000_000))
        r.footprint = [[-10, -6], [10, -6], [10, 6], [-10, 6]]
        r.stats = FootprintStats.compute([Vec2(-10, -6), Vec2(10, -6), Vec2(10, 6), Vec2(-10, 6)])
        r.street = SiteFeature(kind: "street", name: "Test Lane", distanceM: 20, bearingDeg: 180)
        var l = LidarSummary(survey: "T", tiles: [], radiusM: 60, pointCount: 1, classes: [:], groundZ: 100, terrainRangeM: 2, building: nil,
                             trees: [LidarTree(x: 0, y: 25, heightM: 20, crownRadiusM: 6, onLot: false),
                                     LidarTree(x: 8, y: -14, heightM: 12, crownRadiusM: 4, onLot: true),
                                     LidarTree(x: -3, y: -12, heightM: 5, crownRadiusM: 2, onLot: true)],
                             shrubs: [LidarShrub(x: 0, y: 9, areaM2: 4, heightM: 1.5, lengthM: 2), LidarShrub(x: 4, y: -7, areaM2: 3, heightM: 1, lengthM: 2)],
                             files: [])
        l.assignPlantIDs()
        r.lidar = l
        return r
    }

    @Test func plantIDsPutTheLotFirstThenNearest() {
        let l = report().lidar!
        #expect(l.trees.map(\.id) == ["T1", "T2", "T3"])
        #expect(l.trees[0].x == -3 && l.trees[1].x == 8 && l.trees[2].onLot == false)
        #expect(l.shrubs?.map(\.id) == ["S1", "S2"])
        #expect(l.shrubs?[0].x == 4)
    }

    @Test func wallsFollowTheFootprintEdgesAndFaceOutward() {
        let walls = report().walls()
        #expect(walls.count == 4)
        // Edge 0 runs west to east along the south side, which faces the street to the south.
        #expect(walls[0].name == "E0" && abs(walls[0].length - 20) < 1e-9)
        #expect(abs(walls[0].facesDeg - 180) < 1e-6 && walls[0].side == "front")
        #expect(abs(walls[1].facesDeg - 90) < 1e-6 && walls[1].side == "side")
        #expect(walls[2].side == "back")
    }

    @Test func streetCameraProjectsLikeAPinhole() throws {
        let cam = StreetCamera(x: 0, y: -20, z: 2.5, heading: 0, pitch: 0, fovDeg: 90)
        let center = try #require(cam.project(0, 0, 2.5))
        #expect(abs(center.x - 320) < 1e-6 && abs(center.y - 320) < 1e-6)
        // 90° field of view: a point 20 m ahead and 20 m to the right lands on the right edge.
        let edge = try #require(cam.project(20, 0, 2.5))
        #expect(abs(edge.x - 640) < 1e-6)
        let high = try #require(cam.project(0, 0, 10))
        #expect(high.y < 320)
        #expect(cam.project(0, -30, 2.5) == nil)
        // Looking east, north is to the left.
        let east = StreetCamera(x: 0, y: 0, heading: 90, pitch: 10, fovDeg: 60)
        #expect(try #require(east.project(10, 2, 2.5)).x < 320)
    }

    @Test func buildingsBlockTheLineOfSight() {
        let house = [Vec2(-10, -6), Vec2(10, -6), Vec2(10, 6), Vec2(-10, 6)]
        #expect(PropertyCapture.blocked(Vec2(0, -20), Vec2(0, 20), by: house))
        #expect(!PropertyCapture.blocked(Vec2(0, -20), Vec2(8, -14), by: house))
    }

    @Test func contextPutsTheLandscapeFirst() {
        var r = report()
        var tree = CapturedImage(file: "street-level/trees/T2_whole.jpg", source: "Google Street View", kind: "street", description: "T2: the whole tree")
        tree.plantID = "T2"
        var ruler = CapturedImage(file: "street-level/closeups/pano1_front_ruler.jpg", source: "Google Street View", kind: "street", description: "ruler", key: true)
        ruler.walls = [0]
        r.images = [
            CapturedImage(file: "3d-orbit/a.jpg", source: "Apple Maps 3D Flyover", kind: "orbit", description: "orbit", key: true),
            CapturedImage(file: "aerial/esri_top_down_annotated.jpg", source: "Esri", kind: "aerial", description: "annotated", key: true),
            tree, ruler,
            CapturedImage(file: "aerial/plants_numbered.jpg", source: "Groundwork", kind: "aerial", description: "plants", key: true),
        ]
        let md = r.contextMarkdown()
        func at(_ s: String) -> Int { md.range(of: s).map { md.distance(from: md.startIndex, to: $0.lowerBound) } ?? Int.max }
        #expect(at("### Message 1: survey") < at("### Message 2: build"))
        #expect(at("### Message 2: build") < at("## Images to attach"))
        #expect(at("## Images to attach") < at("## Landscape"))
        #expect(at("## Landscape") < at("## Yard"))
        #expect(at("## Yard") < at("## House"))
        #expect(md.contains("| T2 | front yard"))
        #expect(md.contains("`street-level/trees/T2_whole.jpg`"))
        #expect(md.contains("| E0 | (-10.0, -6.0) | (10.0, -6.0) | 20.0 m | 180° south | front | `street-level/closeups/pano1_front_ruler.jpg` |"))
        #expect(md.contains("For walls E0, from their `_ruler` photos"))
        #expect(md.contains("Walls E0 start with no windows or doors"))
        #expect(md.contains("`place_plants`") && !md.contains("Blender"))
        // The survey message changes nothing; the build message does the tool calls.
        #expect(r.surveyPrompt().contains("Don't change the design yet") && !r.surveyPrompt().contains("`place_plants`"))
        #expect(!md.contains("## Image index") && !md.contains("Google Earth"))
        let start = r.startImages().map(\.file)
        #expect(start.prefix(3) == ["aerial/plants_numbered.jpg", "street-level/trees/T2_whole.jpg", "street-level/closeups/pano1_front_ruler.jpg"])
        #expect(start.contains("3d-orbit/a.jpg"))
    }

    @Test func yardZonesSurroundTheHouse() {
        let zones = report().yardZones()
        #expect(zones.map(\.key) == ["front", "left", "right", "back"])
        // The street is to the south: the front yard lies south of the house, the left side yard west.
        let front = zones[0], left = zones[1], back = zones[3]
        // Bearings compared around the circle: due north can come back as 0 or a hair under 360.
        func off(_ a: Double, _ b: Double) -> Double { abs(((a - b) + 540).truncatingRemainder(dividingBy: 360) - 180) }
        #expect(front.maxY <= -6 + 2 + 1e-9 && front.minY < -15 && off(front.bearingDeg, 180) < 1e-6)
        #expect(left.maxX <= -10 + 2 + 1e-9 && off(left.bearingDeg, 270) < 1e-6)
        #expect(back.minY >= 6 - 2 - 1e-9 && off(back.bearingDeg, 0) < 1e-6)
        var r = report()
        r.images = [CapturedImage(file: "boards/zone_front.jpg", source: "Groundwork", kind: "board", description: "front", key: true),
                    CapturedImage(file: "3d-orbit/a.jpg", source: "Apple", kind: "orbit", description: "o", key: true)]
        #expect(r.startImages().first?.file == "boards/zone_front.jpg")
        #expect(r.contextMarkdown().contains("- `boards/zone_front.jpg`: front"))
        #expect(r.surveyPrompt().contains("zone boards' 1 m grid"))
    }

    @Test func ruledWallsStartBareForTheAssistant() throws {
        var r = report()
        var ruler = CapturedImage(file: "street-level/closeups/pano1_front_ruler.jpg", source: "Google Street View", kind: "street", description: "ruler")
        ruler.walls = [0]
        r.images = [ruler]
        let p = try CaptureImport.project(from: r)
        guard case .house(let h)? = p.objects.first(where: { if case .house = $0 { return true } else { return false } }) else { Issue.record("No house"); return }
        #expect(!h.openings.contains { $0.edge == 0 })
        #expect(h.openings.contains { $0.edge == 2 })
    }

    @Test func surveyMatchesSpeciesByNameAndKeepsUnsurveyedWalls() throws {
        var project = try CaptureImport.project(from: report())
        guard let hi = project.objects.firstIndex(where: { if case .house = $0 { return true } else { return false } }),
              case .house(let before) = project.objects[hi] else { Issue.record("No house"); return }
        let backWindows = before.openings.filter { $0.edge == 2 }
        #expect(!backWindows.isEmpty)
        #expect(project.objects.contains { if case .plant(let p) = $0 { return p.name == "T1 (species to confirm)" } else { return false } })
        let json = """
        {"source": "Claude from the capture photos", "replaceEstimatedPlants": true,
         "plants": [{"id": "T1", "species": "Acer rubrum 'October Glory'", "location": {"x": -3, "y": -12}, "height": 5, "spread": 4}],
         "facade": {"edges": [0], "openings": [{"id": "E0-door", "edge": 0, "offset": 6, "width": 0.95, "height": 2.05, "sill": 0, "kind": "door"},
                                               {"id": "E0-garage", "edge": 0, "offset": 15, "width": 4.9, "height": 2.1, "sill": 0, "kind": "garage"}]}}
        """
        let survey = try JSONDecoder().decode(PropertyEvidence.self, from: Data(json.utf8))
        try survey.apply(to: &project)
        guard case .house(let after) = project.objects[hi] else { Issue.record("No house"); return }
        #expect(after.openings.filter { $0.edge == 0 }.map(\.kind).sorted() == ["door", "garage"])
        #expect(after.openings.filter { $0.edge == 2 } == backWindows)
        let plants = project.objects.compactMap { if case .plant(let p) = $0 { return p } else { return nil } }
        #expect(plants.count == 1)
        #expect(plants.first?.species == "red-maple" && plants.first?.name == "T1 Red Maple")
        #expect(PropertyEvidence.species("Sugar Maple")?.id == "sugar-maple")
        #expect(PropertyEvidence.species("not a plant") == nil)
    }
}
