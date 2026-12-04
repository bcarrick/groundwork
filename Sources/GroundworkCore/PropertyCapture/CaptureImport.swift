// Turns a Property Capture into a Groundwork design: the house from its outline and lidar heights,
// the lot lines, neighboring buildings, trees and shrubs from lidar, and a saved view matching each
// Street View photo. The app adds the aerial photo and terrain (GIS.load) and opens it in a window.
// Everything goes through AgentTools, the same code the assistants use, so units and validation match.

import Foundation

public enum CaptureImport {
    /// The design file written into a capture folder: a Groundwork Native design (.gwnative, JSON inside).
    public static let fileExtension = "gwnative"
    public static func fileName(_ address: String) -> String { PropertyCapture.folderName(address) + "." + fileExtension }

    /// Builds the design, adds the aerial photo and terrain, and writes it into the capture folder.
    public static func writeDesign(_ r: PropertyReport, to folder: URL) async throws -> String {
        let us = r.buildingRecord != nil || r.parcel != nil
        var p = try project(from: r, units: us ? .imperial : .metric)
        var o = GISOptions()
        o.buildings = false
        // USGS 1 m bare earth (lidar-derived) when it covers the site; the global tiles are ~5 m and
        // noisy enough to put cliffs in a front yard, so they are only the fallback.
        let dep = await terrain3DEP(lat: r.lat, lon: r.lon, site: p.site)
        o.terrain = dep == nil
        let gis = await GIS.load(p, GeoResult(lat: r.lat, lon: r.lon, label: r.resolvedAddress), options: o)
        GIS.apply(gis, to: &p)
        if let dep { p.terrain.gis = dep }
        settle(&p)
        let name = fileName(r.address)
        try p.encoded().write(to: folder.appendingPathComponent(name))
        return name
    }

    /// The site's bare earth from USGS 3DEP at about 1 m, lowest point 0, or nil outside its coverage.
    static func terrain3DEP(lat: Double, lon: Double, site: Site) async -> GridData? {
        let side = max(site.width, site.depth)
        let n = max(41, min(161, Int(side.rounded()) + 1))
        guard let g = await GIS.fetch3DEP(lat: lat, lon: lon, sizeM: side, n: n), let lo = g.min() else { return nil }
        return GridData(nx: n, ny: n, data: TerrainEdit.encodeF32(g.map { $0 - lo }))
    }

