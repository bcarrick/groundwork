// The inspector: properties of the selected object, or of the project when nothing is selected.

import GroundworkCore
import SwiftUI

struct InspectorView: View {
    let project: Project
    let model: EditorModel
    let edit: (String, (inout Project) -> Void) -> Void

    var body: some View {
        Form {
            if let id = model.selection, let obj = project.object(id: id) {
                ObjectInspector(obj: obj, units: project.units, layers: project.markupLayers) { name, change in
                    edit(name) { p in
                        if let i = p.index(of: id) { change(&p.objects[i]) }
                    }
                }
            } else {
                ProjectInspector(project: project, model: model, edit: edit)
            }
        }
        .formStyle(.grouped)
    }
}

// MARK: - Project

struct ProjectInspector: View {
    let project: Project
    var model: EditorModel?
    let edit: (String, (inout Project) -> Void) -> Void
    @State private var showLoadLot = false
    @State private var showPlotPlan = false
    @State private var showDXF = false

    /// Slope angle (degrees, the direction the ground rises along) to the downhill compass side.
    static func downhill(_ angle: Double) -> String {
        switch Int(((angle.truncatingRemainder(dividingBy: 360)) + 360).truncatingRemainder(dividingBy: 360)) {
        case 270: "north"
        case 0: "west"
        case 180: "east"
        default: "south"
        }
    }
    static func drop(_ s: TerrainSlope) -> Double {
        guard let a = s.points.first, let b = s.points.last else { return 0 }
        return abs(b.h - a.h)
    }
    static func setSlope(_ p: inout Project, downhill: String, drop: Double) {
        let angle: Double = ["south": 90, "north": 270, "west": 0, "east": 180][downhill] ?? 90
        let span = downhill == "north" || downhill == "south" ? p.site.depth : p.site.width
        p.terrain.slope = TerrainSlope(enabled: true, angle: angle, points: [SlopePoint(d: -span / 2, h: -drop / 2), SlopePoint(d: span / 2, h: drop / 2)])
    }

