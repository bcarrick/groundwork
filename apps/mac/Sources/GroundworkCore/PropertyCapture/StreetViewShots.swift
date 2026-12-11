// Google Street View for Property Capture: finding panoramas, taking aimed shots with their full
// camera metadata, and reading house numbers in them with Apple's Vision text recognition.

import CoreGraphics
import Foundation
import ImageIO
import Vision

public struct StreetViewPano: Sendable, Equatable {
    public var id: String
    public var lat: Double
    public var lon: Double
    public var date: String?
}

public enum HouseNumberReader {
    /// House-number-like strings (1–6 digits, optional letter) Vision reads in an image.
    /// When `expected` is among Vision's alternative readings of a line, it is returned instead of the
    /// top reading: house-number fonts often make 7 read as 1, and the alternatives usually include it.
    public static func numbers(in image: CGImage, expected: String? = nil) -> [String] {
        let req = VNRecognizeTextRequest()
        req.recognitionLevel = .accurate
        req.usesLanguageCorrection = false
        req.minimumTextHeight = 0.015
        let handler = VNImageRequestHandler(cgImage: image)
        guard (try? handler.perform([req])) != nil, let obs = req.results else { return [] }
        var out: [String] = []
        for o in obs {
            // Skip the provider's watermark ("© 2026 Google") and other copyright lines.
            if let best = o.topCandidates(1).first?.string.lowercased(), best.contains("google") || best.contains("©") || best.contains("(c)") || best.contains("apple") { continue }
            let cands = o.topCandidates(5)
            if let e = expected, cands.contains(where: { $0.string.split(whereSeparator: { !$0.isNumber && !$0.isLetter }).map { String($0).uppercased() }.contains(e) }) {
                if !out.contains(e) { out.append(e) }
                continue
            }
            for cand in cands.prefix(2) where cand.confidence >= 0.3 {
                for token in cand.string.split(whereSeparator: { !$0.isNumber && !$0.isLetter }) {
                    let t = String(token).uppercased()
                    guard let n = houseNumber(t), !out.contains(n) else { continue }
                    out.append(n)
                }
            }
        }
        return out
    }

    /// "472" or "12B" → itself; years, phone fragments and long numbers → nil.
    static func houseNumber(_ t: String) -> String? {
        let digits = t.prefix { $0.isASCII && $0.isNumber }
        guard (1...6).contains(digits.count), t.count - digits.count <= 1, digits.first != "0",
              t.dropFirst(digits.count).allSatisfy({ $0.isASCII && $0.isUppercase }) else { return nil }
        if digits.count == 1 { return nil } // single digits are mostly noise (signs, plates)
        return t
    }

    public static func numbers(at url: URL, expected: String? = nil, upscaleIfEmpty: Bool = false) -> [String] {
        guard let src = CGImageSourceCreateWithURL(url as CFURL, nil), let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else { return [] }
        let n = numbers(in: img, expected: expected)
        guard n.isEmpty || (expected != nil && !n.contains(expected!)), upscaleIfEmpty, let up = upscaled(img, 2) else { return n }
        let m = numbers(in: up, expected: expected)
        return m.isEmpty ? n : m
    }

    /// Same length and one digit apart: likely the same number misread.
    public static func probablyMisread(_ a: String, _ b: String) -> Bool {
        guard a.count == b.count, a != b else { return false }
        return zip(a, b).filter { $0 != $1 }.count == 1
    }

    public static func image(at url: URL) -> CGImage? {
        guard let src = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
        return CGImageSourceCreateImageAtIndex(src, 0, nil)
    }

    static func upscaled(_ img: CGImage, _ k: Int) -> CGImage? {
        guard let ctx = CGContext(data: nil, width: img.width * k, height: img.height * k, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        ctx.interpolationQuality = .high
        ctx.draw(img, in: CGRect(x: 0, y: 0, width: img.width * k, height: img.height * k))
        return ctx.makeImage()
    }
}

extension PropertyCaptureEngine {
    func svURL(_ path: String, _ items: [URLQueryItem], key: String) -> URL {
        var c = URLComponents(string: "https://maps.googleapis.com/maps/api/streetview" + path)!
        c.queryItems = items + [URLQueryItem(name: "key", value: key)]
        return c.url!
    }

