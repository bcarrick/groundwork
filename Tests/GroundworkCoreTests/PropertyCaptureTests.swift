import Foundation
import Testing
@testable import GroundworkCore

@Suite struct PropertyCaptureTests {
    @Test func folderNamesAreFinderSafe() {
        #expect(PropertyCapture.folderName("123 Main St, Springfield, IL") == "123 Main St, Springfield, IL")
        #expect(PropertyCapture.folderName("  4/5 Elm Rd:\nUnit 2  ") == "4-5 Elm Rd- Unit 2")
        #expect(PropertyCapture.folderName("...hidden.") == "hidden")
        #expect(PropertyCapture.folderName("   ") == "Property")
        #expect(PropertyCapture.folderName(String(repeating: "a", count: 300)).count == 120)
    }

    @Test func uniqueFolderAddsANumber() {
        let base = URL(fileURLWithPath: "/tmp/x", isDirectory: true)
        let taken: Set = ["/tmp/x/Home", "/tmp/x/Home 2"]
        let url = PropertyCapture.uniqueFolder(in: base, name: "Home") { taken.contains($0.path) }
        #expect(url.lastPathComponent == "Home 3")
    }

    @Test func bearingsAndCompass() {
        let o = Vec2(0, 0)
        #expect(PropertyCapture.bearing(o, Vec2(0, 5)) == 0)
        #expect(abs(PropertyCapture.bearing(o, Vec2(5, 0)) - 90) < 1e-9)
        #expect(abs(PropertyCapture.bearing(o, Vec2(-5, 0)) - 270) < 1e-9)
        #expect(PropertyCapture.compass(10) == "north")
        #expect(PropertyCapture.compass(359) == "north")
        #expect(PropertyCapture.compass(135) == "southeast")
        #expect(PropertyCapture.compass(-90) == "west")
    }

    @Test func footprintOfARotatedRectangle() throws {
        // 20 m × 10 m, long side running northeast (45°).
        let c = cos(Double.pi / 4), s = sin(Double.pi / 4)
        let rect = [Vec2(-10, -5), Vec2(10, -5), Vec2(10, 5), Vec2(-10, 5)].map { Vec2($0.x * c - $0.y * s, $0.x * s + $0.y * c) }
        let st = try #require(FootprintStats.compute(rect))
        #expect(abs(st.areaM2 - 200) < 1e-6)
        #expect(abs(st.lengthM - 20) < 1e-6)
        #expect(abs(st.widthM - 10) < 1e-6)
        #expect(abs(st.perimeterM - 60) < 1e-6)
        #expect(abs(st.longAxisBearingDeg - 45) < 1e-6)
    }

    @Test func slopeOfATiltedPlane() throws {
        // Falls 1 m per 10 m toward the east: 10 % grade, downhill bearing 90°.
        let n = 5, size = 40.0
        var grid = [Float]()
        for _ in 0..<n { for i in 0..<n { grid.append(Float(4 - size * Double(i) / Double(n - 1) / 10)) } }
        let sl = try #require(SlopeInfo.fit(grid, nx: n, ny: n, sizeM: size))
        #expect(abs(sl.gradePercent - 10) < 1e-6)
        #expect(abs(sl.downhillBearingDeg! - 90) < 1e-6)
        #expect(abs(sl.rangeM - 4) < 1e-6)
        let flat = try #require(SlopeInfo.fit([Float](repeating: 3, count: 9), nx: 3, ny: 3, sizeM: 10))
        #expect(flat.downhillBearingDeg == nil)
    }

    @Test func orbitCameraSitsOppositeItsHeading() {
        // Looking north from 100 m, 45° off vertical: south of the target and as high as it is far.
        let cam = PropertyCapture.orbitCamera(heading: 0, pitch: 45, distance: 100)
        #expect(cam == [0, -70.7, 70.7])
        #expect(PropertyCapture.orbitCamera(heading: 90, pitch: 90, distance: 50) == [-50, 0, 0])
    }