    var body: some View {
        Section("Project") {
            CommitTextField(label: "Name", value: project.name) { v in edit("Rename Project") { $0.name = v } }
            CommitTextField(label: "Client", value: project.info.client) { v in edit("Change Client") { $0.info.client = v } }
            CommitTextField(label: "Address", value: project.info.address) { v in edit("Change Address") { $0.info.address = v } }
            CommitTextField(label: "Designer", value: project.info.designer) { v in edit("Change Designer") { $0.info.designer = v } }
        }
        Section("Site") {
            Picker("Units", selection: Binding(get: { project.units }, set: { v in edit("Change Units") { $0.units = v } })) {
                Text("Feet & inches").tag(Units.imperial)
                Text("Meters").tag(Units.metric)
            }
            LengthField(label: "Width", value: project.site.width, units: project.units) { v in
                edit("Change Site Width") { p in let c = p.site.x + p.site.width / 2; p.site.width = max(3, v); p.site.x = c - p.site.width / 2 }
            }
            LengthField(label: "Depth", value: project.site.depth, units: project.units) { v in
                edit("Change Site Depth") { p in let c = p.site.y + p.site.depth / 2; p.site.depth = max(3, v); p.site.y = c - p.site.depth / 2 }
            }
            MaterialMenu(label: "Ground", ref: project.terrain.material) { r in edit("Change Ground") { $0.terrain.material = r } }
            Button("Load Lot from Address…") { showLoadLot = true }
                .sheet(isPresented: $showLoadLot) { LoadLotView(project: project, edit: edit) }
            Button("Import Plot Plan…") { showPlotPlan = true }
                .sheet(isPresented: $showPlotPlan) { PlotPlanSheet(project: project, model: model, edit: edit) }
            Button("Import DXF…") { showDXF = true }
                .sheet(isPresented: $showDXF) { DXFImportSheet(project: project, edit: edit) }
        }
        if let bg = project.background {
            Section("Background Image") {
                if let src = bg.source { LabeledContent("Source", value: src) }
                Toggle("Show in plan", isOn: Binding(get: { bg.visible }, set: { v in edit("Show Background") { $0.background?.visible = v } }))
                Toggle("Drape on 3D terrain", isOn: Binding(get: { bg.show3d }, set: { v in edit("Background in 3D") { $0.background?.show3d = v } }))
                VStack(alignment: .leading) {
                    Text("Opacity: \(Int(bg.opacity * 100))%")
                    Slider(value: Binding(get: { bg.opacity }, set: { v in edit("Background Opacity") { $0.background?.opacity = v } }), in: 0.1...1)
                }
                VStack(alignment: .leading) {
                    Text("Rotation: \(Int(bg.rotation))°")
                    Slider(value: Binding(get: { bg.rotation }, set: { v in edit("Rotate Background") { $0.background?.rotation = v } }), in: -180...180)
                }
                LabeledContent("Image width", value: LengthFormat.format(Double(NSImage(data: bg.imageData ?? Data())?.representations.first?.pixelsWide ?? 0) * bg.scale, units: project.units))
                Button("Calibrate Scale…") { model?.tool = .calibrate }
                    .help("Click two points on the plan whose real distance you know")
                                Button("Remove Background", role: .destructive) { edit("Remove Background") { $0.background = nil } }
            }
        }
        Section("Terrain") {
            let slope = project.terrain.slope
            Toggle("Overall slope", isOn: Binding(get: { slope.enabled }, set: { on in
                edit(on ? "Add Slope" : "Remove Slope") { p in
                    p.terrain.slope.enabled = on
                    if on, p.terrain.slope.points.count < 2 || p.terrain.slope.points.allSatisfy({ $0.h == 0 }) {
                        let span = p.site.depth
                        p.terrain.slope = TerrainSlope(enabled: true, angle: 90, points: [SlopePoint(d: -span / 2, h: -0.3), SlopePoint(d: span / 2, h: 0.3)])
                    }
                }
            }))
            if slope.enabled {
                Picker("Downhill", selection: Binding(get: { ProjectInspector.downhill(slope.angle) }, set: { dir in
                    edit("Change Slope Direction") { p in ProjectInspector.setSlope(&p, downhill: dir, drop: ProjectInspector.drop(p.terrain.slope)) }
                })) {
                    ForEach(["north", "south", "east", "west"], id: \.self) { Text($0.capitalized).tag($0) }
                }
                LengthField(label: "Drop across lot", value: ProjectInspector.drop(slope), units: project.units) { v in
                    edit("Change Slope") { p in ProjectInspector.setSlope(&p, downhill: ProjectInspector.downhill(p.terrain.slope.angle), drop: v) }
                }
            }
            HStack {
                Button("Clear Sculpting") { edit("Clear Sculpting") { $0.terrain.sculpt = nil } }
                    .disabled(project.terrain.sculpt == nil)
                Button("Clear Paint") { edit("Clear Paint") { $0.terrain.paint = [] } }
                    .disabled(project.terrain.paint.isEmpty)
            }
        }
        EnvironmentSection(env: project.env, edit: edit)
        Section {
            Text("Select an object in the plan to edit it.").foregroundStyle(.secondary)
        }
    }
}

/// Time of day, sun, season, surroundings, lights, fire and fog.
struct EnvironmentSection: View {
    let env: ProjectEnvironment
    let edit: (String, (inout Project) -> Void) -> Void

    private static let dateFormat: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()