    /// The nearest outdoor panorama to a point (metadata requests are free).
    func nearestPano(lat: Double, lon: Double, radius: Int = 60, key: String) async -> StreetViewPano? {
        struct Meta: Decodable {
            struct L: Decodable { var lat: Double; var lng: Double }
            var status: String; var pano_id: String?; var location: L?; var date: String?
        }
        let u = svURL("/metadata", [URLQueryItem(name: "location", value: "\(lat),\(lon)"), URLQueryItem(name: "radius", value: "\(radius)"),
                                    URLQueryItem(name: "source", value: "outdoor")], key: key)
        guard let (d, _) = try? await URLSession.shared.data(from: u), let m = try? JSONDecoder().decode(Meta.self, from: d),
              m.status == "OK", let id = m.pano_id, let l = m.location else { return nil }
        return StreetViewPano(id: id, lat: l.lat, lon: l.lng, date: m.date)
    }

    /// Takes one Street View image and records where it was taken from and how it was aimed.
    @discardableResult
    func streetViewShot(_ p: StreetViewPano, heading: Double, pitch: Double, fov: Double, file: String, description: String, key: String,
                        isKey: Bool = false) async throws -> CapturedImage? {
        let h = (heading.truncatingRemainder(dividingBy: 360) + 360).truncatingRemainder(dividingBy: 360)
        let u = svURL("", [URLQueryItem(name: "size", value: "640x640"), URLQueryItem(name: "pano", value: p.id),
                           URLQueryItem(name: "heading", value: String(format: "%.1f", h)), URLQueryItem(name: "pitch", value: String(format: "%.1f", pitch)),
                           URLQueryItem(name: "fov", value: String(format: "%.1f", fov)), URLQueryItem(name: "return_error_code", value: "true")], key: key)
        guard let (d, r) = try? await URLSession.shared.data(from: u), (r as? HTTPURLResponse)?.statusCode == 200, let img = GIS.image(d) else { return nil }
        let f = try save(img, file)
        streetViewImages += 1
        let pos = GIS.toLocal(report.lat, report.lon, p.lat, p.lon)
        var im = CapturedImage(file: f, source: "Google Street View", kind: "street", description: description,
                               headingDeg: (h * 10).rounded() / 10, lookDownDeg: -pitch, distanceM: hypot(pos.x, pos.y).rounded(),
                               camera: [(pos.x * 10).rounded() / 10, (pos.y * 10).rounded() / 10, 2.5], fovDeg: fov, key: isKey, date: p.date)
        im.panoID = p.id
        im.panoLatLon = [p.lat, p.lon]
        // Square 640 px image: focal length in pixels for photogrammetry and camera matching.
        im.focalPx = (320 / tan(fov / 2 * .pi / 180) * 10).rounded() / 10
        add(im)
        return im
    }

    /// Bearing range (degrees, unwrapped around `toCenter`) a building outline spans from a panorama.
    func angularSpan(from pano: Vec2, outline: [Vec2]) -> (center: Double, width: Double, distance: Double) {
        let c = Polygon.centroid(outline)
        let toCenter = PropertyCapture.bearing(pano, c)
        var lo = 0.0, hi = 0.0
        for v in outline {
            var d = PropertyCapture.bearing(pano, v) - toCenter
            if d > 180 { d -= 360 }; if d < -180 { d += 360 }
            lo = min(lo, d); hi = max(hi, d)
        }
        return (toCenter + (lo + hi) / 2, hi - lo, hypot(c.x - pano.x, c.y - pano.y))
    }

