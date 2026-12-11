import SwiftUI
import UIKit

struct FieldMapState {
    var centerLon: Double = -77.64
    var centerLat: Double = 43.13
    var pxPerMeter: Double = 5.0
    var isFitted = false
    var nysImages: [String: UIImage] = [:]
    var esriImages: [String: UIImage] = [:]
}

struct FieldMapCanvas: View {
    let visit: Visit
    let pack: JobPack?
    let fix: Fix?
    let selectedZoneId: String?
    let draft: DraftFeature?
    let checkpoint: PerimeterStop?
    let online: Bool
    let useEsri: Bool
    let darkMode: Bool
    let mediaURL: (String) throws -> URL
    let onTap: (Position) -> Void

    @Binding var mapState: FieldMapState
    @State private var dragStartCenter: (Double, Double)?
    @State private var pinchStartScale: Double?

    var body: some View {
        GeometryReader { geo in
            let size = geo.size
            ZStack {
                Canvas { ctx, canvasSize in
                    drawMap(ctx: &ctx, size: canvasSize)
                }
                .gesture(
                    DragGesture(minimumDistance: 4)
                        .onChanged { value in
                            if dragStartCenter == nil { dragStartCenter = (mapState.centerLon, mapState.centerLat) }
                            guard let start = dragStartCenter else { return }
                            let dx = Double(value.translation.width) / (mapState.pxPerMeter * FieldGeo.lonScale(mapState.centerLat))
                            let dy = Double(value.translation.height) / (mapState.pxPerMeter * FieldGeo.metersPerDegLat)
                            mapState.centerLon = start.0 - dx
                            mapState.centerLat = start.1 + dy
                        }
                        .onEnded { _ in dragStartCenter = nil }
                )
                .simultaneousGesture(
                    MagnificationGesture()
                        .onChanged { scale in
                            if pinchStartScale == nil { pinchStartScale = mapState.pxPerMeter }
                            if let base = pinchStartScale {
                                mapState.pxPerMeter = max(0.5, min(60.0, base * Double(scale)))
                            }
                        }
                        .onEnded { _ in pinchStartScale = nil }
                )
                .onTapGesture { location in
                    let dx = (Double(location.x) - Double(size.width) / 2.0) / mapState.pxPerMeter
                    let dy = (Double(size.height) / 2.0 - Double(location.y)) / mapState.pxPerMeter
                    let lon = mapState.centerLon + dx / FieldGeo.lonScale(mapState.centerLat)
                    let lat = mapState.centerLat + dy / FieldGeo.metersPerDegLat
                    onTap([lon, lat])
                }

                // HUD overlays: North badge, Fit / GPS buttons, Scale bar, Credit
                VStack {
                    HStack {
                        HStack(spacing: 6) {
                            Button("Fit lot") { fitToVisit(size: size) }
                                .font(.caption.bold())
                                .padding(.horizontal, 10)
                                .padding(.vertical, 5)
                                .background(hudBg)
                                .foregroundColor(hudFg)
                                .clipShape(RoundedRectangle(cornerRadius: 8))
                            if let fix, !(visit.practice ?? false) {
                                Button("My GPS") {
                                    mapState.centerLon = fix.point[0]
                                    mapState.centerLat = fix.point[1]
                                }
                                .font(.caption.bold())
                                .padding(.horizontal, 10)
                                .padding(.vertical, 5)
                                .background(hudBg)
                                .foregroundColor(hudFg)
                                .clipShape(RoundedRectangle(cornerRadius: 8))
                            }
                        }
                        Spacer()
                        Text("N")
                            .font(.caption.bold())
                            .frame(width: 28, height: 28)
                            .background(hudBg)
                            .foregroundColor(hudFg)
                            .clipShape(RoundedRectangle(cornerRadius: 8))
                    }
                    Spacer()
                    HStack {
                        Text("\(Int(niceScaleFeet(72.0 / mapState.pxPerMeter * FieldGeo.feetPerMeter))) ft")
                            .font(.caption2.bold())
                            .padding(.horizontal, 8)
                            .padding(.vertical, 4)
                            .background(hudBg)
                            .foregroundColor(hudFg)
                            .clipShape(RoundedRectangle(cornerRadius: 6))
                        Spacer()
                        Text(creditLabel)
                            .font(.caption2.bold())
                            .padding(.horizontal, 8)
                            .padding(.vertical, 4)
                            .background(hudBg)
                            .foregroundColor(hudFg)
                            .clipShape(RoundedRectangle(cornerRadius: 6))
                    }
                }
                .padding(10)
            }
            .onChange(of: size, initial: true) { _, newSize in
                if !mapState.isFitted { fitToVisit(size: newSize) }
            }
            .task(id: pack?.tiles) { await loadNysTiles() }
            .task(id: useEsri && online && visit.practice != true) {
                if useEsri && online && visit.practice != true {
                    await loadEsriTiles()
                }
            }
        }
        .frame(height: 320)
        .clipShape(RoundedRectangle(cornerRadius: 12))
    }