    var body: some View {
        Section("Environment") {
            ReleaseSlider(label: { "Time: " + Self.clock($0) }, value: env.time, range: 0...24, step: 0.25) { v in
                edit("Change Time of Day") { $0.env.time = v }
            }
            Toggle("Real sun position", isOn: Binding(get: { env.realSun }, set: { v in edit("Real Sun") { $0.env.realSun = v } }))
                .help("Place the sun for the site's latitude and the date below instead of a typical summer day")
            if env.realSun {
                DatePicker("Date", selection: Binding(get: { Self.dateFormat.date(from: env.date) ?? Date() },
                                                      set: { d in edit("Change Date") { $0.env.date = Self.dateFormat.string(from: d) } }),
                           displayedComponents: .date)
            }
            Picker("Season", selection: Binding(get: { env.season }, set: { v in edit("Change Season") { $0.env.season = v } })) {
                ForEach(["spring", "summer", "fall", "winter"], id: \.self) { Text($0.capitalized).tag($0) }
            }
            Picker("Surroundings", selection: Binding(get: { env.surroundings }, set: { v in edit("Change Surroundings") { $0.env.surroundings = v } })) {
                ForEach(["suburban", "forest", "meadow", "mountains", "desert", "ocean", "none"], id: \.self) { Text($0.capitalized).tag($0) }
            }
            Picker("Landscape lights", selection: Binding(get: { env.lightsAuto ? "auto" : env.lightsOn ? "on" : "off" },
                                                          set: { v in edit("Landscape Lights") { $0.env.lightsAuto = v == "auto"; $0.env.lightsOn = v == "on" } })) {
                Text("Auto (on after dusk)").tag("auto")
                Text("On").tag("on")
                Text("Off").tag("off")
            }
            Toggle("Fire features lit", isOn: Binding(get: { env.fireOn }, set: { v in edit("Fire Features") { $0.env.fireOn = v } }))
            ReleaseSlider(label: { $0 < 0.005 ? "Fog: none" : "Fog: \(Int(($0 * 100).rounded()))%" }, value: env.fog, range: 0...1, step: 0.05) { v in
                edit("Change Fog") { $0.env.fog = v }
            }
            Text("Fog shows in the 3D view only, not in photos, video or other renders.")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
    }

    static func clock(_ h: Double) -> String {
        let total = Int((h * 60).rounded())
        let hh = (total / 60) % 24, mm = total % 60
        return String(format: "%d:%02d %@", hh % 12 == 0 ? 12 : hh % 12, mm, hh < 12 ? "AM" : "PM")
    }
}

/// A slider that edits a local copy while dragging and commits once on release, so a drag is
/// one undo step and one scene update.
struct ReleaseSlider: View {
    let label: (Double) -> String
    let value: Double
    let range: ClosedRange<Double>
    var step: Double = 0.01
    let commit: (Double) -> Void
    @State private var draft: Double?

    var body: some View {
        VStack(alignment: .leading) {
            Text(label(draft ?? value)).monospacedDigit()
            // Rounded here rather than with the slider's step, which would draw a tick per step.
            Slider(value: Binding(get: { draft ?? value }, set: { draft = step > 0 ? ($0 / step).rounded() * step : $0 }), in: range) { editing in
                if !editing, let d = draft {
                    draft = nil
                    if d != value { commit(d) }
                }
            }
        }
    }
}

// MARK: - Markup

struct MarkupInspector: View {
    let type: String
    let raw: JSONValue
    let units: Units
    let layers: [String: MarkupLayerInfo]
    let update: (String, (JSONValue) -> JSONValue) -> Void

