import Foundation
import Testing
@testable import GroundworkCore

@Suite struct TerrainTests {
    @Test func flatByDefault() {
        let site = SiteModel(Project.new())
        #expect(site.terrain.isFlat)
        #expect(abs(site.terrain.heightAt(3, 4)) < 1e-6)
    }

    @Test func slopeDropsAcrossLot() {
        var p = Project.new()
        _ = try? AgentTools.run("set_terrain", args: .object(["slope": .object(["downhill": .string("south"), "drop": .number(4)])]), project: &p)
        let t = SiteModel(p).terrain
        let north = t.heightAt(0, p.site.y + p.site.depth), south = t.heightAt(0, p.site.y)
        #expect(abs((north - south) - 4 * FT) < 0.05)
        #expect(north > south)
    }

    @Test func elevationPointRaisesGround() {
        var p = Project.new()
        p.objects.append(.terrainPoint(Factory.terrainPoint(x: 0, y: 0, elevation: 1.5)))
        let t = SiteModel(p).terrain
        #expect(abs(t.heightAt(0, 0) - 1.5) < 0.05)
        #expect(abs(t.heightAt(10, 10)) < 0.05)
    }

    @Test func levelPatioCutsSlope() {
        var p = Project.new()
        _ = try? AgentTools.run("set_terrain", args: .object(["slope": .object(["downhill": .string("south"), "drop": .number(6)])]), project: &p)
        var patio = Factory.hardscape(Factory.rect(cx: 0, cy: 0, width: 6, depth: 6), kind: .patio)
        patio.followTerrain = false
        p.objects.append(.hardscape(patio))
        let site = SiteModel(p)
        let top = site.hardscapeTop(patio)
        // Ground under the patio is graded to just below its top, everywhere inside.
        #expect(abs(site.terrain.heightAt(0, 2.5) - (top - 0.03)) < 0.05)
        #expect(abs(site.terrain.heightAt(0, -2.5) - (top - 0.03)) < 0.05)
        // A plant on the patio sits on its surface.
        #expect(abs(site.surfaceAt(1, 1) - top) < 1e-6)
    }

    @Test func contoursAppearOnSlope() {
        var p = Project.new()
        _ = try? AgentTools.run("set_terrain", args: .object(["slope": .object(["downhill": .string("east"), "drop": .number(5)])]), project: &p)
        let c = TerrainBuilder.contours(SiteModel(p).terrain, interval: 1 * FT)
        #expect(c.count >= 4)
        #expect(c.allSatisfy { !$0.segments.isEmpty })
    }
}
