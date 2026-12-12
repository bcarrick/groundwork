// Draws the Landscape Logics app icon (a white L with a yellow leaf on a lime-to-teal tile) and writes an
// .iconset folder. The same mark is in brand/landscape-logics-mark.svg; keep the two in step.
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
    // macOS icon grid: 824pt rounded square centered on a 1024 canvas. The mark is drawn in the SVG's own
    // 1024 grid (y down), so flip and scale into the tile.
    let tile = CGRect(x: 100, y: 100, width: 824, height: 824)
    let shape = CGPath(roundedRect: tile, cornerWidth: 186, cornerHeight: 186, transform: nil)
    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: -10), blur: 24, color: NSColor.black.withAlphaComponent(0.35).cgColor)
    ctx.addPath(shape); ctx.setFillColor(NSColor.black.cgColor); ctx.fillPath()
    ctx.restoreGState()
    ctx.addPath(shape); ctx.clip()
    let space = CGColorSpaceCreateDeviceRGB()
    func color(_ h: UInt32) -> CGColor {
        NSColor(red: CGFloat((h >> 16) & 255) / 255, green: CGFloat((h >> 8) & 255) / 255, blue: CGFloat(h & 255) / 255, alpha: 1).cgColor
    }
    ctx.translateBy(x: 100, y: 924)
    ctx.scaleBy(x: 824.0 / 1024, y: -824.0 / 1024)
    // Tile: lime to emerald to teal, top left to bottom right.
    let fill = CGGradient(colorsSpace: space, colors: [color(0xB6F23A), color(0x19C37D), color(0x0B9FC4)] as CFArray,
                          locations: [0, 0.55, 1])!
    ctx.drawLinearGradient(fill, start: .zero, end: CGPoint(x: 1024, y: 1024), options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
    // The L: stem and ground line with rounded ends.
    let l = CGMutablePath()
    l.move(to: CGPoint(x: 308, y: 300))
    l.addArc(center: CGPoint(x: 372, y: 300), radius: 64, startAngle: .pi, endAngle: 0, clockwise: false)
    l.addLine(to: CGPoint(x: 436, y: 626))
    l.addLine(to: CGPoint(x: 720, y: 626))
    l.addArc(center: CGPoint(x: 720, y: 690), radius: 64, startAngle: -.pi / 2, endAngle: .pi / 2, clockwise: false)
    l.addLine(to: CGPoint(x: 372, y: 754))
    l.addArc(center: CGPoint(x: 372, y: 690), radius: 64, startAngle: .pi / 2, endAngle: .pi, clockwise: false)
    l.closeSubpath()
    ctx.addPath(l); ctx.setFillColor(NSColor.white.cgColor); ctx.fillPath()
    // The leaf in the L's corner.
    let leaf = CGMutablePath()
    leaf.move(to: CGPoint(x: 488, y: 590))
    leaf.addQuadCurve(to: CGPoint(x: 726, y: 352), control: CGPoint(x: 488, y: 352))
    leaf.addQuadCurve(to: CGPoint(x: 488, y: 590), control: CGPoint(x: 726, y: 590))
    leaf.closeSubpath()
    ctx.addPath(leaf); ctx.setFillColor(color(0xFFE14D)); ctx.fillPath()
    NSGraphicsContext.restoreGraphicsState()
    return rep.representation(using: .png, properties: [:])!
}

for (name, px) in [("16x16", 16), ("16x16@2x", 32), ("32x32", 32), ("32x32@2x", 64), ("128x128", 128),
                   ("128x128@2x", 256), ("256x256", 256), ("256x256@2x", 512), ("512x512", 512), ("512x512@2x", 1024)] {
    try! draw(px).write(to: out.appendingPathComponent("icon_\(name).png"))
}