    var body: some View {
        if type == "section" {
            Section("Section Line") {
                CommitTextField(label: "Label", value: raw["label"]?.stringValue ?? "A") { v in update("Rename Section") { $0.setting("label", .string(String(v.prefix(3)).uppercased())) } }
                LengthField(label: "View depth", value: raw["depth"]?.doubleValue ?? 4, units: units) { v in update("Change Section Depth") { $0.setting("depth", .number(max(0.3, v))) } }
                let pts = Markup.points(raw)
                if pts.count == 2 { LabeledContent("Length", value: LengthFormat.format(hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y), units: units)) }
                Text("Add a Cross Sections page in Construction Documents to show this profile.").font(.caption).foregroundStyle(.secondary)
            }
        } else {
            let kind = MarkupKind(rawValue: raw["kind"]?.stringValue ?? "") ?? .line
            Section(kind.label) {
                Picker("Layer", selection: Binding(get: { raw["layer"]?.stringValue ?? "" }, set: { v in update("Change Layer") { $0.setting("layer", .string(v)) } })) {
                    ForEach(layers.sorted { $0.value.name < $1.value.name }, id: \.key) { Text($0.value.name).tag($0.key) }
                }
                if [.text, .callout, .dimension, .symbol].contains(kind) {
                    CommitTextField(label: kind == .dimension ? "Text (blank = length)" : "Text", value: raw["text"]?.stringValue ?? "") { v in
                        update("Change Text") { $0.setting("text", v.isEmpty && kind == .dimension ? nil : .string(v)) }
                    }
                }
                if kind == .text || kind == .callout {
                    LengthField(label: "Text height", value: raw["fontSize"]?.doubleValue ?? 0.3, units: units) { v in update("Change Text Size") { $0.setting("fontSize", .number(max(0.05, v))) } }
                }
                if kind == .line {
                    CommitTextField(label: "Line label", value: raw["lineLabel"]?.stringValue ?? "") { v in update("Change Line Label") { $0.setting("lineLabel", v.isEmpty ? nil : .string(v)) } }
                }
                let pts = Markup.points(raw)
                if kind == .line || kind == .dimension || kind == .arrow, pts.count >= 2 {
                    LabeledContent("Length", value: LengthFormat.format(zip(pts, pts.dropFirst()).reduce(0) { $0 + hypot($1.1.x - $1.0.x, $1.1.y - $1.0.y) }, units: units))
                }
            }
        }
    }
}

// MARK: - Objects

struct ObjectInspector: View {
    let obj: DesignObject
    let units: Units
    var layers: [String: MarkupLayerInfo] = [:]
    let update: (String, (inout DesignObject) -> Void) -> Void

    var body: some View {
        if case .other(let type, let raw) = obj, type == "markup" || type == "section" {
            MarkupInspector(type: type, raw: raw, units: units, layers: layers) { name, change in
                update(name) { o in if case .other(let t, let r) = o { o = .other(type: t, raw: change(r)) } }
            }
        } else {
            standard
        }
    }

    @ViewBuilder private var standard: some View {
        Section(obj.typeLabel) {
            CommitTextField(label: "Name", value: obj.name ?? "") { v in update("Rename") { o in o = o.renamed(v.isEmpty ? nil : v) } }
        }
        switch obj {
        case .house(let h): house(h)
        case .hardscape(let h): hardscape(h)
        case .deck(let d): deck(d)
        case .planter(let p): planter(p)
        case .custom(let c): custom(c)
        case .pergola(let g): pergola(g)
        case .wall(let w): wall(w)
        case .stairs(let s): stairs(s)
        case .kitchen(let k): kitchen(k)
        case .plant(let p): plant(p)
        case .item(let i): item(i)
        case .terrainPoint(let t):
            Section("Elevation Point") {
                len("Elevation", t.elevation) { v in { if case .terrainPoint(var x) = $0 { x.elevation = v; $0 = .terrainPoint(x) } } }
                len("Blend radius", t.radius) { v in { if case .terrainPoint(var x) = $0 { x.radius = max(0.5, v); $0 = .terrainPoint(x) } } }
                Text("The ground rises or falls to this height at the point and blends back over the radius.").font(.caption).foregroundStyle(.secondary)
            }
        case .terrainLine(let t):
            Section("Terrain Line") {
                len("Elevation", t.elevation) { v in { if case .terrainLine(var x) = $0 { x.elevation = v; $0 = .terrainLine(x) } } }
                len("Blend radius", t.radius) { v in { if case .terrainLine(var x) = $0 { x.radius = max(0.5, v); $0 = .terrainLine(x) } } }
                Toggle("Closed loop", isOn: Binding(get: { t.closed }, set: { v in update("Change Closed") { if case .terrainLine(var x) = $0 { x.closed = v; $0 = .terrainLine(x) } } }))
                LabeledContent("Length", value: LengthFormat.format(PathMath.length(t.points, closed: t.closed), units: units))
            }
        default:
            Section { Text("Editing for this object type comes in a later version. It's kept unchanged when you save.").foregroundStyle(.secondary) }
        }
    }

    private func len(_ label: String, _ v: Double, _ apply: @escaping (Double) -> (inout DesignObject) -> Void) -> some View {
        LengthField(label: label, value: v, units: units) { nv in update("Change \(label)", apply(nv)) }
    }