    private var hudBg: Color { darkMode ? Color(hex: 0x101B16, alpha: 0.85) : Color.white.opacity(0.85) }
    private var hudFg: Color { darkMode ? Color(hex: 0xEDF5E9) : Color(hex: 0x16241D) }

    private var creditLabel: String {
        if visit.practice ?? false { return "Practice plan" }
        if useEsri && online { return "Esri World Imagery" }
        if let tiles = pack?.tiles, !tiles.isEmpty { return "NYS 2023 ortho (offline)" }
        return "Vector parcel view"
    }

    private func fitToVisit(size: CGSize) {
        guard size.width > 0, size.height > 0 else { return }
        let b = FieldGeo.packBounds(visit)
        mapState.centerLon = (b[0] + b[2]) / 2.0
        mapState.centerLat = (b[1] + b[3]) / 2.0
        let span = FieldGeo.projectPoint(origin: [b[0], b[1]], point: [b[2], b[3]])
        let w = max(15.0, span.x), h = max(15.0, span.y)
        mapState.pxPerMeter = min(Double(size.width) / w, Double(size.height) / h) * 0.90
        mapState.isFitted = true
    }

    private func loadNysTiles() async {
        guard let tiles = pack?.tiles else { return }
        let files = tiles.compactMap { tile -> (String, URL)? in
            guard mapState.nysImages[tile.id] == nil,
                  let url = try? mediaURL(tile.file) else { return nil }
            return (tile.id, url)
        }
        guard !files.isEmpty else { return }
        let images = await Task.detached(priority: .userInitiated) {
            files.compactMap { id, url in UIImage(contentsOfFile: url.path).map { (id, $0) } }
        }.value
        guard !Task.isCancelled else { return }
        for (id, image) in images { mapState.nysImages[id] = image }
    }

    private func loadEsriTiles() async {
        let tiles = FieldGis.esriTiles(bounds: FieldGeo.packBounds(visit))
            .filter { mapState.esriImages[$0.id] == nil }
        await withTaskGroup(of: (String, Data?).self) { group in
            for tile in tiles {
                let (id, url) = (tile.id, tile.url)
                group.addTask {
                    let response = try? await URLSession.shared.data(from: url)
                    return (id, response?.0)
                }
            }
            for await (id, data) in group {
                guard !Task.isCancelled else { return }
                if let data, let image = UIImage(data: data) {
                    mapState.esriImages[id] = image
                }
            }
        }
    }