    /// Tight shots across the street side of the target and its nearest neighbors, read for house numbers.
    func houseNumberShots(key: String) async throws {
        var targets: [(label: String, address: String?, outline: [Vec2])] = []
        if let fp = report.footprint { targets.append(("target", report.buildingRecord?.address ?? report.address, fp.map { Vec2($0[0], $0[1]) })) }
        for n in report.neighbors.prefix(2) { targets.append((n.address ?? "neighbor", n.address, n.outline.map { Vec2($0[0], $0[1]) })) }
        guard !targets.isEmpty else { return }
        emit("Reading house numbers…")
        for (bi, t) in targets.enumerated() {
            try Task.checkCancellation()
            // Neighbors only help when the property itself showed no number.
            if bi > 0, report.addressCheck?.sightings.contains(where: { $0.building == "target" }) == true { break }
            let c = Polygon.centroid(t.outline)
            let ll = (lat: report.lat + c.y / 111_320, lon: report.lon + c.x / (111_320 * cos(report.lat * .pi / 180)))
            guard let pano = await nearestPano(lat: ll.lat, lon: ll.lon, key: key) else { continue }
            let pp = GIS.toLocal(report.lat, report.lon, pano.lat, pano.lon)
            let span = angularSpan(from: pp, outline: t.outline)
            // House numbers are a few inches tall: only a field of view under about 10° makes them
            // readable from the street. A strip of narrow shots at door height across the building.
            let fov = min(12, max(6, 8 * 30 / max(span.distance, 10)))
            let stepDeg = fov * 0.85
            let n = min(7, max(1, Int(ceil((span.width + 2) / stepDeg))))
            let start = span.center - Double(n - 1) * stepDeg / 2
            var found: [String] = []
            for i in 0..<n {
                let h = start + Double(i) * stepDeg
                let file = String(format: "street-level/numbers/%@_%d.jpg", bi == 0 ? "target" : "neighbor\(bi)", i + 1)
                guard let im = try await streetViewShot(pano, heading: h, pitch: 0, fov: fov, file: file,
                                                        description: "Narrow shot across the front of \(bi == 0 ? "the property" : (t.address ?? "a neighbor")), for reading the house number", key: key) else { continue }
                let nums = HouseNumberReader.numbers(at: folder.appendingPathComponent(im.file), expected: bi == 0 ? report.addressCheck?.typedNumber : nil, upscaleIfEmpty: true)
                if let i = report.images.firstIndex(where: { $0.file == im.file }) { report.images[i].numbers = nums.isEmpty ? nil : nums }
                found += nums.filter { !found.contains($0) }
                if !nums.isEmpty {
                    report.addressCheck?.sightings.append(.init(file: im.file, numbers: nums, building: bi == 0 ? "target" : t.address))
                }
            }
            emit(found.isEmpty ? "No house number readable on \(bi == 0 ? "the property" : (t.address ?? "a neighbor"))"
                               : "Read \(found.joined(separator: ", ")) on \(bi == 0 ? "the property" : (t.address ?? "a neighbor"))")
        }
    }

    /// The street side of the target: direction toward the street, the front line's center and its
    /// left and right ends (looking from the street), all in local meters.
    func frontGeometry() -> (toStreet: Vec2, center: Vec2, left: Vec2, right: Vec2, width: Double)? {
        guard let fp = report.footprint, fp.count > 2 else { return nil }
        let pts = fp.map { Vec2($0[0], $0[1]) }
        let b = (report.street?.bearingDeg ?? 180) * .pi / 180
        let s = Vec2(sin(b), cos(b)), t = Vec2(s.y, -s.x) // t points to the right when facing the house from the street
        let ps = pts.map { $0.x * s.x + $0.y * s.y }, pt = pts.map { $0.x * t.x + $0.y * t.y }
        let front = ps.max()!, lo = pt.min()!, hi = pt.max()!
        func at(_ u: Double) -> Vec2 { Vec2(s.x * front + t.x * u, s.y * front + t.y * u) }
        // From the street, facing the house, +t is on the viewer's left.
        return (s, at((lo + hi) / 2), at(hi), at(lo), hi - lo)
    }

