// Distance fog for the live 3D view. RealityKit has no fog, so this is a post-process: a Metal
// compute kernel reads the depth buffer, works out each pixel's distance from the camera and
// blends toward the horizon color (exponential-squared, like the web app). The sky is left
// alone. Offscreen renders (photos, video, Claude's render_3d) don't get fog: RealityKit's
// offscreen renderer doesn't expose depth.

import AppKit
import Metal
import RealityKit
import simd

/// Thread-safe: RealityKit may call `process` on its render thread.
final class LiveFog: @unchecked Sendable {
    struct Params {
        var invProjection: simd_float4x4
        var color: SIMD4<Float>
        var density: Float
        var pad: SIMD3<Float> = .zero
    }

    /// Fog color as linear and as sRGB-encoded values; which one is used depends on the
    /// target texture's format.
    private var colorLinear = SIMD4<Float>(0.7, 0.8, 0.9, 1)
    private var colorEncoded = SIMD4<Float>(0.86, 0.91, 0.95, 1)
    private var density: Float = 0
    private var pipelines: [Bool: MTLComputePipelineState] = [:]
    private var failed = false
    private let lock = NSLock()

    static let source = """
    #include <metal_stdlib>
    using namespace metal;
    struct Params { float4x4 invProjection; float4 color; float density; float3 pad; };

    static float4 applyFog(float4 c, float d, uint2 gid, uint2 size, constant Params& p) {
        // The cleared depth (sky) is 0 with reversed depth and 1 without; leave it alone.
        if (d <= 0.0 || d >= 1.0) return c;
        float2 uv = (float2(gid) + 0.5) / float2(size);
        float4 v = p.invProjection * float4(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, d, 1.0);
        float dist = length(v.xyz / v.w);
        float x = p.density * dist;
        float f = 1.0 - exp(-x * x);
        return float4(mix(c.rgb, p.color.rgb, f), c.a);
    }

    kernel void fogDepth(texture2d<float, access::read> src [[texture(0)]],
                         depth2d<float, access::read> depth [[texture(1)]],
                         texture2d<float, access::write> dst [[texture(2)]],
                         constant Params& p [[buffer(0)]],
                         uint2 gid [[thread_position_in_grid]]) {
        uint2 size = uint2(dst.get_width(), dst.get_height());
        if (gid.x >= size.x || gid.y >= size.y) return;
        uint2 dg = min(uint2(float2(gid) * float2(depth.get_width(), depth.get_height()) / float2(size)),
                       uint2(depth.get_width() - 1, depth.get_height() - 1));
        dst.write(applyFog(src.read(gid), depth.read(dg), gid, size, p), gid);
    }

    kernel void fogFloat(texture2d<float, access::read> src [[texture(0)]],
                         texture2d<float, access::read> depth [[texture(1)]],
                         texture2d<float, access::write> dst [[texture(2)]],
                         constant Params& p [[buffer(0)]],
                         uint2 gid [[thread_position_in_grid]]) {
        uint2 size = uint2(dst.get_width(), dst.get_height());
        if (gid.x >= size.x || gid.y >= size.y) return;
        uint2 dg = min(uint2(float2(gid) * float2(depth.get_width(), depth.get_height()) / float2(size)),
                       uint2(depth.get_width() - 1, depth.get_height() - 1));
        dst.write(applyFog(src.read(gid), depth.read(dg).r, gid, size, p), gid);
    }
    """

    /// Fog per meter (see `ProjectEnvironment.fogDensity`) and the horizon color it fades to.
    func configure(density perMeter: Double, horizon: NSColor) {
        let c = horizon.usingColorSpace(.sRGB) ?? horizon
        let e = SIMD3<Float>(Float(c.redComponent), Float(c.greenComponent), Float(c.blueComponent))
        func lin(_ x: Float) -> Float { x <= 0.04045 ? x / 12.92 : powf((x + 0.055) / 1.055, 2.4) }
        lock.lock(); defer { lock.unlock() }
        density = Float(max(0, perMeter))
        colorEncoded = SIMD4(e, 1)
        colorLinear = SIMD4(lin(e.x), lin(e.y), lin(e.z), 1)
    }

    var isActive: Bool {
        lock.lock(); defer { lock.unlock() }
        return density > 0 && !failed
    }

    private func pipeline(_ device: MTLDevice, depthFormat: Bool) -> MTLComputePipelineState? {
        lock.lock(); defer { lock.unlock() }
        if let p = pipelines[depthFormat] { return p }
        guard !failed else { return nil }
        do {
            let lib = try device.makeLibrary(source: Self.source, options: nil)
            guard let fn = lib.makeFunction(name: depthFormat ? "fogDepth" : "fogFloat") else { failed = true; return nil }
            let p = try device.makeComputePipelineState(function: fn)
            pipelines[depthFormat] = p
            return p
        } catch {
            failed = true
            NSLog("Groundwork: fog shader failed to compile: \(error)")
            return nil
        }
    }

    /// Runs as ARView's post-process. It must always write the target, fog or not.
    func process(_ ctx: ARView.PostProcessContext) {
        let depthFmt = ctx.sourceDepthTexture.pixelFormat
        let isDepth = [.depth32Float, .depth16Unorm, .depth32Float_stencil8, .depth24Unorm_stencil8].contains(depthFmt)
        guard isActive, let pipe = pipeline(ctx.device, depthFormat: isDepth), let enc = ctx.commandBuffer.makeComputeCommandEncoder() else {
            Self.copy(ctx)
            return
        }
        // Writes to an sRGB or float target are linear; plain 8- and 10-bit targets take
        // encoded values.
        let encodedTargets: Set<MTLPixelFormat> = [.bgra8Unorm, .rgba8Unorm, .bgr10a2Unorm, .rgb10a2Unorm]
        lock.lock()
        var params = Params(invProjection: ctx.projection.inverse,
                            color: encodedTargets.contains(ctx.targetColorTexture.pixelFormat) ? colorEncoded : colorLinear,
                            density: density)
        lock.unlock()
        enc.setComputePipelineState(pipe)
        enc.setTexture(ctx.sourceColorTexture, index: 0)
        enc.setTexture(ctx.sourceDepthTexture, index: 1)
        enc.setTexture(ctx.targetColorTexture, index: 2)
        enc.setBytes(&params, length: MemoryLayout<Params>.stride, index: 0)
        let w = 16, h = 16
        let groups = MTLSize(width: (ctx.targetColorTexture.width + w - 1) / w, height: (ctx.targetColorTexture.height + h - 1) / h, depth: 1)
        enc.dispatchThreadgroups(groups, threadsPerThreadgroup: MTLSize(width: w, height: h, depth: 1))
        enc.endEncoding()
    }

    private static func copy(_ ctx: ARView.PostProcessContext) {
        guard let blit = ctx.commandBuffer.makeBlitCommandEncoder() else { return }
        blit.copy(from: ctx.sourceColorTexture, to: ctx.targetColorTexture)
        blit.endEncoding()
    }
}
