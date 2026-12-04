import AppKit
import GroundworkCore
import ImageIO
import RealityKit
import SwiftUI
import UniformTypeIdentifiers

struct ModelImportSheet: View {
    let project: Project
    let model: EditorModel
    let edit: (String, (inout Project) -> Void) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var loading = false
    @State private var error = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Import 3D Model").font(.title2.bold())
            Text("Choose a USDZ model. Groundwork embeds the model and its textures in this design and adds it to the Objects library.").fixedSize(horizontal: false, vertical: true)
            if loading { ProgressView("Reading model…") }
            if !error.isEmpty { Text(error).foregroundStyle(.red) }
            HStack {
                Spacer()
                Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction).disabled(loading)
                Button("Choose USDZ…", action: choose).keyboardShortcut(.defaultAction).disabled(loading)
            }
        }
        .padding(20)
        .frame(width: 470)
    }

    private func choose() {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.usdz]
        guard panel.runModal() == .OK, let url = panel.url else { return }
        loading = true
        error = ""
        Task { @MainActor in
            defer { loading = false }
            do {
                let bytes = try Data(contentsOf: url)
                guard !bytes.isEmpty else { throw ToolError("The model file is empty.") }
                let scene = try await Entity(contentsOf: url)
                let extent = scene.visualBounds(relativeTo: nil).extents
                guard extent.x.isFinite, extent.y.isFinite, extent.z.isFinite, max(extent.x, extent.y, extent.z) > 0.0001 else {
                    throw ToolError("The USDZ file has no visible geometry.")
                }
                let asset = ImportedModel(name: url.deletingPathExtension().lastPathComponent, usdz: bytes,
                                          size: [Double(extent.x), Double(extent.y), Double(extent.z)])
                edit("Import 3D Model") { $0.importedModels = ($0.importedModels ?? [:]).merging([asset.id: asset]) { _, new in new } }
                model.tool = .item(asset.id)
                if model.viewMode == .scene { model.viewMode = .split }
                dismiss()
            } catch { self.error = error.localizedDescription }
        }
    }
}

struct MaterialImportSheet: View {
    let units: Units
    let edit: (String, (inout Project) -> Void) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var color: CGImage?
    @State private var normal: CGImage?
    @State private var roughness: CGImage?
    @State private var name = ""
    @State private var tile = 1.0
    @State private var error = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Import Surface Material").font(.title2.bold())
            Text("Add a repeating surface texture. Imported materials appear in the material picker.").foregroundStyle(.secondary)
            HStack {
                Button("Color Image…") { chooseMap(.color) }
                Button("Normal Map…") { chooseMap(.normal) }
                Button("Roughness Map…") { chooseMap(.roughness) }
            }
            HStack(spacing: 12) {
                preview(color, "Color")
                preview(normal, "Normal")
                preview(roughness, "Roughness")
            }
            Form {
                TextField("Material name", text: $name)
                LengthField(label: "Repeats every", value: tile, units: units) { tile = min(100, max(0.01, $0)) }
            }.formStyle(.grouped)
            if !error.isEmpty { Text(error).foregroundStyle(.red) }
            HStack {
                Spacer()
                Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
                Button("Import", action: save).keyboardShortcut(.defaultAction)
                    .disabled(color == nil || name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }
        .padding(20)
        .frame(width: 455)
    }

    private enum Map { case color, normal, roughness }

    @ViewBuilder private func preview(_ img: CGImage?, _ title: String) -> some View {
        VStack {
            if let img {
                Image(decorative: img, scale: 1).resizable().scaledToFit().frame(width: 100, height: 64)
            } else {
                RoundedRectangle(cornerRadius: 4).fill(.quaternary).frame(width: 100, height: 64)
            }
            Text(title).font(.caption).foregroundStyle(.secondary)
        }
    }

    private func chooseMap(_ map: Map) {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.image]
        guard panel.runModal() == .OK, let url = panel.url else { return }
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: 2048
              ] as CFDictionary) else {
            error = "Groundwork couldn’t read that map."
            return
        }
        error = ""
        switch map {
        case .color:
            color = image
            if name.isEmpty { name = url.deletingPathExtension().lastPathComponent }
        case .normal: normal = image
        case .roughness: roughness = image
        }
    }

    private func save() {
        func png(_ image: CGImage?) -> Data? {
            image.flatMap { NSBitmapImageRep(cgImage: $0).representation(using: .png, properties: [:]) }
        }
        guard let color, let bytes = png(color) else { error = "Couldn’t encode the color map."; return }
        var pixels: [UInt8] = [0, 0, 0, 255]
        if let ctx = CGContext(data: &pixels, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4,
                               space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) {
            ctx.interpolationQuality = .high
            ctx.draw(color, in: CGRect(x: 0, y: 0, width: 1, height: 1))
        }
        let swatch = String(format: "#%02x%02x%02x", pixels[0], pixels[1], pixels[2])
        let asset = ImportedMaterial(name: name.trimmingCharacters(in: .whitespacesAndNewlines), albedo: bytes,
                                     normal: png(normal), roughness: png(roughness), tileSize: tile, swatch: swatch)
        edit("Import Surface Material") { $0.importedMaterials = ($0.importedMaterials ?? [:]).merging([asset.id: asset]) { _, new in new } }
        dismiss()
    }
}
