import Foundation
import Testing
@testable import GroundworkCore

@Suite struct GuidesTests {
    @Test func guidesAreStoredAsTheWebAppStoresThem() throws {
        let g = Guides.make(Vec2(0, 0), Vec2(10, 0))
        let data = try JSONEncoder().encode(g)
        let json = try #require(try JSONSerialization.jsonObject(with: data) as? [String: Any])
        #expect(json["type"] as? String == "guide" && (json["id"] as? String)?.hasPrefix("g") == true)
        #expect((json["a"] as? [String: Double]) == ["x": 0, "y": 0] && (json["b"] as? [String: Double]) == ["x": 10, "y": 0])
        #expect(Guides.line(try JSONDecoder().decode(DesignObject.self, from: data))! == (Vec2(0, 0), Vec2(10, 0)))
        // Moving it moves both points.
        let moved = try #require(Guides.line(g.translated(dx: 1, dy: 2)))
        #expect(moved == (Vec2(1, 2), Vec2(11, 2)))
    }

    @Test func drawingSnapsToGuidesAndWhereTheyCross() {
        let h = Guides.line(Guides.make(Vec2(0, 5), Vec2(1, 5)))!          // y = 5, endless
        let v = Guides.line(Guides.make(Vec2(3, 0), Vec2(3, 1)))!          // x = 3
        #expect(Guides.snap(Vec2(40, 5.2), guides: [h, v], tol: 0.3) == Vec2(40, 5), "beyond the drawn points too")
        #expect(Guides.snap(Vec2(3.2, 5.1), guides: [h, v], tol: 0.3) == Vec2(3, 5), "the crossing wins near it")
        #expect(Guides.snap(Vec2(20, 20), guides: [h, v], tol: 0.3) == nil)
    }

    @Test func scoreLinesGoOnHardscape() {
        let patio = DesignObject.hardscape(Factory.hardscape(Factory.rect(cx: 0, cy: 0, width: 4, depth: 4), kind: .patio))
        guard case .hardscape(let h)? = patio.withScoreLine(Vec2(-2, 0), Vec2(2, 0)) else { Issue.record("no hardscape"); return }
        #expect(h.scoring.lines == [ScoreLine(a: Vec2(-2, 0), b: Vec2(2, 0))])
        #expect(DesignObject.plant(Factory.plant("acer-rubrum", x: 0, y: 0)).withScoreLine(.init(0, 0), .init(1, 0)) == nil)
    }
}
