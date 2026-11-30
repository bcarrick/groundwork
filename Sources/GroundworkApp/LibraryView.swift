// The sidebar: drawing tools and the plant and object libraries.

import GroundworkCore
import SwiftUI

struct LibraryView: View {
    @Bindable var model: EditorModel
    var units: Units = .imperial
    @State private var search = ""
    @State private var section: Section = .draw

    enum Section: String, CaseIterable, Identifiable {
        case draw = "Draw", plants = "Plants", objects = "Objects"
        var id: String { rawValue }
    }

    var body: some View {
        VStack(spacing: 8) {
            Picker("Library", selection: $section) {
                ForEach(Section.allCases) { Text($0.rawValue).tag($0) }
            }
            .pickerStyle(.segmented)
            .labelsHidden()
            .padding(.horizontal, 10)
            .padding(.top, 8)

            if section != .draw {
                TextField(section == .plants ? "Search 403 plants" : "Search 220 objects", text: $search)
                    .textFieldStyle(.roundedBorder)
                    .padding(.horizontal, 10)
            }

            List {
                switch section {
                case .draw: drawTools
                case .plants: plantList
                case .objects: objectList
                }
            }
            .listStyle(.sidebar)
        }
    }

    @ViewBuilder private var drawTools: some View {
        SwiftUI.Section("Select") {
            toolRow("Select and move", "cursorarrow", .select)
        }
        SwiftUI.Section("Shapes (drag a rectangle)") {
            ForEach(ShapeKind.allCases) { k in toolRow(k.label, k.symbol, .rectangle(k)) }
        }
        SwiftUI.Section("Lines (click points)") {
            toolRow("Wall", "rectangle.split.1x2", .wall(.wall))
            toolRow("Retaining Wall", "square.stack.3d.down.right", .wall(.retaining))
            toolRow("Fence", "rectangle.split.3x1", .wall(.fence))
            toolRow("Hedge", "leaf.fill", .wall(.hedge))
        }
        SwiftUI.Section("Terrain") {
            ForEach(SculptMode.allCases) { m in toolRow(m.label, m.symbol, .sculpt(m)) }
            toolRow("Paint Ground Cover", "paintbrush", .paint)
            toolRow("Elevation Point", "mappin.and.ellipse", .terrainPoint)
            toolRow("Terrain Line", "point.topleft.down.to.point.bottomright.curvepath", .terrainLine)
        }
        SwiftUI.Section("Construction Markup") {
            toolRow("Utility Line", "point.3.connected.trianglepath.dotted", .markup(.line))
            if model.tool == .markup(.line) {
                Picker("Layer", selection: $model.markupLayer) {
                    Text("Electrical").tag("elec")
                    Text("Plumbing").tag("water")
                    Text("Gas").tag("gas")
                    Text("Irrigation").tag("irr")
                    Text("Notes").tag("notes")
                }
            }
            toolRow("Dimension", "ruler", .markup(.dimension))
            toolRow("Text", "textformat", .markup(.text))
            toolRow("Callout", "text.bubble", .markup(.callout))
            toolRow("Revision Cloud", "cloud", .markup(.cloud))
            toolRow("Arrow", "arrow.up.right", .markup(.arrow))
            toolRow("Rectangle", "rectangle", .markup(.rect))
            toolRow("Circle", "circle", .markup(.circle))
            toolRow("Cross-Section Line", "line.diagonal.arrow", .section)
        }
        if model.tool.isBrush {
            SwiftUI.Section("Brush") {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Size: \(LengthFormat.format(model.brushRadius * 2, units: units)) across").font(.caption)
                    Slider(value: $model.brushRadius, in: 0.3...8)
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text("Strength: \(Int(model.brushStrength * 100))%").font(.caption)
                    Slider(value: $model.brushStrength, in: 0.05...1)
                }
                if model.tool == .paint {
                    Picker("Paint", selection: $model.paintMaterial) {
                        Text("Erase paint").tag("__erase__")
                        ForEach(Catalog.shared.materials.filter { ["grass", "gravel", "mulch", "sand", "soil"].contains($0.category) }) { m in
                            Text(m.name).tag(m.id)
                        }
                    }
                }
            }
        }
    }

    private func toolRow(_ title: String, _ symbol: String, _ tool: Tool) -> some View {
        Button {
            model.tool = tool
        } label: {
            Label(title, systemImage: symbol)
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .padding(.vertical, 2)
        .listRowBackground(model.tool == tool ? Color.accentColor.opacity(0.2) : Color.clear)
    }

    private var plantList: some View {
        let q = search.lowercased()
        let matches = Catalog.shared.plants.filter { q.isEmpty || $0.common.lowercased().contains(q) || $0.botanical.lowercased().contains(q) || $0.category.contains(q) }
        return ForEach(matches.prefix(150)) { p in
            Button {
                model.tool = .plant(p.id)
            } label: {
                HStack {
                    Circle().fill(Color(nsColor: NSColor(hex: p.foliage))).frame(width: 14, height: 14)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(p.common)
                        Text(p.botanical).font(.caption).italic().foregroundStyle(.secondary)
                    }
                    Spacer()
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .listRowBackground(model.tool == .plant(p.id) ? Color.accentColor.opacity(0.2) : Color.clear)
        }
    }

    private var objectList: some View {
        let q = search.lowercased()
        let matches = Catalog.shared.items.filter { q.isEmpty || $0.name.lowercased().contains(q) || $0.category.contains(q) || ($0.tags ?? []).contains { $0.contains(q) } }
        return ForEach(matches.prefix(150)) { i in
            Button {
                model.tool = .item(i.id)
            } label: {
                HStack {
                    RoundedRectangle(cornerRadius: 3).fill(Color(nsColor: NSColor(hex: i.colorSlots?.first?.default ?? "#8a8f98"))).frame(width: 14, height: 14)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(i.name)
                        Text(i.subcategory ?? i.category).font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer()
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .listRowBackground(model.tool == .item(i.id) ? Color.accentColor.opacity(0.2) : Color.clear)
        }
    }
}
