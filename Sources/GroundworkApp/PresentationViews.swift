// Presentation: saved views, high-resolution photos with effects, and the video storyboard.

import AppKit
import CoreImage
import CoreImage.CIFilterBuiltins
import GroundworkCore
import SwiftUI
import UniformTypeIdentifiers

extension OrbitCamera {
    var positionArray: [Double] { [Double(eye.x), Double(eye.y), Double(eye.z)] }
    var targetArray: [Double] { [Double(target.x), Double(target.y), Double(target.z)] }
    func go(_ position: [Double], _ target: [Double], fov: Double) {
        guard position.count == 3, target.count == 3 else { return }
        if mode == .walk { setMode(.orbit) }
        animate(to: SIMD3(position.map(Float.init)), target: SIMD3(target.map(Float.init)), fov: Float(fov))
    }
}

/// Toolbar menu: saved views, photos, video.
struct PresentMenu: View {
    let project: Project
    let model: EditorModel
    let edit: (String, (inout Project) -> Void) -> Void
    @Binding var showPhoto: Bool
    @Binding var showVideo: Bool
    @Binding var showAR: Bool

    var body: some View {
        Menu {
            Button("Save Current View…") { saveView() }
            if !project.savedCameras.isEmpty {
                Section("Saved Views") {
                    ForEach(project.savedCameras) { c in
                        Button(c.name) {
                            model.viewMode = model.viewMode == .plan ? .split : model.viewMode
                            model.camera.go(c.position, c.target, fov: c.fov)
                        }
                    }
                }
                Menu("Delete View") {
                    ForEach(project.savedCameras) { c in
                        Button(c.name) { edit("Delete View") { $0.savedCameras.removeAll { $0.id == c.id } } }
                    }
                }
            }
            Divider()
            Button("Take Photo…") { showPhoto = true }
            Button("Video Storyboard…") { showVideo = true }
            Button("View in AR…") { showAR = true }
        } label: {
            Label("Present", systemImage: "camera")
        }
        .help("Saved views, photos, video and AR")
    }

    private func saveView() {
        let alert = NSAlert()
        alert.messageText = "Save Current View"
        alert.informativeText = "Name this camera view. You can return to it, use it in photos and video, and Claude can render it by name."
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 260, height: 24))
        field.stringValue = "View \(project.savedCameras.count + 1)"
        alert.accessoryView = field
        alert.addButton(withTitle: "Save")
        alert.addButton(withTitle: "Cancel")
        alert.window.initialFirstResponder = field
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        let name = field.stringValue.trimmingCharacters(in: .whitespaces)
        let cam = SavedCamera(id: uid("cam"), name: name.isEmpty ? "View" : name, position: model.camera.positionArray, target: model.camera.targetArray,
                              fov: Double(model.camera.fov), time: project.env.time)
        edit("Save View") { $0.savedCameras.append(cam) }
    }
}

// MARK: - Photos

enum PhotoEffect: String, CaseIterable, Identifiable {
    case none = "None", warm = "Warm", cool = "Cool", vivid = "Vivid", blackWhite = "Black & White", sketch = "Pencil Sketch", watercolor = "Watercolor"
    var id: String { rawValue }