    @ViewBuilder private func house(_ h: HouseObj) -> some View {
        Section("Walls") {
            len("Wall height", h.wallHeight) { v in { if case .house(var x) = $0 { x.wallHeight = max(0.5, v); $0 = .house(x) } } }
            len("Floor height", h.floorHeight) { v in { if case .house(var x) = $0 { x.floorHeight = max(0, v); $0 = .house(x) } } }
            Toggle("Roof only (patio cover)", isOn: Binding(get: { h.roofOnly }, set: { v in update("Change Roof Only") { if case .house(var x) = $0 { x.roofOnly = v; $0 = .house(x) } } }))
            MaterialMenu(label: "Siding", ref: h.wall) { r in update("Change Siding") { if case .house(var x) = $0 { x.wall = r; $0 = .house(x) } } }
        }
        Section("Roof") {
            Picker("Style", selection: Binding(get: { h.roof.style }, set: { v in update("Change Roof Style") { if case .house(var x) = $0 { x.roof.style = v; $0 = .house(x) } } })) {
                ForEach(RoofStyle.allCases, id: \.self) { Text($0.rawValue.capitalized).tag($0) }
            }
            Stepper("Pitch \(Int((h.roof.pitch * 12).rounded()))/12", value: Binding(get: { (h.roof.pitch * 12).rounded() }, set: { v in update("Change Pitch") { if case .house(var x) = $0 { x.roof.pitch = max(0, min(24, v)) / 12; $0 = .house(x) } } }), in: 0...24)
            len("Overhang", h.roof.overhang) { v in { if case .house(var x) = $0 { x.roof.overhang = max(0, v); $0 = .house(x) } } }
            MaterialMenu(label: "Roofing", ref: h.roofMat) { r in update("Change Roofing") { if case .house(var x) = $0 { x.roofMat = r; $0 = .house(x) } } }
        }
    }

    @ViewBuilder private func hardscape(_ h: HardscapeObj) -> some View {
        Section("Hardscape") {
            Picker("Kind", selection: Binding(get: { h.kind }, set: { v in update("Change Kind") { if case .hardscape(var x) = $0 { x.kind = v; $0 = .hardscape(x) } } })) {
                ForEach(HardscapeKind.allCases, id: \.self) { Text($0.rawValue.capitalized).tag($0) }
            }
            len("Height", h.height) { v in { if case .hardscape(var x) = $0 { x.height = v; $0 = .hardscape(x) } } }
            len("Thickness", h.thickness) { v in { if case .hardscape(var x) = $0 { x.thickness = max(0.01, v); $0 = .hardscape(x) } } }
            MaterialMenu(label: "Surface", ref: h.surface) { r in update("Change Surface") { if case .hardscape(var x) = $0 { x.surface = r; $0 = .hardscape(x) } } }
            AreaRow(points: h.points, units: units)
        }
    }

    @ViewBuilder private func deck(_ d: DeckObj) -> some View {
        Section("Deck") {
            len("Height", d.height) { v in { if case .deck(var x) = $0 { x.height = max(0.05, v); $0 = .deck(x) } } }
            MaterialMenu(label: "Boards", ref: d.boards.material) { r in update("Change Boards") { if case .deck(var x) = $0 { x.boards.material = r; $0 = .deck(x) } } }
            Toggle("Railing", isOn: Binding(get: { d.railing.enabled }, set: { v in update("Change Railing") { if case .deck(var x) = $0 { x.railing.enabled = v; $0 = .deck(x) } } }))
            Toggle("Skirt", isOn: Binding(get: { d.skirt.enabled }, set: { v in update("Change Skirt") { if case .deck(var x) = $0 { x.skirt.enabled = v; $0 = .deck(x) } } }))
            AreaRow(points: d.points, units: units)
        }
    }

