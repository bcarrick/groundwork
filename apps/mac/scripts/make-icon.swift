// Draws the Landscape Logics app icon (rolling hills under a sun) and writes an .iconset folder.
// Usage: swift make-icon.swift <output.iconset>
import AppKit

let out = URL(fileURLWithPath: CommandLine.arguments[1])
try? FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)

func draw(_ px: Int) -> Data {
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4,
                               hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    let ctx = NSGraphicsContext.current!.cgContext
    let s = CGFloat(px) / 1024
    ctx.scaleBy(x: s, y: s)
    // macOS icon grid: 824pt rounded square centered on a 1024 canvas.
    let tile = CGRect(x: 100, y: 100, width: 824, height: 824)
    let shape = CGPath(roundedRect: tile, cornerWidth: 185, cornerHeight: 185, transform: nil)
    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: -10), blur: 24, color: NSColor.black.withAlphaComponent(0.35).cgColor)
    ctx.addPath(shape); ctx.setFillColor(NSColor.black.cgColor); ctx.fillPath()
    ctx.restoreGState()
    ctx.addPath(shape); ctx.clip()
    let space = CGColorSpaceCreateDeviceRGB()
    func color(_ h: UInt32) -> CGColor {
        NSColor(red: CGFloat((h >> 16) & 255) / 255, green: CGFloat((h >> 8) & 255) / 255, blue: CGFloat(h & 255) / 255, alpha: 1).cgColor
    }
    // Sky
    let sky = CGGradient(colorsSpace: space, colors: [color(0xF6D58E), color(0x8FC9D9)] as CFArray, locations: [0, 1])!
    ctx.drawLinearGradient(sky, start: CGPoint(x: 0, y: 420), end: CGPoint(x: 0, y: 924), options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
    // Sun
    ctx.setFillColor(color(0xFFF4D6)); ctx.fillEllipse(in: CGRect(x: 610, y: 620, width: 170, height: 170))
    // Hills, back to front
    func hill(_ pts: [(CGFloat, CGFloat)], _ top: UInt32, _ bottom: UInt32) {
        let p = CGMutablePath()
        p.move(to: CGPoint(x: 80, y: 80))
        p.addLine(to: CGPoint(x: 80, y: pts[0].1))
        for i in 1..<pts.count {
            let a = pts[i - 1], b = pts[i]
            let mx = (a.0 + b.0) / 2
            p.addCurve(to: CGPoint(x: b.0, y: b.1), control1: CGPoint(x: mx, y: a.1), control2: CGPoint(x: mx, y: b.1))
        }
        p.addLine(to: CGPoint(x: 944, y: 80)); p.closeSubpath()
        ctx.saveGState(); ctx.addPath(p); ctx.clip()
        let g = CGGradient(colorsSpace: space, colors: [color(top), color(bottom)] as CFArray, locations: [0, 1])!
        let maxY = pts.map { $0.1 }.max()!
        ctx.drawLinearGradient(g, start: CGPoint(x: 0, y: maxY), end: CGPoint(x: 0, y: 100), options: [])
        ctx.restoreGState()
    }
    hill([(80, 560), (330, 650), (640, 540), (944, 610)], 0x7FB069, 0x5E8F4E)
    hill([(80, 450), (380, 520), (700, 420), (944, 470)], 0x4F8A43, 0x3B6E35)
    hill([(80, 330), (300, 300), (620, 380), (944, 300)], 0x2F5E2E, 0x234A25)
    // Contour lines on the front hill
    ctx.setStrokeColor(NSColor.white.withAlphaComponent(0.28).cgColor)
    ctx.setLineWidth(9); ctx.setLineCap(.round)
    for (i, y) in [250.0, 195.0, 140.0].enumerated() {
        let p = CGMutablePath()
        p.move(to: CGPoint(x: 160 + Double(i) * 40, y: y))
        p.addCurve(to: CGPoint(x: 860 - Double(i) * 40, y: y + 20), control1: CGPoint(x: 380, y: y + 55), control2: CGPoint(x: 620, y: y - 40))
        ctx.addPath(p); ctx.strokePath()
    }
    NSGraphicsContext.restoreGraphicsState()
    return rep.representation(using: .png, properties: [:])!
}

for (name, px) in [("16x16", 16), ("16x16@2x", 32), ("32x32", 32), ("32x32@2x", 64), ("128x128", 128),
                   ("128x128@2x", 256), ("256x256", 256), ("256x256@2x", 512), ("512x512", 512), ("512x512@2x", 1024)] {
    try! draw(px).write(to: out.appendingPathComponent("icon_\(name).png"))
}
