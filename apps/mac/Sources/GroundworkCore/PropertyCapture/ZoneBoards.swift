// Zone boards: one labeled image per yard zone (front, left side, right side, back) that puts the
// zone's top-down aerial with a 1 m grid next to the best street photo and the best 3D view of it.
// Claude takes at most 20 images in a message, so a board carries what three or four loose files
// would, and the grid lets it read positions in the design's coordinates straight off the picture.

import AppKit
import CoreGraphics
import Foundation

/// A part of the yard, as an axis-aligned box in the report's meters (x east, y north).
public struct YardZone: Sendable, Equatable {
    /// front, left, right or back (left and right as seen from the street).
    public var key: String
    public var title: String
    public var minX: Double, minY: Double, maxX: Double, maxY: Double
    /// Compass direction from the house toward the zone.
    public var bearingDeg: Double
    public var file: String { "boards/zone_\(key).jpg" }
}

extension PropertyReport {
    /// The yard split into front, sides and back around the house, out to the lot lines (or a typical
    /// suburban lot when the lot is unknown), each with a 2 m margin.
    public func yardZones() -> [YardZone] {
        guard let fp = footprint, fp.count > 2 else { return [] }
        let b = (street?.bearingDeg ?? 180) * .pi / 180
        let s = Vec2(sin(b), cos(b)), t = Vec2(s.y, -s.x) // +t is the viewer's left, facing the house from the street
        func ps(_ p: [Double]) -> Double { p[0] * s.x + p[1] * s.y }
        func pt(_ p: [Double]) -> Double { p[0] * t.x + p[1] * t.y }
        let hs = fp.map(ps), ht = fp.map(pt)
        let houseS = (hs.min()!, hs.max()!), houseT = (ht.min()!, ht.max()!)
        var lotS = (houseS.0 - 20, houseS.1 + 15), lotT = (houseT.0 - 8, houseT.1 + 8)
        if let lot = parcelOutline, lot.count > 2 {
            // The lot, but no more than 40 m past the house: long rural lots would shrink everything else.
            lotS = (max(houseS.0 - 40, min(houseS.0 - 1, lot.map(ps).min()!)), min(houseS.1 + 40, max(houseS.1 + 1, lot.map(ps).max()!)))
            lotT = (max(houseT.0 - 40, min(houseT.0 - 1, lot.map(pt).min()!)), min(houseT.1 + 40, max(houseT.1 + 1, lot.map(pt).max()!)))
        }
        let specs: [(String, String, (Double, Double), (Double, Double), Vec2)] = [
            ("front", "Front yard", (houseS.1, lotS.1), lotT, s),
            ("left", "Left side yard (as seen from the street)", houseS, (houseT.1, lotT.1), t),
            ("right", "Right side yard (as seen from the street)", houseS, (lotT.0, houseT.0), Vec2(-t.x, -t.y)),
            ("back", "Back yard", (lotS.0, houseS.0), lotT, Vec2(-s.x, -s.y)),
        ]
        return specs.compactMap { key, title, sr, tr, dir in
            guard sr.1 - sr.0 >= 1.5, tr.1 - tr.0 >= 1.5 else { return nil }
            let corners = [(sr.0, tr.0), (sr.0, tr.1), (sr.1, tr.0), (sr.1, tr.1)].map { Vec2(s.x * $0.0 + t.x * $0.1, s.y * $0.0 + t.y * $0.1) }
            return YardZone(key: key, title: title,
                            minX: corners.map(\.x).min()! - 2, minY: corners.map(\.y).min()! - 2,
                            maxX: corners.map(\.x).max()! + 2, maxY: corners.map(\.y).max()! + 2,
                            bearingDeg: PropertyCapture.bearing(Vec2(0, 0), dir))
        }
    }
}

extension PropertyCaptureEngine {
    /// Makes a board for each yard zone from the aerial, the close-ups and the 3D orbit views.
    func zoneBoards() {
        guard let base = plantBase, let aerial = HouseNumberReader.image(at: folder.appendingPathComponent(base.file)) else { return }
        var made = 0
        for zone in report.yardZones() {
            let photos = boardPhotos(for: zone)
            guard let board = drawBoard(zone, aerial: aerial, mpp: base.mpp, photos: photos), let f = try? save(board, zone.file) else { continue }
            add(CapturedImage(file: f, source: "Groundwork", kind: "board",
                              description: "\(zone.title): the aerial with a 1 m grid in this file's coordinates (labels every 5 m), plant IDs, house outline and lot lines"
                                  + (photos.isEmpty ? "" : ", beside " + photos.map { "`\($0.file)`" }.joined(separator: " and ")),
                              headingDeg: nil, lookDownDeg: 90, key: true))
            emit("\(zone.title) board saved", image: folder.appendingPathComponent(f))
            made += 1
        }
        if made > 0 {
            report.notes.append("Zone boards (boards/) put each part of the yard on one image: the aerial with a 1 m grid in this file's coordinates, plus the best street photo and 3D view of it. The back yard's only views are Apple's 3D ones, so trust them less than street photos.")
        }
    }