    @ViewBuilder private func planter(_ p: PlanterObj) -> some View {
        Section("Planter") {
            len("Height", p.height) { v in { if case .planter(var x) = $0 { x.height = v; $0 = .planter(x) } } }
            len("Wall thickness", p.wallThickness) { v in { if case .planter(var x) = $0 { x.wallThickness = max(0.03, v); $0 = .planter(x) } } }
            MaterialMenu(label: "Wall", ref: p.wall) { r in update("Change Wall") { if case .planter(var x) = $0 { x.wall = r; $0 = .planter(x) } } }
            MaterialMenu(label: "Fill", ref: p.fill) { r in update("Change Fill") { if case .planter(var x) = $0 { x.fill = r; $0 = .planter(x) } } }
        }
    }

    @ViewBuilder private func custom(_ c: CustomObj) -> some View {
        Section("Shape") {
            len("Height", c.height) { v in { if case .custom(var x) = $0 { x.height = max(0.01, v); $0 = .custom(x) } } }
            len("Elevation", c.elevation) { v in { if case .custom(var x) = $0 { x.elevation = v; $0 = .custom(x) } } }
            MaterialMenu(label: "Material", ref: c.material) { r in update("Change Material") { if case .custom(var x) = $0 { x.material = r; $0 = .custom(x) } } }
            Toggle("Fire feature", isOn: Binding(get: { c.fire == true }, set: { v in update("Change Fire") { if case .custom(var x) = $0 { x.fire = v; $0 = .custom(x) } } }))
        }
    }

    @ViewBuilder private func pergola(_ g: PergolaObj) -> some View {
        Section("Pergola") {
            len("Height", g.height) { v in { if case .pergola(var x) = $0 { x.height = max(1, v); $0 = .pergola(x) } } }
            len("Rafter spacing", g.rafters.spacing) { v in { if case .pergola(var x) = $0 { x.rafters.spacing = max(0.1, v); $0 = .pergola(x) } } }
            Stepper("Rafter angle \(Int(g.angle))°", value: Binding(get: { g.angle }, set: { v in update("Change Angle") { if case .pergola(var x) = $0 { x.angle = v; $0 = .pergola(x) } } }), in: -180...180, step: 15)
            MaterialMenu(label: "Wood", ref: g.material) { r in update("Change Wood") { if case .pergola(var x) = $0 { x.material = r; $0 = .pergola(x) } } }
        }
    }

    @ViewBuilder private func wall(_ w: WallObj) -> some View {
        Section("Wall") {
            Picker("Kind", selection: Binding(get: { w.kind }, set: { v in update("Change Kind") { if case .wall(var x) = $0 { x.kind = v; $0 = .wall(x) } } })) {
                ForEach(WallKind.allCases, id: \.self) { Text($0.rawValue.capitalized).tag($0) }
            }
            len("Height", w.height) { v in { if case .wall(var x) = $0 { x.height = max(0.1, v); $0 = .wall(x) } } }
            len("Thickness", w.thickness) { v in { if case .wall(var x) = $0 { x.thickness = max(0.02, v); $0 = .wall(x) } } }
            if w.kind == .fence || w.kind == .railing {
                ColorPicker("Color", selection: Binding(get: { Color(nsColor: NSColor(hex: w.fence.color)) }, set: { c in
                    update("Change Color") { if case .wall(var x) = $0 { x.fence.color = NSColor(c).hexString; $0 = .wall(x) } }
                }), supportsOpacity: false)
            } else if w.kind != .hedge {
                MaterialMenu(label: "Material", ref: w.material) { r in update("Change Material") { if case .wall(var x) = $0 { x.material = r; $0 = .wall(x) } } }
                Toggle("Cap", isOn: Binding(get: { w.cap.enabled }, set: { v in update("Change Cap") { if case .wall(var x) = $0 { x.cap.enabled = v; $0 = .wall(x) } } }))
            }
            LabeledContent("Length", value: LengthFormat.format(PathMath.length(w.points, closed: w.closed), units: units))
        }
    }