    private func drawMap(ctx: inout GraphicsContext, size: CGSize) {
        func toScreen(_ p: Position) -> CGPoint {
            let dx = (p[0] - mapState.centerLon) * FieldGeo.lonScale(mapState.centerLat)
            let dy = (p[1] - mapState.centerLat) * FieldGeo.metersPerDegLat
            return CGPoint(x: Double(size.width) / 2.0 + dx * mapState.pxPerMeter,
                           y: Double(size.height) / 2.0 - dy * mapState.pxPerMeter)
        }

        // Background
        ctx.fill(Path(CGRect(origin: .zero, size: size)), with: .color(darkMode ? Color(hex: 0x15221B) : Color(hex: 0xE8EFE7)))

        // Subtle grid
        let step = max(24.0, 10.0 * mapState.pxPerMeter)
        var gridPath = Path()
        var gx = (Double(size.width) / 2.0).truncatingRemainder(dividingBy: step)
        while gx < Double(size.width) {
            gridPath.move(to: CGPoint(x: gx, y: 0))
            gridPath.addLine(to: CGPoint(x: gx, y: Double(size.height)))
            gx += step
        }
        var gy = (Double(size.height) / 2.0).truncatingRemainder(dividingBy: step)
        while gy < Double(size.height) {
            gridPath.move(to: CGPoint(x: 0, y: gy))
            gridPath.addLine(to: CGPoint(x: Double(size.width), y: gy))
            gy += step
        }
        ctx.stroke(gridPath, with: .color(darkMode ? Color(hex: 0xA2C4A7, alpha: 0.14) : Color(hex: 0x244538, alpha: 0.14)), lineWidth: 1)

        // Imagery tiles
        if useEsri && online && !(visit.practice ?? false) {
            for tile in FieldGis.esriTiles(bounds: FieldGeo.packBounds(visit)) {
                if let img = mapState.esriImages[tile.id] {
                    let tl = toScreen([tile.bounds[0], tile.bounds[3]])
                    let br = toScreen([tile.bounds[2], tile.bounds[1]])
                    let rect = CGRect(x: tl.x, y: tl.y, width: br.x - tl.x, height: br.y - tl.y)
                    ctx.opacity = darkMode ? 0.80 : 1.0
                    ctx.draw(Image(uiImage: img), in: rect)
                    ctx.opacity = 1.0
                }
            }
        } else if let tiles = pack?.tiles {
            for tile in tiles {
                if let img = mapState.nysImages[tile.id], tile.bounds.count == 4 {
                    let tl = toScreen([tile.bounds[0], tile.bounds[3]])
                    let br = toScreen([tile.bounds[2], tile.bounds[1]])
                    let rect = CGRect(x: tl.x, y: tl.y, width: br.x - tl.x, height: br.y - tl.y)
                    ctx.opacity = darkMode ? 0.80 : 1.0
                    ctx.draw(Image(uiImage: img), in: rect)
                    ctx.opacity = 1.0
                }
            }
        }

        // Parcel rings
        if let parcel = visit.parcel {
            for ring in parcel.rings where ring.count >= 3 {
                var path = Path()
                for (i, p) in ring.enumerated() {
                    let sp = toScreen(p)
                    if i == 0 { path.move(to: sp) } else { path.addLine(to: sp) }
                }
                path.closeSubpath()
                ctx.fill(path, with: .color(darkMode ? Color(hex: 0xD6EDAA, alpha: 0.12) : Color(hex: 0x1E4635, alpha: 0.10)))
                ctx.stroke(path, with: .color(darkMode ? Color(hex: 0xD6EDAA) : Color(hex: 0x1E4635)),
                           style: StrokeStyle(lineWidth: 2.2, dash: [8, 4]))
            }
        }

        // Building footprints
        for b in pack?.buildings ?? [] where b.outline.count >= 3 {
            var path = Path()
            for (i, ll) in b.outline.enumerated() where ll.count >= 2 {
                let sp = toScreen([ll[1], ll[0]])
                if i == 0 { path.move(to: sp) } else { path.addLine(to: sp) }
            }
            path.closeSubpath()
            ctx.fill(path, with: .color(darkMode ? Color(hex: 0x495E52, alpha: 0.45) : Color(hex: 0x697B72, alpha: 0.40)))
            ctx.stroke(path, with: .color(darkMode ? Color(hex: 0xC5DAC9) : Color(hex: 0x2E3F37)), lineWidth: 1.5)
        }

        // Saved zones & pins
        for zone in visit.zones where !zone.points.isEmpty {
            let isSel = zone.id == selectedZoneId
            switch zone.kind.shape {
            case .polygon:
                var path = Path()
                for (i, p) in zone.points.enumerated() {
                    let sp = toScreen(p)
                    if i == 0 { path.move(to: sp) } else { path.addLine(to: sp) }
                }
                path.closeSubpath()
                ctx.fill(path, with: .color(zone.kind.color.opacity(isSel ? 0.46 : 0.28)))
                ctx.stroke(path, with: .color(isSel ? .white : zone.kind.color), lineWidth: isSel ? 3 : 2)
                let pts = zone.points.map(toScreen)
                let cx = pts.reduce(0.0) { $0 + $1.x } / Double(pts.count)
                let cy = pts.reduce(0.0) { $0 + $1.y } / Double(pts.count)
                drawLabel(ctx: &ctx, text: zone.name, at: CGPoint(x: cx, y: cy))
            case .line:
                var path = Path()
                for (i, p) in zone.points.enumerated() {
                    let sp = toScreen(p)
                    if i == 0 { path.move(to: sp) } else { path.addLine(to: sp) }
                }
                ctx.stroke(path, with: .color(isSel ? .white : zone.kind.color), lineWidth: isSel ? 4 : 2.8)
            case .point:
                let sp = toScreen(zone.points[0])
                let r: CGFloat = isSel ? 9 : 7
                let circle = Path(ellipseIn: CGRect(x: sp.x - r, y: sp.y - r, width: r * 2, height: r * 2))
                ctx.fill(circle, with: .color(zone.kind.color))
                ctx.stroke(circle, with: .color(isSel ? .white : Color(hex: 0x16241D)), lineWidth: 2)
                drawLabel(ctx: &ctx, text: zone.name, at: CGPoint(x: sp.x, y: sp.y - 14))
            }
        }

        // Active draft
        if let draft, !draft.points.isEmpty {
            var path = Path()
            for (i, p) in draft.points.enumerated() {
                let sp = toScreen(p)
                if i == 0 { path.move(to: sp) } else { path.addLine(to: sp) }
            }
            if draft.kind.shape == .polygon && draft.points.count >= 3 {
                path.closeSubpath()
                ctx.fill(path, with: .color(Color(hex: 0xD6EDAA, alpha: 0.28)))
            }
            ctx.stroke(path, with: .color(Color(hex: 0xD6EDAA)), lineWidth: 3)
            for p in draft.points {
                let sp = toScreen(p)
                ctx.fill(Path(ellipseIn: CGRect(x: sp.x - 5, y: sp.y - 5, width: 10, height: 10)),
                         with: .color(Color(hex: 0xD6EDAA)))
            }
        }

        // Active perimeter checkpoint
        if let cp = checkpoint {
            let sp = toScreen(cp.point)
            ctx.fill(Path(ellipseIn: CGRect(x: sp.x - 15, y: sp.y - 15, width: 30, height: 30)),
                     with: .color(Color(hex: 0xF5B642, alpha: 0.30)))
            ctx.fill(Path(ellipseIn: CGRect(x: sp.x - 7, y: sp.y - 7, width: 14, height: 14)),
                     with: .color(Color(hex: 0xF5B642)))
        }

        // GPS blue dot
        if let fix, !(visit.practice ?? false) {
            let sp = toScreen(fix.point)
            let accR = max(8.0, fix.accuracy * mapState.pxPerMeter)
            ctx.fill(Path(ellipseIn: CGRect(x: sp.x - accR, y: sp.y - accR, width: accR * 2, height: accR * 2)),
                     with: .color(Color(hex: 0x4EA8FF, alpha: 0.22)))
            ctx.fill(Path(ellipseIn: CGRect(x: sp.x - 7, y: sp.y - 7, width: 14, height: 14)), with: .color(.white))
            ctx.fill(Path(ellipseIn: CGRect(x: sp.x - 5, y: sp.y - 5, width: 10, height: 10)), with: .color(Color(hex: 0x3898FF)))
        }
    }

    private func drawLabel(ctx: inout GraphicsContext, text: String, at pt: CGPoint) {
        guard !text.isEmpty else { return }
        let resolved = ctx.resolve(Text(text).font(.caption2.bold()).foregroundColor(hudFg))
        let sz = resolved.measure(in: CGSize(width: 200, height: 24))
        let bgRect = CGRect(x: pt.x - sz.width / 2 - 6, y: pt.y - sz.height / 2 - 2, width: sz.width + 12, height: sz.height + 4)
        ctx.fill(Path(roundedRect: bgRect, cornerRadius: 5), with: .color(hudBg))
        ctx.draw(resolved, at: pt, anchor: .center)
    }

    private func niceScaleFeet(_ ft: Double) -> Double {
        let steps: [Double] = [5, 10, 20, 25, 50, 100, 200, 500, 1000]
        return steps.first(where: { ft <= $0 * 1.4 }) ?? 1000
    }
}
