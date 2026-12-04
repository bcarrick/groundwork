import AppKit
import ImageIO
import RealityKit

extension LightingState {
    var skyKey: String { "\(skyStyle)|\(timeKey)|\(Int(sunElevationDeg))|\(importedSky?.id ?? "")" }

    func skyImage() -> CGImage? {
        if let bytes = importedSky?.image, let source = CGImageSourceCreateWithData(bytes as CFData, nil),
           let image = CGImageSourceCreateImageAtIndex(source, 0, nil) {
            return image
        }
        let width = 768, height = 384
        let (top, horizon, ground) = skyColors
        func rgb(_ color: NSColor) -> SIMD3<Double> {
            let c = color.usingColorSpace(.sRGB) ?? .white
            return SIMD3(c.redComponent, c.greenComponent, c.blueComponent)
        }
        let zenith = rgb(top), haze = rgb(horizon), earth = rgb(ground)
        let cloudWhite = SIMD3(0.98, 0.97, 0.94) * (1 - 0.77 * night)
        let cloudGray = SIMD3(0.65, 0.68, 0.71) * (1 - 0.80 * night)
        let azimuths = (0..<width).map { Double($0) * 2 * .pi / Double(width) }
        let cloudy = skyStyle == "scattered" || skyStyle == "overcast"
        let overcast = skyStyle == "overcast"
        var bytes = [UInt8](repeating: 255, count: width * height * 4)
        for row in 0..<height {
            let altitude = .pi * (0.5 - Double(row) / Double(height))
            let rise = max(0, sin(altitude))
            let sky = haze + (zenith - haze) * pow(rise, 0.44)
            let below = min(1, max(0, -altitude * 9))
            for column in 0..<width {
                var color = altitude < 0 ? haze + (earth - haze) * below : sky
                if cloudy && altitude > 0 {
                    let angle = azimuths[column]
                    let distance = 1 / (rise + 0.18)
                    let x = cos(angle) * cos(altitude) * distance
                    let y = sin(angle) * cos(altitude) * distance
                    let cloud = skyNoise(x, y)
                    let amount = skySmooth((cloud - (overcast ? 0.20 : 0.49)) / (overcast ? 0.35 : 0.23))
                    let opacity = amount * min(1, rise * 9) * (overcast ? 0.96 : 0.90)
                    let lit = cloudGray + (cloudWhite - cloudGray) * skySmooth((cloud - 0.45) / 0.30)
                    color += (lit - color) * opacity
                }
                let index = (row * width + column) * 4
                for channel in 0..<3 { bytes[index + channel] = UInt8(max(0, min(255, color[channel] * 255))) }
            }
        }
        guard let provider = CGDataProvider(data: Data(bytes) as CFData) else { return nil }
        return CGImage(width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: width * 4,
                       space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue),
                       provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
    }

    private func skySmooth(_ value: Double) -> Double {
        let t = min(1, max(0, value))
        return t * t * (3 - 2 * t)
    }

    private func skyNoise(_ x: Double, _ y: Double) -> Double {
        func hash(_ x: Int, _ y: Int) -> Double {
            var v = UInt64(bitPattern: Int64(x &* 374_761_393 ^ y &* 668_265_263))
            v = (v ^ (v >> 13)) &* 1_274_126_177
            return Double((v ^ (v >> 16)) & 65535) / 65535
        }
        func smoothNoise(_ x: Double, _ y: Double) -> Double {
            let i = Int(floor(x)), j = Int(floor(y))
            let u = skySmooth(x - Double(i)), v = skySmooth(y - Double(j))
            let low = hash(i, j) * (1 - u) + hash(i + 1, j) * u
            let high = hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u
            return low * (1 - v) + high * v
        }
        return 0.57 * smoothNoise(x * 1.8 + 14, y * 1.8 - 7)
             + 0.25 * smoothNoise(x * 4.1 + 5.8, y * 4.1 + 2.1)
             + 0.12 * smoothNoise(x * 9.4, y * 9.4)
             + 0.06 * smoothNoise(x * 21, y * 21)
    }
}

@MainActor
enum SceneSky {
    private static let mesh: MeshResource? = {
        let columns = 64, rows = 32
        var m = MeshData()
        for row in 0...rows {
            let v = Double(row) / Double(rows)
            let alt = (v - 0.5) * .pi
            for column in 0...columns {
                let u = Double(column) / Double(columns)
                let lon = u * 2 * .pi
                let normal = SIMD3<Float>(Float(cos(alt) * sin(lon)), Float(sin(alt)), Float(-cos(alt) * cos(lon)))
                m.positions.append(normal * 1800)
                m.normals.append(-normal)
                m.uvs.append([Float(u), Float(v)])
            }
        }
        for row in 0..<rows {
            for column in 0..<columns {
                let a = UInt32(row * (columns + 1) + column), b = a + 1
                let c = a + UInt32(columns + 1), d = c + 1
                m.indices += [a, b, c, b, d, c]
            }
        }
        return m.resource()
    }()

    static func dome(_ state: LightingState) -> ModelEntity? {
        guard let mesh, let image = state.skyImage(),
              let texture = try? TextureResource(image: image, options: .init(semantic: .color)) else { return nil }
        var material = UnlitMaterial()
        material.color = .init(texture: .init(texture))
        material.faceCulling = .none
        return ModelEntity(mesh: mesh, materials: [material])
    }
}