    func apply(_ img: CGImage) -> CGImage {
        guard self != .none else { return img }
        let input = CIImage(cgImage: img)
        var out = input
        switch self {
        case .warm:
            let f = CIFilter.temperatureAndTint(); f.inputImage = input; f.neutral = CIVector(x: 6500, y: 0); f.targetNeutral = CIVector(x: 5200, y: 0); out = f.outputImage ?? input
        case .cool:
            let f = CIFilter.temperatureAndTint(); f.inputImage = input; f.neutral = CIVector(x: 6500, y: 0); f.targetNeutral = CIVector(x: 8000, y: 0); out = f.outputImage ?? input
        case .vivid:
            let f = CIFilter.colorControls(); f.inputImage = input; f.saturation = 1.35; f.contrast = 1.08; out = f.outputImage ?? input
        case .blackWhite:
            let f = CIFilter.photoEffectNoir(); f.inputImage = input; out = f.outputImage ?? input
        case .sketch:
            // Soft graphite shading plus fine edges, on warm paper.
            let mono = CIFilter.photoEffectMono(); mono.inputImage = input
            let shade = CIFilter.colorControls(); shade.inputImage = mono.outputImage; shade.brightness = 0.12; shade.contrast = 0.85
            let edges = CIFilter.edges(); edges.inputImage = mono.outputImage; edges.intensity = 9
            let inv = CIFilter.colorInvert(); inv.inputImage = edges.outputImage
            let lines = CIFilter.colorControls(); lines.inputImage = inv.outputImage; lines.saturation = 0; lines.contrast = 1.8
            let paper = CIImage(color: CIColor(red: 0.98, green: 0.96, blue: 0.92)).cropped(to: input.extent)
            let shaded = shade.outputImage?.applyingFilter("CIMultiplyCompositing", parameters: [kCIInputBackgroundImageKey: paper]) ?? paper
            out = lines.outputImage?.applyingFilter("CIMultiplyCompositing", parameters: [kCIInputBackgroundImageKey: shaded]) ?? shaded
        case .watercolor:
            // Smoothed color washes with soft edges and a light paper tone.
            let r = Float(max(img.width, img.height)) / 640
            let med = CIFilter.median(); med.inputImage = input
            let med2 = CIFilter.median(); med2.inputImage = med.outputImage
            let blur = CIFilter.gaussianBlur(); blur.inputImage = med2.outputImage?.clampedToExtent(); blur.radius = r * 0.45
            let c = CIFilter.colorControls(); c.inputImage = blur.outputImage?.cropped(to: input.extent); c.saturation = 1.08; c.brightness = 0.05; c.contrast = 0.92
            let bloom = CIFilter.bloom(); bloom.inputImage = c.outputImage; bloom.radius = r * 4; bloom.intensity = 0.35
            let paper = CIImage(color: CIColor(red: 1, green: 0.98, blue: 0.94)).cropped(to: input.extent)
            let washed = (bloom.outputImage?.cropped(to: input.extent) ?? input).applyingFilter("CIMultiplyCompositing", parameters: [kCIInputBackgroundImageKey: paper])
            // Soft painted outlines.
            let e = CIFilter.edges(); e.inputImage = med2.outputImage; e.intensity = 4
            let ei = CIFilter.colorInvert(); ei.inputImage = e.outputImage
            let el = CIFilter.colorControls(); el.inputImage = ei.outputImage; el.saturation = 0; el.brightness = 0.12
            out = el.outputImage?.applyingFilter("CIMultiplyCompositing", parameters: [kCIInputBackgroundImageKey: washed]) ?? washed
        case .none: break
        }
        return CIContext().createCGImage(out, from: input.extent) ?? img
    }
}

struct PhotoSheet: View {
    let project: Project
    let camera: OrbitCamera
    @Environment(\.dismiss) private var dismiss
    @State private var size = 1
    @State private var effect = PhotoEffect.none
    @State private var caption = ""
    @State private var time: Double = 15
    @State private var preview: NSImage?
    @State private var busy = false
    @State private var status = ""