    @Test func plansCoverEveryDirection() {
        for c in CaptureOptions.Coverage.allCases {
            let plan = PropertyCapture.orbitPlan(c)
            let headings = Set(plan.map(\.heading))
            #expect(headings.contains(0) && headings.contains(90) && headings.contains(180) && headings.contains(270))
            #expect(PropertyCapture.ringPoints(c).first! == (0, 0))
        }
        #expect(PropertyCapture.orbitPlan(.quick).count < PropertyCapture.orbitPlan(.standard).count)
        #expect(PropertyCapture.orbitPlan(.standard).count < PropertyCapture.orbitPlan(.detailed).count)
    }

    @Test func offsetMovesTheRightWay() {
        let p = PropertyCapture.offset(lat: 40, lon: -75, bearing: 90, meters: 100)
        let local = GIS.toLocal(40, -75, p.lat, p.lon)
        #expect(abs(local.x - 100) < 0.01 && abs(local.y) < 0.01)
    }

    @Test func contextMarkdownHasTheEssentials() {
        var r = PropertyReport(address: "1 Test Lane", resolvedAddress: "1 Test Lane, Testville", lat: 40.1, lon: -75.2, createdAt: Date(timeIntervalSince1970: 1_800_000_000))
        r.footprint = [[-5, -4], [5, -4], [5, 4], [-5, 4]]
        r.stats = FootprintStats.compute([Vec2(-5, -4), Vec2(5, -4), Vec2(5, 4), Vec2(-5, 4)])
        r.buildingTags = ["building": "house", "building:levels": "2", "roof:shape": "gabled"]
        r.street = SiteFeature(kind: "street", name: "Test Lane", distanceM: 12, bearingDeg: 180)
        r.images = [
            CapturedImage(file: "3d-orbit/a.jpg", source: "Apple Maps 3D Flyover", kind: "orbit", description: "Building seen from the south",
                          headingDeg: 0, lookDownDeg: 45, distanceM: 150, camera: [0, -106.1, 106.1], key: true),
            CapturedImage(file: "street-level/b.jpg", source: "Apple Look Around", kind: "street", description: "Street-level view"),
        ]
        r.sources = ["Test source"]
        let md = r.contextMarkdown()
        #expect(md.hasPrefix("# Property context: 1 Test Lane"))
        #expect(md.contains("Matched as: 1 Test Lane, Testville"))
        #expect(md.contains("x = east, y = north, z = up"))
        #expect(md.contains("Footprint area: 80 m²"))
        #expect(md.contains("10.0 m × 8.0 m"))
        #expect(md.contains("`roof:shape`: gabled"))
        #expect(md.contains("With 2 levels, expect about 6.0 m"))
        #expect(md.contains("(-5.00, -4.00), (5.00, -4.00)"))
        #expect(md.contains("most likely faces south"))
        #expect(md.contains("## Start with these images"))
        #expect(md.contains("| `3d-orbit/a.jpg` | Apple Maps 3D Flyover | 0° north | 45° | 150 m | (0.0, -106.1, 106.1) |"))
        #expect(md.contains("### Street level (1)"))
        #expect(md.contains("Blender 4.x Python script"))
        #expect(md.contains("- Test source"))
    }

    @Test func reportRoundTripsThroughJSON() throws {
        var r = PropertyReport(address: "A", resolvedAddress: "B", lat: 1, lon: 2)
        r.images = [CapturedImage(file: "x.jpg", source: "S", kind: "aerial", description: "D", lookDownDeg: 90)]
        let enc = JSONEncoder(); enc.dateEncodingStrategy = .iso8601
        let dec = JSONDecoder(); dec.dateDecodingStrategy = .iso8601
        let back = try dec.decode(PropertyReport.self, from: enc.encode(r))
        #expect(back.images == r.images)
        #expect(back.address == "A")
    }
}