    /// The street close-up that shows the zone, then the 3D orbit views that look at it most squarely
    /// from that side: two images in all.
    func boardPhotos(for zone: YardZone) -> [CapturedImage] {
        var out: [CapturedImage] = []
        let closeupName: String? = ["front": "_yard.jpg", "left": "_left-side.jpg", "right": "_right-side.jpg"][zone.key]
        if let name = closeupName, let im = report.images.first(where: { $0.file.contains("/closeups/") && $0.file.hasSuffix(name) }) { out.append(im) }
        func off(_ a: Double, _ b: Double) -> Double { abs(((a - b) + 540).truncatingRemainder(dividingBy: 360) - 180) }
        let orbits = report.images.filter { $0.kind == "orbit" && $0.camera != nil }.compactMap { im -> (CapturedImage, Double)? in
            guard let c = im.camera, c.count >= 2, hypot(c[0], c[1]) > 1 else { return nil }
            // Facing the zone squarely, looking down about 40°, from the nearer rings.
            let side = off(PropertyCapture.bearing(Vec2(0, 0), Vec2(c[0], c[1])), zone.bearingDeg)
            let tilt = abs((im.lookDownDeg ?? 40) - 40)
            return (im, side + tilt * 0.5 + (im.distanceM ?? 0) / 40)
        }.sorted { $0.1 < $1.1 }
        for (im, _) in orbits where out.count < 2 { out.append(im) }
        return out
    }