    private let sizes: [(String, Int, Int)] = [("HD 1920 × 1080", 1920, 1080), ("4K 3840 × 2160", 3840, 2160), ("8K 7680 × 4320", 7680, 4320), ("Square 2048", 2048, 2048), ("Portrait 1600 × 2000", 1600, 2000)]

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Take Photo").font(.title2.bold())
            Text("Renders the current 3D view at high resolution.").foregroundStyle(.secondary)
            ZStack {
                RoundedRectangle(cornerRadius: 8).fill(Color.black.opacity(0.08))
                if let preview { Image(nsImage: preview).resizable().aspectRatio(contentMode: .fit).clipShape(RoundedRectangle(cornerRadius: 8)) }
                else if busy { ProgressView() }
            }
            .frame(height: 260)
            Form {
                Picker("Size", selection: $size) { ForEach(sizes.indices, id: \.self) { Text(sizes[$0].0).tag($0) } }
                Picker("Effect", selection: $effect) { ForEach(PhotoEffect.allCases) { Text($0.rawValue).tag($0) } }
                VStack(alignment: .leading) {
                    Text("Time of day: \(timeLabel(time))")
                    Slider(value: $time, in: 5...23, step: 0.25)
                }
                TextField("Caption (optional)", text: $caption)
            }
            .formStyle(.grouped)
            HStack {
                Text(status).foregroundStyle(.secondary).font(.callout)
                Spacer()
                Button("Preview") { Task { await render(preview: true) } }.disabled(busy)
                Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
                Button("Save Photo…") { Task { await render(preview: false) } }.keyboardShortcut(.defaultAction).disabled(busy)
            }
        }
        .padding(20)
        .frame(width: 560)
        .onAppear { time = project.env.time; Task { await render(preview: true) } }
    }

    private func timeLabel(_ h: Double) -> String {
        let hr = Int(h), m = Int((h - Double(hr)) * 60)
        return String(format: "%d:%02d %@", hr % 12 == 0 ? 12 : hr % 12, m, hr < 12 ? "am" : "pm")
    }

    private func render(preview isPreview: Bool) async {
        busy = true
        defer { busy = false }
        var p = project
        p.env.time = time
        let (w, h) = (sizes[size].1, sizes[size].2)
        let scale = isPreview ? min(1, 900.0 / Double(max(w, h))) : 1
        let sz = CGSize(width: (Double(w) * scale).rounded(), height: (Double(h) * scale).rounded())
        status = isPreview ? "Rendering preview…" : "Rendering \(w) × \(h)…"
        do {
            let scene = try await OffscreenScene(p, size: sz)
            scene.setCamera(camera.renderCamera)
            var img = effect.apply(try await scene.render(settle: 4))
            if !caption.isEmpty { img = captioned(img, caption) }
            let ns = NSImage(cgImage: img, size: sz)
            if isPreview { preview = ns; status = ""; return }
            let panel = NSSavePanel()
            panel.nameFieldStringValue = "\(project.name).jpg"
            panel.allowedContentTypes = [.jpeg, .png]
            guard panel.runModal() == .OK, let url = panel.url else { status = ""; return }
            let data = url.pathExtension.lowercased() == "png" ? Renderers.png(ns) : Renderers.jpeg(ns, quality: 0.92)
            try data?.write(to: url)
            status = "Saved \(url.lastPathComponent)"
            dismiss()
        } catch {
            status = error.localizedDescription
        }
    }

    private func captioned(_ img: CGImage, _ text: String) -> CGImage {
        let w = img.width, h = img.height
        guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return img }
        ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)
        let s = CGFloat(h) / 1080
        let bar = CGRect(x: 0, y: 0, width: CGFloat(w), height: 90 * s)
        NSColor.black.withAlphaComponent(0.55).setFill()
        bar.fill()
        let a = NSAttributedString(string: text, attributes: [.font: NSFont.systemFont(ofSize: 38 * s, weight: .semibold), .foregroundColor: NSColor.white])
        a.draw(at: CGPoint(x: 40 * s, y: (90 * s - a.size().height) / 2))
        NSGraphicsContext.restoreGraphicsState()
        return ctx.makeImage() ?? img
    }
}

// MARK: - Video

struct VideoSheet: View {
    let project: Project
    let camera: OrbitCamera
    let edit: (String, (inout Project) -> Void) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var rendering = false
    @State private var progress = 0.0
    @State private var status = ""
    @State private var cancel = false
    @State private var previewing = false