    @ViewBuilder private func stairs(_ s: StairsObj) -> some View {
        Section("Steps") {
            Stepper("Steps: \(s.steps)", value: Binding(get: { s.steps }, set: { v in update("Change Steps") { if case .stairs(var x) = $0 { x.steps = max(1, v); $0 = .stairs(x) } } }), in: 1...30)
            len("Riser", s.riser) { v in { if case .stairs(var x) = $0 { x.riser = max(0.05, v); $0 = .stairs(x) } } }
            len("Tread", s.tread) { v in { if case .stairs(var x) = $0 { x.tread = max(0.15, v); $0 = .stairs(x) } } }
            len("Width", s.width) { v in { if case .stairs(var x) = $0 { x.width = max(0.3, v); $0 = .stairs(x) } } }
            MaterialMenu(label: "Material", ref: s.material) { r in update("Change Material") { if case .stairs(var x) = $0 { x.material = r; $0 = .stairs(x) } } }
        }
    }

    @ViewBuilder private func kitchen(_ k: KitchenObj) -> some View {
        Section("Kitchen Island") {
            len("Height", k.height) { v in { if case .kitchen(var x) = $0 { x.height = max(0.3, v); $0 = .kitchen(x) } } }
            len("Depth", k.depth) { v in { if case .kitchen(var x) = $0 { x.depth = max(0.3, v); $0 = .kitchen(x) } } }
            MaterialMenu(label: "Base", ref: k.base) { r in update("Change Base") { if case .kitchen(var x) = $0 { x.base = r; $0 = .kitchen(x) } } }
            MaterialMenu(label: "Counter", ref: k.counter) { r in update("Change Counter") { if case .kitchen(var x) = $0 { x.counter = r; $0 = .kitchen(x) } } }
        }
    }

    @ViewBuilder private func plant(_ p: PlantObj) -> some View {
        let def = Catalog.shared.plant(p.species)
        Section("Plant") {
            LabeledContent("Species", value: def?.common ?? p.species)
            if let def { LabeledContent("Botanical", value: def.botanical) }
            if let def { LabeledContent("Mature size", value: "\(LengthFormat.format(def.height, units: units)) × \(LengthFormat.format(def.spread, units: units))") }
            VStack(alignment: .leading) {
                Text("Size: \(Int((p.scale * 100).rounded()))% of mature")
                Slider(value: Binding(get: { p.scale }, set: { v in update("Change Size") { if case .plant(var x) = $0 { x.scale = v; $0 = .plant(x) } } }), in: 0.05...1.5)
            }
            Picker("Container", selection: Binding(get: { p.container }, set: { v in update("Change Container") { if case .plant(var x) = $0 { x.container = v; $0 = .plant(x) } } })) {
                ForEach(Catalog.shared.containers) { Text($0.label).tag($0.id) }
            }
        }
    }

    @ViewBuilder private func item(_ i: ItemObj) -> some View {
        let def = Catalog.shared.item(i.item)
        Section("Object") {
            LabeledContent("Object", value: def?.name ?? i.item)
            Stepper("Rotation \(Int((i.rotation * 180 / .pi).rounded()))°", value: Binding(get: { (i.rotation * 180 / .pi).rounded() }, set: { v in update("Rotate") { if case .item(var x) = $0 { x.rotation = v * .pi / 180; $0 = .item(x) } } }), in: -360...360, step: 15)
            VStack(alignment: .leading) {
                Text("Scale: \(Int((i.scale * 100).rounded()))%")
                Slider(value: Binding(get: { i.scale }, set: { v in update("Change Scale") { if case .item(var x) = $0 { x.scale = v; $0 = .item(x) } } }), in: 0.25...3)
            }
            ForEach(def?.colorSlots ?? [], id: \.key) { slot in
                ColorPicker(slot.label, selection: Binding(get: { Color(nsColor: NSColor(hex: i.colors[slot.key] ?? slot.default)) }, set: { c in
                    update("Change Color") { if case .item(var x) = $0 { x.colors[slot.key] = NSColor(c).hexString; $0 = .item(x) } }
                }), supportsOpacity: false)
            }
        }
    }
}

// MARK: - Controls