    func drawBoard(_ zone: YardZone, aerial img: CGImage, mpp: Double, photos: [CapturedImage]) -> CGImage? {
        let W = 2440, H = 1480, panel = 1400.0, pad = 10.0, top = 64.0
        guard let ctx = CGContext(data: nil, width: W, height: H, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                  bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        ctx.setFillColor(CGColor(gray: 0.12, alpha: 1))
        ctx.fill(CGRect(x: 0, y: 0, width: W, height: H))
        drawText("\(zone.title.uppercased())  ·  \(report.address)", in: ctx, at: CGPoint(x: pad + 6, y: Double(H) - top + 18), size: 30, color: .white)

        // Left: the aerial, square around the zone, north up.
        let span = max(zone.maxX - zone.minX, zone.maxY - zone.minY)
        let cx = (zone.minX + zone.maxX) / 2, cy = (zone.minY + zone.maxY) / 2
        let x0 = cx - span / 2, y0 = cy - span / 2, k = panel / span // panel pixels per meter
        let P = CGRect(x: pad, y: pad, width: panel, height: panel)
        func at(_ x: Double, _ y: Double) -> CGPoint { CGPoint(x: P.minX + (x - x0) * k, y: P.minY + (y - y0) * k) }
        ctx.saveGState()
        ctx.clip(to: P)
        ctx.interpolationQuality = .high
        let iw = Double(img.width) * mpp, ih = Double(img.height) * mpp
        let o = at(-iw / 2, -ih / 2)
        ctx.draw(img, in: CGRect(x: o.x, y: o.y, width: iw * k, height: ih * k))
        // The 1 m grid, heavier every 5 m.
        for m in Int(floor(x0))...Int(ceil(x0 + span)) {
            let five = m % 5 == 0
            ctx.setStrokeColor(CGColor(gray: 1, alpha: five ? 0.55 : 0.22)); ctx.setLineWidth(five ? 1.6 : 0.8)
            ctx.move(to: at(Double(m), y0)); ctx.addLine(to: at(Double(m), y0 + span)); ctx.strokePath()
        }
        for m in Int(floor(y0))...Int(ceil(y0 + span)) {
            let five = m % 5 == 0
            ctx.setStrokeColor(CGColor(gray: 1, alpha: five ? 0.55 : 0.22)); ctx.setLineWidth(five ? 1.6 : 0.8)
            ctx.move(to: at(x0, Double(m))); ctx.addLine(to: at(x0 + span, Double(m))); ctx.strokePath()
        }
        func outline(_ pts: [[Double]], _ color: CGColor, width: Double, dash: [CGFloat] = []) {
            guard pts.count > 2 else { return }
            ctx.setStrokeColor(color); ctx.setLineWidth(width); ctx.setLineDash(phase: 0, lengths: dash)
            ctx.addLines(between: pts.map { at($0[0], $0[1]) }); ctx.closePath(); ctx.strokePath()
            ctx.setLineDash(phase: 0, lengths: [])
        }
        for n in report.neighbors { outline(n.outline, CGColor(gray: 1, alpha: 0.7), width: 1.5) }
        outline(report.parcelOutline ?? [], CGColor(srgbRed: 1, green: 0.85, blue: 0.1, alpha: 1), width: 3, dash: [12, 7])
        outline(report.footprint ?? [], CGColor(srgbRed: 1, green: 0.15, blue: 0.1, alpha: 1), width: 3.5)
        for w in report.walls() {
            let m = at((w.start.x + w.end.x) / 2, (w.start.y + w.end.y) / 2)
            if P.contains(m) { tag(w.name, in: ctx, at: CGPoint(x: m.x - 12, y: m.y - 10), size: 15, color: CGColor(srgbRed: 0.55, green: 0.1, blue: 0.05, alpha: 0.85)) }
        }
        if let l = report.lidar {
            for sh in l.shrubs ?? [] {
                guard let id = sh.id, P.contains(at(sh.x, sh.y)) else { continue }
                let r = max(5, sqrt(sh.areaM2 / .pi) * k), p = at(sh.x, sh.y)
                ctx.setStrokeColor(CGColor(srgbRed: 0.2, green: 0.85, blue: 1, alpha: 0.95)); ctx.setLineWidth(2)
                ctx.strokeEllipse(in: CGRect(x: p.x - r, y: p.y - r, width: 2 * r, height: 2 * r))
                tag(id, in: ctx, at: CGPoint(x: p.x + r * 0.7, y: p.y + r * 0.7), size: 16, color: CGColor(srgbRed: 0.05, green: 0.35, blue: 0.5, alpha: 0.9))
            }
            for t in l.trees {
                guard let id = t.id else { continue }
                let p = at(t.x, t.y), r = max(6, t.crownRadiusM * k)
                guard P.insetBy(dx: -r, dy: -r).contains(p) else { continue }
                ctx.setStrokeColor(CGColor(srgbRed: 0.3, green: 1, blue: 0.35, alpha: 0.95)); ctx.setLineWidth(2.5)
                ctx.strokeEllipse(in: CGRect(x: p.x - r, y: p.y - r, width: 2 * r, height: 2 * r))
                ctx.setFillColor(CGColor(srgbRed: 0.3, green: 1, blue: 0.35, alpha: 1))
                ctx.fillEllipse(in: CGRect(x: p.x - 4, y: p.y - 4, width: 8, height: 8))
                tag(id, in: ctx, at: CGPoint(x: p.x + 6, y: p.y + 6), size: 20, color: CGColor(srgbRed: 0.05, green: 0.4, blue: 0.1, alpha: 0.9))
            }
        }
        // Coordinate labels every 5 m along the bottom and left edges, and a north arrow.
        for m in stride(from: Int(ceil(x0 / 5)) * 5, through: Int(floor((x0 + span) / 5)) * 5, by: 5) {
            tag("x \(m)", in: ctx, at: CGPoint(x: at(Double(m), y0).x + 3, y: P.minY + 4), size: 14)
        }
        for m in stride(from: Int(ceil(y0 / 5)) * 5, through: Int(floor((y0 + span) / 5)) * 5, by: 5) {
            tag("y \(m)", in: ctx, at: CGPoint(x: P.minX + 4, y: at(x0, Double(m)).y + 3), size: 14)
        }
        tag("N ↑", in: ctx, at: CGPoint(x: P.maxX - 60, y: P.maxY - 34), size: 20)
        ctx.restoreGState()

        // Right: the photos, each fitted into its slot with its file name above it.
        let colX = P.maxX + 20, colW = Double(W) - colX - pad
        let slotH = (Double(H) - top - pad - 20) / 2
        for (i, im) in photos.prefix(2).enumerated() {
            guard let photo = HouseNumberReader.image(at: folder.appendingPathComponent(im.file)) else { continue }
            let slotTop = Double(H) - top - Double(i) * (slotH + 20)
            let labelH = 30.0
            let box = CGRect(x: colX, y: slotTop - slotH, width: colW, height: slotH - labelH)
            let f = min(box.width / Double(photo.width), box.height / Double(photo.height))
            let dw = Double(photo.width) * f, dh = Double(photo.height) * f
            ctx.draw(photo, in: CGRect(x: box.midX - dw / 2, y: box.maxY - dh, width: dw, height: dh))
            let what = im.kind == "orbit" ? "3D view from the \(PropertyCapture.compass((im.headingDeg ?? 0) + 180))" : "Street photo"
            drawText("\(what): \(im.file)", in: ctx, at: CGPoint(x: colX, y: slotTop - labelH + 6), size: 18, color: .white)
        }
        if photos.isEmpty {
            drawText("No street or 3D view of this zone was captured.", in: ctx, at: CGPoint(x: colX, y: Double(H) / 2), size: 20, color: .lightGray)
        }
        return ctx.makeImage()
    }
}