    /// Aimed close-ups of the property from up to three panoramas: the whole front, each half, the
    /// entry area, the foundation beds, the front yard and both side yards. Every image records its
    /// panorama, heading, pitch, field of view and focal length for camera matching.
    func closeupShots(key: String) async throws {
        guard let g = frontGeometry() else { return }
        emit("Taking Street View close-ups of the house…")
        let streetDist = report.street?.distanceM ?? 20
        let tvec = Vec2(g.toStreet.y, -g.toStreet.x)
        var panos: [StreetViewPano] = []
        for side in [0.0, -1.0, 1.0] {
            let p = Vec2(g.center.x + g.toStreet.x * max(5, streetDist - 2) + tvec.x * side * 18,
                         g.center.y + g.toStreet.y * max(5, streetDist - 2) + tvec.y * side * 18)
            let ll = (lat: report.lat + p.y / 111_320, lon: report.lon + p.x / (111_320 * cos(report.lat * .pi / 180)))
            if let pano = await nearestPano(lat: ll.lat, lon: ll.lon, radius: 30, key: key), !panos.contains(where: { $0.id == pano.id }) { panos.append(pano) }
        }
        guard !panos.isEmpty else { return }
        for (pi, pano) in panos.enumerated() {
            try Task.checkCancellation()
            let pp = GIS.toLocal(report.lat, report.lon, pano.lat, pano.lon)
            let d = hypot(g.center.x - pp.x, g.center.y - pp.y)
            func heading(_ v: Vec2) -> Double { PropertyCapture.bearing(pp, v) }
            let spanDeg = abs(((heading(g.left) - heading(g.right)) + 540).truncatingRemainder(dividingBy: 360) - 180)
            let where_ = pi == 0 ? "in front" : (pi == 1 ? "front left" : "front right")
            var shots: [(h: Double, pitch: Double, fov: Double, name: String, what: String, key: Bool)] = [
                (heading(g.center), 4, min(90, max(30, spanDeg + 14)), "front", "the whole front of the house", pi == 0),
                (heading(Vec2((g.center.x + g.left.x) / 2, (g.center.y + g.left.y) / 2)), 3, 28, "front-left", "the left half of the front, close up", false),
                (heading(Vec2((g.center.x + g.right.x) / 2, (g.center.y + g.right.y) / 2)), 3, 28, "front-right", "the right half of the front, close up", false),
                (heading(g.center), -atan2(2.5, d) * 180 / .pi - 2, 42, "beds", "the foundation planting beds along the front", pi == 0),
            ]
            if pi == 0 {
                shots.append((heading(g.center), -18, 75, "yard", "the front yard between the street and the house", false))
            } else {
                // The side yard on this panorama's side, past the front corner.
                let corner = pi == 1 ? g.left : g.right
                let past = Vec2(corner.x - g.toStreet.x * 8 + (pi == 1 ? 1 : -1) * tvec.x * 4, corner.y - g.toStreet.y * 8 + (pi == 1 ? 1 : -1) * tvec.y * 4)
                shots.append((heading(past), -3, 45, pi == 1 ? "left-side" : "right-side", "the \(pi == 1 ? "left" : "right") side yard (as seen from the street)", false))
            }
            for s in shots {
                let file = String(format: "street-level/closeups/pano%d_%@.jpg", pi + 1, s.name)
                let desc = String(format: "Close-up from the street %@ of the house (%.0f m away): %@", where_, d, s.what)
                _ = try await streetViewShot(pano, heading: s.h, pitch: s.pitch, fov: s.fov, file: file, description: desc, key: key, isKey: s.key)
            }
        }
        report.notes.append("Street View close-ups (street-level/closeups/) record their panorama position, heading, pitch, field of view and focal length in metadata.json; the Groundwork design has a saved view matching each one (\"Photo: <file name>\").")
    }

    /// Reads house numbers in every street-level photo already taken (Look Around and Street View).
    func readNumbersInStreetPhotos() {
        for i in report.images.indices {
            let im = report.images[i]
            guard im.kind == "street", im.numbers == nil, !im.file.contains("/numbers/") else { continue }
            let nums = HouseNumberReader.numbers(at: folder.appendingPathComponent(im.file), expected: report.addressCheck?.typedNumber)
            guard !nums.isEmpty else { continue }
            report.images[i].numbers = nums
            report.addressCheck?.sightings.append(.init(file: im.file, numbers: nums, building: nil))
        }
    }
}
