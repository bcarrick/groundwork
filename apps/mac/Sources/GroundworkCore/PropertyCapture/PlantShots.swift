// Landscape-first capture extras: the numbered plant aerial, Street View photos aimed at each tree
// on the lot (for naming species), and a measuring overlay on the front close-ups (for placing
// windows and doors on the right wall at the right spot). Each one labels plants and walls with the
// IDs context.md uses (T1…, S1…, E0…), so what Claude sees in a photo maps back to the model.

import AppKit
import CoreGraphics
import Foundation

extension PropertyCaptureEngine {
    public nonisolated static func treePhotoLimit(_ c: CaptureOptions.Coverage) -> Int {
        switch c { case .quick: 4; case .standard: 8; case .detailed: 12 }
    }

    // MARK: Numbered plant aerial

    /// A copy of the sharpest aerial with every lidar tree circled at its crown and labeled T1…,
    /// and every shrub patch labeled S1…, over the house outline and lot lines.
    func plantAerial() {
        guard let base = plantBase, let l = report.lidar, !l.trees.isEmpty || !(l.shrubs ?? []).isEmpty,
              let img = HouseNumberReader.image(at: folder.appendingPathComponent(base.file)),
              let outlined = annotate(img, mpp: base.mpp) else { return }
        let w = outlined.width, h = outlined.height, mpp = base.mpp
        guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                  bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return }
        ctx.draw(outlined, in: CGRect(x: 0, y: 0, width: w, height: h))
        let cx = Double(w) / 2, cy = Double(h) / 2, s = Double(w) / 1000
        func inside(_ p: CGPoint) -> Bool { p.x > 0 && p.y > 0 && p.x < Double(w) && p.y < Double(h) }
        for sh in l.shrubs ?? [] {
            guard let id = sh.id else { continue }
            let p = CGPoint(x: cx + sh.x / mpp, y: cy + sh.y / mpp)
            guard inside(p) else { continue }
            let r = max(4 * s, sqrt(sh.areaM2 / .pi) / mpp)
            ctx.setStrokeColor(CGColor(srgbRed: 0.2, green: 0.85, blue: 1, alpha: 0.95))
            ctx.setLineWidth(max(1.5, 2 * s))
            ctx.strokeEllipse(in: CGRect(x: p.x - r, y: p.y - r, width: 2 * r, height: 2 * r))
            tag(id, in: ctx, at: CGPoint(x: p.x + r * 0.7, y: p.y + r * 0.7), size: 13 * s, color: CGColor(srgbRed: 0.05, green: 0.35, blue: 0.5, alpha: 0.9))
        }
        for t in l.trees {
            guard let id = t.id else { continue }
            let p = CGPoint(x: cx + t.x / mpp, y: cy + t.y / mpp)
            guard inside(p) else { continue }
            let r = max(5 * s, t.crownRadiusM / mpp)
            ctx.setStrokeColor(CGColor(srgbRed: 0.3, green: 1, blue: 0.35, alpha: 0.95))
            ctx.setLineWidth(max(2, 2.5 * s))
            ctx.strokeEllipse(in: CGRect(x: p.x - r, y: p.y - r, width: 2 * r, height: 2 * r))
            ctx.setFillColor(CGColor(srgbRed: 0.3, green: 1, blue: 0.35, alpha: 1))
            ctx.fillEllipse(in: CGRect(x: p.x - 3 * s, y: p.y - 3 * s, width: 6 * s, height: 6 * s))
            tag(id, in: ctx, at: CGPoint(x: p.x + 5 * s, y: p.y + 5 * s), size: 16 * s, color: CGColor(srgbRed: 0.05, green: 0.4, blue: 0.1, alpha: 0.9))
        }
        guard let out = ctx.makeImage(), let f = try? save(out, "aerial/plants_numbered.jpg") else { return }
        add(CapturedImage(file: f, source: "Groundwork over \(base.file.contains("apple") ? "Apple Maps" : "Esri World Imagery")", kind: "aerial",
                          description: "Top-down aerial with every lidar tree circled at its crown and labeled T1…, shrub patches labeled S1…, the house outline (red) and lot lines (dashed yellow); the labels match the plant table", lookDownDeg: 90, key: true))
        emit("Numbered the plants on the aerial", image: folder.appendingPathComponent(f))
    }

    /// A short label on a dark box; `p` is its bottom-left corner in CoreGraphics coordinates.
    func tag(_ text: String, in ctx: CGContext, at p: CGPoint, size: Double, color: CGColor = CGColor(gray: 0, alpha: 0.7)) {
        let width = Double(text.count) * size * 0.68 + size * 0.5
        ctx.setFillColor(color)
        ctx.fill(CGRect(x: p.x, y: p.y, width: width, height: size * 1.35))
        drawText(text, in: ctx, at: CGPoint(x: p.x + size * 0.25, y: p.y + size * 0.12), size: size, color: .white)
    }

    // MARK: Tree photos

    /// Street View shots aimed at the biggest trees on the lot that a panorama can see past the
    /// buildings: the whole tree (form, branching, color) and a tighter view of the crown (leaves).
    func treeShots(key: String) async throws {
        let limit = Self.treePhotoLimit(options.coverage)
        var taken = 0, lookups = 0
        // The progress total counted two photos per tree up to the limit; give back the ones not taken.
        defer { total -= (limit - taken) * 2 }
        let candidates = report.lotTrees.filter { $0.heightM >= 3 && $0.id != nil }.sorted { $0.heightM > $1.heightM }
        guard !candidates.isEmpty else { return }
        var obstacles: [[Vec2]] = report.neighbors.map { $0.outline.map { Vec2($0[0], $0[1]) } }
        if let fp = report.footprint { obstacles.append(fp.map { Vec2($0[0], $0[1]) }) }
        emit("Finding street views of the trees…")
        for t in candidates {
            try Task.checkCancellation()
            guard taken < limit, lookups < 30, let id = t.id else { break }
            lookups += 1
            let ll = (lat: report.lat + t.y / 111_320, lon: report.lon + t.x / (111_320 * cos(report.lat * .pi / 180)))
            guard let pano = await nearestPano(lat: ll.lat, lon: ll.lon, radius: 50, key: key) else { continue }
            let pp = GIS.toLocal(report.lat, report.lon, pano.lat, pano.lon)
            let tp = Vec2(t.x, t.y)
            let d = hypot(t.x - pp.x, t.y - pp.y)
            guard d > 3, d < 60, !obstacles.contains(where: { PropertyCapture.blocked(pp, tp, by: $0) }) else { continue }
            taken += 1
            let heading = PropertyCapture.bearing(pp, tp)
            let deg = 180 / Double.pi
            let top = atan2(t.heightM - 2.5, d) * deg, bottom = atan2(-2.5, d) * deg
            let across = 2 * atan2(t.crownRadiusM, d) * deg
            let fov = min(110, max(25, max(top - bottom, across) * 1.2 + 4))
            let pitch = min(40, max(-10, (top + bottom) / 2))
            let what = String(format: "%@: the whole tree (%.0f m tall, %.0f m crown, %@), from the street %.0f m away, for naming the species",
                              id, t.heightM, t.crownRadiusM * 2, report.yardDescription(t.x, t.y), d)
            emit("Photographing tree \(id)…")
            if var im = try await streetViewShot(pano, heading: heading, pitch: pitch, fov: fov, file: "street-level/trees/\(id)_whole.jpg", description: what, key: key, isKey: taken <= 4) {
                im.plantID = id
                markTree(t, id: id, in: im)
                replace(im)
                step("Tree \(id) photographed", image: folder.appendingPathComponent(im.file))
            } else { step("") }
            let crownZ = t.heightM * 0.65
            let detailFov = min(35, max(12, 2 * atan2(t.crownRadiusM * 0.7, d) * deg))
            let detail = String(format: "%@: closer view of the crown, for leaves, needles, flowers or fruit", id)
            if var im = try await streetViewShot(pano, heading: heading, pitch: min(45, atan2(crownZ - 2.5, d) * deg), fov: detailFov,
                                                 file: "street-level/trees/\(id)_crown.jpg", description: detail, key: key) {
                im.plantID = id
                replace(im)
                step("", image: folder.appendingPathComponent(im.file))
            } else { step("") }
        }
        if taken > 0 {
            report.notes.append("Tree photos (street-level/trees/) are aimed at the trees the street can see, biggest first; each file starts with the tree's ID from the plant table. Trees behind the house have no street view: name them from the orbit views and the aerial, with lower confidence.")
        }
    }

    func replace(_ im: CapturedImage) {
        if let i = report.images.firstIndex(where: { $0.file == im.file }) { report.images[i] = im }
    }

    /// Marks the tree's trunk and top in its photo with its ID, so a neighboring tree isn't mistaken for it.
    func markTree(_ t: LidarTree, id: String, in im: CapturedImage) {
        let url = folder.appendingPathComponent(im.file)
        guard let cam = StreetCamera(im), let img = HouseNumberReader.image(at: url),
              let top = cam.project(t.x, t.y, t.heightM), let base = cam.project(t.x, t.y, 0) else { return }
        let w = img.width, h = img.height, k = Double(w) / cam.sizePx
        guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                  bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return }
        ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
        // Projected points are from the top left; CoreGraphics counts from the bottom.
        let tx = top.x * k, ty = Double(h) - top.y * k, by = Double(h) - base.y * k
        ctx.setStrokeColor(CGColor(srgbRed: 1, green: 0.9, blue: 0.1, alpha: 0.9))
        ctx.setLineWidth(1.5)
        ctx.setLineDash(phase: 0, lengths: [5, 4])
        // A bracket beside the trunk line, from the ground to the treetop, so the tree itself stays clear.
        let side = min(Double(w) - 8, tx + max(14, t.crownRadiusM / max(1, hypot(t.x - cam.x, t.y - cam.y)) * Double(w) / (2 * tan(cam.fovDeg / 2 * .pi / 180)) * 1.05))
        ctx.move(to: CGPoint(x: side, y: max(4, by))); ctx.addLine(to: CGPoint(x: side, y: min(Double(h) - 4, ty)))
        ctx.strokePath()
        ctx.setLineDash(phase: 0, lengths: [])
        tag(id, in: ctx, at: CGPoint(x: min(Double(w) - 44, side + 3), y: min(Double(h) - 22, max(4, ty - 10))), size: 14,
            color: CGColor(srgbRed: 0.05, green: 0.4, blue: 0.1, alpha: 0.9))
        if let out = ctx.makeImage() { _ = try? save(out, im.file) }
    }

    // MARK: Wall rulers

    /// Draws each visible wall's ground line, eave line, corners and a tick every meter (counted from
    /// the wall's start corner, as Groundwork measures an opening's offset) on copies of the front
    /// close-ups, so window and door positions can be read off the photo in model terms.
    func rulerPhotos() {
        let walls = report.walls()
        guard !walls.isEmpty else { return }
        let eave = CaptureImport.wallHeight(report) + 0.3
        let fronts = report.images.filter { im in
            im.file.contains("/closeups/") && ["_front.jpg", "_front-left.jpg", "_front-right.jpg"].contains(where: { im.file.hasSuffix($0) })
        }
        var made = 0
        for im in fronts {
            guard let cam = StreetCamera(im), let img = HouseNumberReader.image(at: folder.appendingPathComponent(im.file)) else { continue }
            let visible = walls.filter { w in
                let mid = Vec2((w.start.x + w.end.x) / 2, (w.start.y + w.end.y) / 2)
                let n = Vec2((w.end.y - w.start.y) / w.length, -(w.end.x - w.start.x) / w.length)
                return w.length >= 1.5 && n.x * (cam.x - mid.x) + n.y * (cam.y - mid.y) > 0.5
            }
            guard !visible.isEmpty, let out = drawRulers(visible, eave: eave, camera: cam, on: img) else { continue }
            let file = im.file.replacingOccurrences(of: ".jpg", with: "_ruler.jpg")
            guard (try? save(out.image, file)) != nil, !out.drawn.isEmpty else { continue }
            var copy = im
            copy.file = file
            copy.description = "Same view as `\(im.file)` with a measuring overlay on wall" + (out.drawn.count == 1 ? " " : "s ")
                + out.drawn.map { "E\($0)" }.joined(separator: ", ") + ": ground line, eave line, corners, and a tick every meter from each wall's start corner"
            copy.walls = out.drawn
            copy.key = im.key
            add(copy)
            made += 1
        }
        if made > 0 {
            report.notes.append(String(format: "The `_ruler` close-ups are drawn from each photo's recorded camera with the eaves at %.1f m. Street View's camera height and the street's grade can shift the lines up or down by about half a meter; the meter ticks along each wall are the reliable part.", eave))
        }
    }

    func drawRulers(_ walls: [CaptureWall], eave: Double, camera cam: StreetCamera, on img: CGImage) -> (image: CGImage, drawn: [Int])? {
        let w = img.width, h = img.height, k = Double(w) / cam.sizePx
        guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                  bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
        func pt(_ v: Vec2, _ z: Double) -> CGPoint? {
            guard let p = cam.project(v.x, v.y, z) else { return nil }
            return CGPoint(x: p.x * k, y: Double(h) - p.y * k)
        }
        func onImage(_ p: CGPoint?) -> Bool { p.map { $0.x > -20 && $0.x < Double(w) + 20 && $0.y > -20 && $0.y < Double(h) + 20 } ?? false }
        func along(_ wl: CaptureWall, _ m: Double) -> Vec2 {
            let t = m / wl.length
            return Vec2(wl.start.x + (wl.end.x - wl.start.x) * t, wl.start.y + (wl.end.y - wl.start.y) * t)
        }
        /// Strokes twice, dark then bright, so the line reads on siding, brick and sky alike.
        func stroke(_ path: CGPath, width: Double = 1.6) {
            ctx.addPath(path); ctx.setStrokeColor(CGColor(gray: 0, alpha: 0.75)); ctx.setLineWidth(width + 2); ctx.strokePath()
            ctx.addPath(path); ctx.setStrokeColor(CGColor(srgbRed: 1, green: 0.9, blue: 0.1, alpha: 1)); ctx.setLineWidth(width); ctx.strokePath()
        }
        var drawn: [Int] = []
        for wl in walls {
            // Lines are sampled every 25 cm, so a wall partly behind the camera still draws its visible part.
            let n = max(2, Int(wl.length / 0.25))
            let ground = (0...n).map { pt(along(wl, wl.length * Double($0) / Double(n)), 0) }
            let top = (0...n).map { pt(along(wl, wl.length * Double($0) / Double(n)), eave) }
            guard ground.contains(where: onImage) || top.contains(where: onImage) else { continue }
            drawn.append(wl.index)
            for line in [ground, top] {
                let path = CGMutablePath()
                var pen = false
                for p in line {
                    guard let p else { pen = false; continue }
                    if pen { path.addLine(to: p) } else { path.move(to: p); pen = true }
                }
                stroke(path)
            }
            for (v, z0) in [(wl.start, 0.0), (wl.end, 0.0)] {
                if let a = pt(v, z0), let b = pt(v, eave) {
                    let path = CGMutablePath(); path.move(to: a); path.addLine(to: b); stroke(path, width: 1.2)
                }
            }
            // Meter ticks, labeled every meter when they are far enough apart, else every 2 or 5.
            let spacing = zip(ground.dropLast(), ground.dropFirst()).compactMap { a, b -> Double? in
                guard let a, let b else { return nil }
                return hypot(b.x - a.x, b.y - a.y) * Double(n) / wl.length
            }.max() ?? 0
            let every = spacing > 22 ? 1 : spacing > 11 ? 2 : 5
            var m = 0
            while Double(m) <= wl.length + 0.01 {
                let v = along(wl, Double(m))
                if let a = pt(v, 0), let b = pt(v, 0.45), onImage(a) {
                    let path = CGMutablePath(); path.move(to: a); path.addLine(to: b); stroke(path, width: 1.2)
                    if m % every == 0, m > 0 { tag("\(m)", in: ctx, at: CGPoint(x: a.x - 6, y: a.y - 19), size: 11) }
                }
                m += 1
            }
            if let s = pt(wl.start, eave + 0.3), onImage(s) {
                tag("\(wl.name) start", in: ctx, at: CGPoint(x: s.x - 4, y: s.y + 2), size: 12, color: CGColor(srgbRed: 0.55, green: 0.3, blue: 0, alpha: 0.9))
            }
        }
        guard let out = ctx.makeImage() else { return nil }
        return (out, drawn)
    }
}