    private var sb: Storyboard { project.storyboardModel }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("Video Storyboard").font(.title2.bold())
                Spacer()
                Text(String(format: "%.0f s", sb.duration)).foregroundStyle(.secondary).monospacedDigit()
            }
            Text("Add views in order. The camera holds at each view, then moves to the next.").foregroundStyle(.secondary)
            List {
                ForEach(Array(sb.keys.enumerated()), id: \.element.id) { i, k in keyRow(i, k) }
                    .onMove { from, to in update("Reorder") { $0.keys.move(fromOffsets: from, toOffset: to) } }
            }
            .frame(minHeight: 240)
            HStack {
                Button { addKey() } label: { Label("Add Current View", systemImage: "plus") }
                Menu("Add Saved View") {
                    ForEach(project.savedCameras) { c in Button(c.name) { addKey(c.position, c.target, c.fov, time: c.time) } }
                }
                .disabled(project.savedCameras.isEmpty)
                .fixedSize()
                Spacer()
            }
            Form {
                Picker("Resolution", selection: Binding(get: { sb.resolution }, set: { v in update("Video Resolution") { $0.resolution = v } })) {
                    Text("720p").tag("720p"); Text("1080p").tag("1080p"); Text("1440p").tag("1440p")
                }
                Picker("Frame rate", selection: Binding(get: { sb.fps }, set: { v in update("Video Frame Rate") { $0.fps = v } })) {
                    Text("24 fps").tag(24); Text("30 fps").tag(30); Text("60 fps").tag(60)
                }
                CommitTextField(label: "Title", value: sb.titleText ?? "") { v in update("Video Title") { $0.titleText = v.isEmpty ? nil : v } }
                HStack {
                    Text(sb.musicName.map { "Music: \($0)" } ?? "No music")
                    Spacer()
                    if sb.music != nil { Button("Remove") { update("Remove Music") { $0.music = nil; $0.musicName = nil } } }
                    Button("Choose Music…") { chooseMusic() }
                }
            }
            .formStyle(.grouped)
            .frame(height: 210)
            if rendering { ProgressView(value: progress) { Text(status).font(.callout) } }
            HStack {
                if !rendering { Text(status).font(.callout).foregroundStyle(.secondary) }
                Spacer()
                Button(previewing ? "Stop Preview" : "Preview") { preview() }.disabled(sb.keys.isEmpty || rendering)
                if rendering { Button("Cancel Render") { cancel = true } }
                Button("Done") { dismiss() }.keyboardShortcut(.cancelAction).disabled(rendering)
                Button("Render MP4…") { renderVideo() }.keyboardShortcut(.defaultAction).disabled(sb.keys.isEmpty || rendering)
            }
        }
        .padding(20)
        .frame(width: 640, height: 720)
    }

    private func keyRow(_ i: Int, _ k: VideoKey) -> some View {
        HStack(spacing: 10) {
            thumb(k).frame(width: 96, height: 54).clipShape(RoundedRectangle(cornerRadius: 4))
            VStack(alignment: .leading, spacing: 4) {
                HStack {
                    Text("View \(i + 1)").bold()
                    Spacer()
                    Button { camera.go(k.position, k.target, fov: k.fov) } label: { Image(systemName: "eye") }.buttonStyle(.borderless).help("Show this view")
                    Button(role: .destructive) { update("Remove View") { $0.keys.removeAll { $0.id == k.id } } } label: { Image(systemName: "trash") }.buttonStyle(.borderless)
                }
                HStack {
                    Stepper("Hold \(Int(k.hold)) s", value: Binding(get: { k.hold }, set: { v in update("Hold") { sb in if let j = sb.keys.firstIndex(where: { $0.id == k.id }) { sb.keys[j].hold = max(0, v) } } }), in: 0...20)
                    if i < sb.keys.count - 1 {
                        Stepper("Move \(Int(k.duration)) s", value: Binding(get: { k.duration }, set: { v in update("Move") { sb in if let j = sb.keys.firstIndex(where: { $0.id == k.id }) { sb.keys[j].duration = max(1, v) } } }), in: 1...30)
                        Picker("", selection: Binding(get: { k.transition }, set: { v in update("Transition") { sb in if let j = sb.keys.firstIndex(where: { $0.id == k.id }) { sb.keys[j].transition = v } } })) {
                            Text("Smooth").tag("smooth"); Text("Linear").tag("linear"); Text("Fade").tag("fade"); Text("Cut").tag("cut")
                        }
                        .labelsHidden().frame(width: 90)
                    }
                }
                .font(.callout)
                CommitTextField(label: "Caption", value: k.text ?? "") { v in update("Caption") { sb in if let j = sb.keys.firstIndex(where: { $0.id == k.id }) { sb.keys[j].text = v.isEmpty ? nil : v } } }
                    .font(.callout)
            }
        }
        .padding(.vertical, 4)
    }

    @ViewBuilder private func thumb(_ k: VideoKey) -> some View {
        if let t = k.thumb, let comma = t.firstIndex(of: ","), let data = Data(base64Encoded: String(t[t.index(after: comma)...])), let img = NSImage(data: data) {
            Image(nsImage: img).resizable().aspectRatio(contentMode: .fill)
        } else {
            RoundedRectangle(cornerRadius: 4).fill(Color.secondary.opacity(0.2))
        }
    }

    private func update(_ name: String, _ change: @escaping (inout Storyboard) -> Void) {
        edit(name) { p in var s = p.storyboardModel; change(&s); p.storyboardModel = s }
    }

    private func addKey(_ position: [Double]? = nil, _ target: [Double]? = nil, _ fov: Double? = nil, time: Double? = nil) {
        let pos = position ?? camera.positionArray, tgt = target ?? camera.targetArray, f = fov ?? Double(camera.fov)
        var key = VideoKey(id: uid("vk"), position: pos, target: tgt, fov: f, time: time)
        let p = project
        Task {
            // A small thumbnail for the list.
            if let scene = try? await OffscreenScene(p, size: CGSize(width: 320, height: 180)) {
                scene.setCamera(Renderers.Camera(eye: SIMD3(pos.map(Float.init)), target: SIMD3(tgt.map(Float.init)), fov: Float(f)))
                if let img = try? await scene.render(settle: 3), let jpg = Renderers.jpeg(NSImage(cgImage: img, size: CGSize(width: 320, height: 180)), quality: 0.7) {
                    key.thumb = "data:image/jpeg;base64," + jpg.base64EncodedString()
                }
            }
            let k = key
            update("Add View") { $0.keys.append(k) }
        }
    }

    private func chooseMusic() {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.mp3, .mpeg4Audio, .wav, .aiff]
        guard panel.runModal() == .OK, let url = panel.url, let data = try? Data(contentsOf: url) else { return }
        let mime = url.pathExtension.lowercased() == "mp3" ? "audio/mpeg" : url.pathExtension.lowercased() == "wav" ? "audio/wav" : "audio/mp4"
        update("Add Music") { $0.music = "data:\(mime);base64," + data.base64EncodedString(); $0.musicName = url.lastPathComponent }
    }

    /// Plays the storyboard on the live camera in real time.
    private func preview() {
        if previewing { previewing = false; return }
        previewing = true
        let s = sb
        let start = Date()
        Timer.scheduledTimer(withTimeInterval: 1.0 / 60, repeats: true) { timer in
            MainActor.assumeIsolated {
                let t = Date().timeIntervalSince(start)
                guard previewing, t <= s.duration, let fr = s.frame(at: t) else { timer.invalidate(); previewing = false; return }
                camera.set(eye: SIMD3(fr.position.map(Float.init)), target: SIMD3(fr.target.map(Float.init)), fov: Float(fr.fov))
            }
        }
    }

    private func renderVideo() {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = "\(project.name) tour.mp4"
        panel.allowedContentTypes = [.mpeg4Movie]
        guard panel.runModal() == .OK, let url = panel.url else { return }
        rendering = true
        cancel = false
        let p = project
        let started = Date()
        Task {
            do {
                try await VideoExport.render(p, to: url, progress: { pr in progress = pr.fraction; status = pr.message }, cancelled: { cancel })
                status = String(format: "Saved %@ (%.0f s to render)", url.lastPathComponent, Date().timeIntervalSince(started))
            } catch is CancellationError {
                status = "Render cancelled."
            } catch {
                status = error.localizedDescription
            }
            rendering = false
        }
    }
}