struct AreaRow: View {
    let points: [PathPoint]
    let units: Units
    var body: some View {
        let a = Polygon.area(PathMath.tessellate(points, closed: true))
        LabeledContent("Area", value: units == .imperial ? String(format: "%.0f sq ft", a / (FT * FT)) : String(format: "%.1f m²", a))
    }
}

/// A text field that applies its value on Return or when it loses focus.
struct CommitTextField: View {
    let label: String
    let value: String
    let onCommit: (String) -> Void
    @State private var text = ""
    @FocusState private var focused: Bool

    var body: some View {
        TextField(label, text: $text)
            .focused($focused)
            .onAppear { text = value }
            .onChange(of: value) { if !focused { text = value } }
            .onSubmit { commit() }
            .onChange(of: focused) { if !focused { commit() } }
    }

    private func commit() { if text != value { onCommit(text) } }
}

/// A length in project units ("12' 6\"" or "3.81 m"); accepts any unit when typing.
struct LengthField: View {
    let label: String
    let value: Double
    let units: Units
    let onCommit: (Double) -> Void
    @State private var text = ""
    @FocusState private var focused: Bool

    var body: some View {
        TextField(label, text: $text)
            .multilineTextAlignment(.trailing)
            .focused($focused)
            .onAppear { text = LengthFormat.format(value, units: units) }
            .onChange(of: value) { if !focused { text = LengthFormat.format(value, units: units) } }
            .onChange(of: units) { text = LengthFormat.format(value, units: units) }
            .onSubmit { commit() }
            .onChange(of: focused) { if !focused { commit() } }
    }

    private func commit() {
        if let v = LengthFormat.parse(text, units: units), abs(v - value) > 1e-6 { onCommit(v) }
        text = LengthFormat.format(LengthFormat.parse(text, units: units) ?? value, units: units)
    }
}

/// Material chooser grouped by category.
struct MaterialMenu: View {
    let label: String
    let ref: MatRef
    let onPick: (MatRef) -> Void

    var body: some View {
        let cats = Dictionary(grouping: Catalog.shared.materials, by: \.category)
        LabeledContent(label) {
            Menu {
                ForEach(cats.keys.sorted(), id: \.self) { cat in
                    Menu(cat.replacingOccurrences(of: "-", with: " ").capitalized) {
                        ForEach(cats[cat] ?? []) { m in
                            Button(m.name) { var r = ref; r.id = m.id; onPick(r) }
                        }
                    }
                }
            } label: {
                HStack(spacing: 6) {
                    RoundedRectangle(cornerRadius: 3).fill(Color(nsColor: Palette.material(ref))).frame(width: 14, height: 14)
                    Text(Catalog.shared.material(ref.id)?.name ?? ref.id).lineLimit(1)
                }
            }
            .fixedSize()
        }
    }
}

extension NSColor {
    var hexString: String {
        guard let c = usingColorSpace(.sRGB) else { return "#9a9a9a" }
        return String(format: "#%02x%02x%02x", Int((c.redComponent * 255).rounded()), Int((c.greenComponent * 255).rounded()), Int((c.blueComponent * 255).rounded()))
    }
}

extension DesignObject {
    func renamed(_ name: String?) -> DesignObject {
        switch self {
        case .house(var o): o.name = name; return .house(o)
        case .wall(var o): o.name = name; return .wall(o)
        case .hardscape(var o): o.name = name; return .hardscape(o)
        case .deck(var o): o.name = name; return .deck(o)
        case .planter(var o): o.name = name; return .planter(o)
        case .custom(var o): o.name = name; return .custom(o)
        case .pergola(var o): o.name = name; return .pergola(o)
        case .stairs(var o): o.name = name; return .stairs(o)
        case .kitchen(var o): o.name = name; return .kitchen(o)
        case .plant(var o): o.name = name; return .plant(o)
        case .item(var o): o.name = name; return .item(o)
        case .terrainLine(var o): o.name = name; return .terrainLine(o)
        case .terrainPoint(var o): o.name = name; return .terrainPoint(o)
        case .propertyLine(var o): o.name = name; return .propertyLine(o)
        case .label(var o): o.name = name; return .label(o)
        case .other: return self
        }
    }
}