    /// Puts the design on its terrain: every house's floor sits a little above the highest ground along
    /// its walls (Groundwork measures a house's floor from the ground at its center, so on a slope the
    /// uphill side would otherwise be buried and the downhill side shows a walkout), and each photo's
    /// saved view stands at camera height above the ground instead of above zero.
    static func settle(_ p: inout Project) {
        let field = TerrainBuilder.compute(p)
        for (i, o) in p.objects.enumerated() {
            guard case .house(var h) = o, h.points.count > 2 else { continue }
            let center = PreparedShape(points: h.points).centroid
            let edge = PathMath.tessellate(h.points, closed: true)
            var high = -Double.infinity
            for (k, a) in edge.enumerated() {
                let b = edge[(k + 1) % edge.count]
                for t in stride(from: 0.0, to: 1.0, by: 0.25) {
                    high = max(high, field.baseAt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t))
                }
            }
            guard high.isFinite else { continue }
            h.floorHeight = max(0.15, high + 0.3 - field.baseAt(center.x, center.y))
            p.objects[i] = .house(h)
        }
        guard case .array(let cams) = p.cameras else { return }
        p.cameras = .array(cams.map { c in
            guard case .object(var d) = c, case .array(let pos) = d["position"], pos.count == 3,
                  case .number(let x) = pos[0], case .number(let y) = pos[1], case .number(let z) = pos[2] else { return c }
            let g = field.baseAt(x, -z)
            func up(_ v: JSONValue?) -> JSONValue? {
                guard case .array(let a) = v, a.count == 3, case .number(let vy) = a[1] else { return v }
                return .array([a[0], .number(((vy + g) * 1000).rounded() / 1000), a[2]])
            }
            d["position"] = .array([.number(x), .number(((y + g) * 1000).rounded() / 1000), .number(z)])
            d["target"] = up(d["target"])
            return .object(d)
        })
    }

    /// Builds the design. The site is centered on the building, the report's origin.
    public static func project(from r: PropertyReport, units: Units = .imperial) throws -> Project {
        var p = Project.new(name: r.address)
        p.units = units
        // Site: the lot and the house with a margin, between 50 and 160 m square.
        var ext = 20.0
        for pt in (r.parcelOutline ?? []) + (r.footprint ?? []) { ext = max(ext, abs(pt[0]), abs(pt[1])) }
        let side = min(160, max(50, ext * 2 + 16))
        p.site.width = side; p.site.depth = side
        p.site.x = -side / 2; p.site.y = -side / 2

        func run(_ tool: String, _ args: [String: Any]) throws {
            let v = try JSONDecoder().decode(JSONValue.self, from: JSONSerialization.data(withJSONObject: args))
            _ = try AgentTools.run(tool, args: v, project: &p)
        }
        func m(_ v: Double) -> String { String(format: "%.3fm", v) }
        func pts(_ list: [[Double]]) -> [[String]] { list.map { [m($0[0]), m($0[1])] } }
        func inside(_ x: Double, _ y: Double) -> Bool { abs(x) < side / 2 - 0.5 && abs(y) < side / 2 - 0.5 }

        try run("set_site", ["address": r.resolvedAddress, "project_name": r.address])

        if let fp = r.footprint, fp.count > 2 {
            let roof = roofGuess(r)
            var house: [String: Any] = ["type": "house", "name": "House (from the capture)", "shape": ["points": pts(fp)],
                                        "height": m(wallHeight(r)), "roof_style": roof.style, "elevation": m(0.3)]
            if let pitch = roof.pitch { house["roof_pitch"] = pitch }
            try run("add_object", house)
        }
        for n in r.neighbors where n.outline.count > 2 && n.outline.allSatisfy({ inside($0[0], $0[1]) }) {
            try run("add_object", ["type": "house", "name": n.address ?? "Neighbor", "shape": ["points": pts(n.outline)],
                                   "height": m(n.heightM.map { $0 * 0.6 } ?? 5.5), "roof_style": "hip", "roof_pitch": "6/12"])
        }
        if let lot = r.parcelOutline, lot.count > 2 {
            // Keep the part of the lot inside the site; long, deep lots are clipped at the edge.
            let clipped = lot.map { [max(-side / 2 + 0.2, min(side / 2 - 0.2, $0[0])), max(-side / 2 + 0.2, min(side / 2 - 0.2, $0[1]))] }
            try run("add_object", ["type": "property_line", "name": "Lot lines (tax parcel)", "shape": ["points": pts(clipped)], "closed": true])
        }
        if let l = r.lidar {
            let trees = l.trees.filter { inside($0.x, $0.y) }
            for (species, group) in Dictionary(grouping: trees, by: { treeSpecies($0) }) {
                guard let def = Catalog.shared.plant(species) else { continue }
                // place_plants takes one scale per call: one call per similar size.
                for (scale, sized) in Dictionary(grouping: group, by: { (max(0.3, min(1.8, $0.heightM / def.height)) * 10).rounded() / 10 }) {
                    try run("place_plants", ["species": species, "positions": sized.map { [m($0.x), m($0.y)] }, "scale": scale])
                }
            }
            for s in (l.shrubs ?? []) where inside(s.x, s.y) {
                let species = s.lengthM > 4 ? "dense-yew" : "korean-spice-viburnum"
                guard let def = Catalog.shared.plant(species) else { continue }
                try run("place_plants", ["species": species, "positions": [[m(s.x), m(s.y)]], "scale": max(0.4, min(1.6, s.heightM / def.height))])
            }
        }
        p.cameras = .array(cameras(r))
        return p
    }

    /// Eave height above the floor: lidar, else the assessor's or OpenStreetMap's floor count.
    static func wallHeight(_ r: PropertyReport) -> Double {
        if let e = r.lidar?.building?.eaveM, e > 2 { return e - 0.3 }
        let stories = r.parcel?.stories ?? r.buildingTags["building:levels"].flatMap(Double.init) ?? 2
        return stories * 2.75
    }

    /// Roof style and pitch: lidar planes when measured (four or more sizable faces → hip, else gable),
    /// otherwise OpenStreetMap's roof:shape tag.
    static func roofGuess(_ r: PropertyReport) -> (style: String, pitch: String?) {
        if let planes = r.lidar?.building?.roofPlanes, !planes.isEmpty {
            let total = planes.reduce(0) { $0 + $1.areaM2 }
            let major = planes.filter { $0.areaM2 >= total * 0.12 && $0.facesDeg != nil }
            if major.isEmpty { return ("flat", nil) }
            let style = major.count >= 4 ? "hip" : "gable"
            let weighted = major.reduce(0) { $0 + ($1.pitch12 ?? tan($1.pitchDeg * .pi / 180) * 12) * $1.areaM2 } / major.reduce(0) { $0 + $1.areaM2 }
            return (style, "\(Int(weighted.rounded()))/12")
        }
        switch r.buildingTags["roof:shape"] {
        case "gabled", "saltbox", "gambrel": return ("gable", nil)
        case "flat": return ("flat", nil)
        case "skillion", "lean_to": return ("shed", nil)
        default: return ("hip", nil)
        }
    }

    /// Lidar can't tell species; pick a typical northeastern tree by size so the model looks right.
    static func treeSpecies(_ t: LidarTree) -> String {
        if t.heightM >= 18 { return t.crownRadiusM < 4 ? "eastern-white-pine" : "red-oak" }
        if t.heightM >= 9 { return "red-maple" }
        return "kwanzan-cherry"
    }

    /// A saved view for each Street View photo, from its camera, heading, pitch and field of view.
    static func cameras(_ r: PropertyReport) -> [JSONValue] {
        let shots = r.images.filter { $0.source == "Google Street View" && $0.camera != nil && $0.headingDeg != nil && !$0.file.contains("/numbers/") }
        let chosen = (shots.filter { $0.file.contains("/closeups/") } + shots.filter { !$0.file.contains("/closeups/") }).prefix(24)
        return chosen.enumerated().map { i, im in
            let c = im.camera!, h = im.headingDeg! * .pi / 180, pitch = -(im.lookDownDeg ?? 0) * .pi / 180
            let eye = [c[0], c.count > 2 ? c[2] : 2.5, -c[1]]
            let dir = [sin(h) * cos(pitch), sin(pitch), -cos(h) * cos(pitch)]
            let target = (0..<3).map { eye[$0] + dir[$0] * 20 }
            let name = (im.file.split(separator: "/").last.map(String.init) ?? im.file).replacingOccurrences(of: ".jpg", with: "")
            func r3(_ v: [Double]) -> JSONValue { .array(v.map { .number(($0 * 1000).rounded() / 1000) }) }
            return .object(["id": .string("capture-\(i + 1)"), "name": .string("Photo: \(name)"), "position": r3(eye), "target": r3(target),
                            "fov": .number(im.fovDeg ?? 60)])
        }
    }
}
