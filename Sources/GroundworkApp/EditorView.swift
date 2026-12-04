// The document window: library sidebar, plan and 3D views, inspector, status bar.

import GroundworkCore
import SwiftUI

struct EditorView: View {
    @Binding var document: ProjectDocument
    @Environment(\.undoManager) private var undoManager
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var model = EditorModel()
    @State private var showInspector = true
    @State private var showDesign = false
    @State private var handle = EditorHandle()
    @State private var showChatGPT = false
    @State private var showData = false
    @State private var showPhoto = false
    @State private var showPhotoDesign = false
    @State private var showPanorama = false
    @State private var showPathTrace = false
    @State private var showVideo = false
    @State private var showConstruction = false
    @State private var showAR = false
    @State private var showExport3D = false

    var project: Project { document.project }

    var body: some View {
        NavigationSplitView {
            Group {
                if showDesign {
                    DesignList(project: project, model: model, edit: edit)
                } else {
                    LibraryView(model: model, units: project.units, siteZone: project.site.zone,
                                plantZoneFilter: project.plantZoneFilter, importedModels: project.importedModels ?? [:], used: Set(project.objects.compactMap { object in
                        switch object { case .plant(let plant): plant.species; case .item(let item): item.item; default: nil }
                    }))
                }
            }
            .navigationSplitViewColumnWidth(min: 220, ideal: 250, max: 340)
        } detail: {
            VStack(spacing: 0) {
                content
                StatusBar(project: project, model: model, showPlan: { model.viewMode = .split })
            }
        }
        .inspector(isPresented: $showInspector) {
            InspectorView(project: project, model: model, edit: edit)
                .inspectorColumnWidth(min: 260, ideal: 300, max: 400)
        }
        .toolbar {
            ToolbarItem(placement: .principal) {
                Picker("Workspace layout", selection: $model.viewMode) {
                    ForEach(ViewMode.allCases) { mode in
                        Text(mode.rawValue)
                            .accessibilityLabel(mode.accessibilityTitle)
                            .tag(mode)
                    }
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .frame(width: 174)
                .help("Switch between the site plan, split view, and 3D preview")
            }
            ToolbarItem(placement: .navigation) {
                Button { showDesign.toggle() } label: {
                    Label(showDesign ? "Show Library" : "Design Objects", systemImage: showDesign ? "books.vertical" : "list.bullet.rectangle")
                }
                .help(showDesign ? "Show the drawing tools and catalog" : "Show, hide, lock and select design objects")
                AssistantsButton { showChatGPT = true }
            }
            ToolbarItem {
                PresentMenu(project: project, model: model, edit: edit, showPhoto: $showPhoto, showPhotoDesign: $showPhotoDesign, showPanorama: $showPanorama, showPathTrace: $showPathTrace, showVideo: $showVideo, showAR: $showAR)
            }
            ToolbarItem {
                Button { showConstruction = true } label: { Label("Construction", systemImage: "doc.richtext") }
                    .help("Construction documents: plan sheets, legends, sections, PDF and DXF")
            }
            ToolbarItem {
                Button { showData = true } label: { Label("Smart Data", systemImage: "tablecells") }
                    .help("Quantities, plant schedule and cost estimate")
            }
            ToolbarItem {
                Button { showInspector.toggle() } label: { Label("Inspector", systemImage: "sidebar.right") }
                    .accessibilityLabel(showInspector ? "Hide Inspector" : "Show Inspector")
                    .help(showInspector ? "Hide Inspector" : "Show Inspector")
            }
        }
        .tint(GroundworkStyle.accent)
        .accentColor(GroundworkStyle.accent)
        .navigationTitle(project.name)
        .sheet(isPresented: $showChatGPT) { ChatGPTConnectionSheet(editor: handle, projectName: project.name) }
        .sheet(isPresented: $showData) { SmartDataView(project: project, model: model, edit: edit) }
        .sheet(isPresented: $showPhoto) { PhotoSheet(project: project, camera: model.camera) }
        .sheet(isPresented: $showPhotoDesign) { PhotoDesignSheet(project: project, edit: edit) }
        .sheet(isPresented: $showPanorama) { PanoramaSheet(project: project, camera: model.camera) }
        .sheet(isPresented: $showPathTrace) { PathTraceSheet(project: project, camera: model.camera) }
        .sheet(isPresented: $showVideo) { VideoSheet(project: project, camera: model.camera, edit: edit) }
        .sheet(isPresented: $showAR) { ARSheet(project: project) }
        .sheet(isPresented: $showExport3D) { Export3DSheet(project: project) }
        .sheet(isPresented: $showConstruction) { ConstructionView(project: project, camera: model.camera, edit: edit) }
        .focusedSceneValue(\.editorModel, model)
        .focusedSceneValue(\.editorActions, EditorActions(deleteSelection: deleteSelection, fitSite: fitSite, export3D: { showExport3D = true }))
        .onDeleteCommand(perform: deleteSelection)
        .onExitCommand { model.tool = .select }
        .task {
            if DebugSnapshots.directory != nil, ProcessInfo.processInfo.environment["GROUNDWORK_DEBUG_CONSTRUCTION"] == "1" {
                try? await Task.sleep(for: .seconds(1))
                showConstruction = true
            }
            if DebugSnapshots.directory != nil, ProcessInfo.processInfo.environment["GROUNDWORK_DEBUG_AR_SHEET"] == "1" {
                try? await Task.sleep(for: .seconds(1))
                showAR = true
            }
            if DebugSnapshots.directory != nil, ProcessInfo.processInfo.environment["GROUNDWORK_DEBUG_EXPORT_SHEET"] == "1" {
                try? await Task.sleep(for: .seconds(1))
                showExport3D = true
            }
        }
        .task { await DebugSnapshots.write(project) }
        .background(WindowReader { window in
            handle.window = window
            EditorRegistry.shared.register(handle)
        })
        .onAppear(perform: connectHandle)
        .onChange(of: undoManager) { connectHandle() }
    }

    /// Exposes this project to the assistant bridge when authorized.
    private func connectHandle() {
        let doc = $document
        let um = undoManager
        let box = model.undoBox
        let m = model
        handle.project = { doc.wrappedValue.project }
        handle.apply = { name, change in
            let before = doc.wrappedValue.project
            var after = before
            change(&after)
            guard after != before else { return }
            Self.set(doc, after, undo: before, name: name, undoManager: um, box: box)
        }
        handle.select = { m.selection = $0 }
        handle.undoManager = um
        EditorRegistry.shared.register(handle)
    }

    @ViewBuilder private var content: some View {
        switch model.viewMode {
        case .plan: plan
        case .scene: scene
        case .split:
            HSplitView {
                plan.frame(minWidth: 250)
                scene.frame(minWidth: 285)
            }
        }
    }

    private var plan: some View {
        VStack(spacing: 0) {
            WorkspaceHeader(title: "Site plan", symbol: "map") {
                HStack(spacing: 2) {
                    Menu {
                        Picker("Plan Appearance", selection: Binding(get: { project.planAppearance ?? .color }, set: { style in
                            edit("Change Plan Appearance") { $0.planAppearance = style == .color ? nil : style }
                        })) {
                            ForEach(PlanAppearance.allCases) { style in Text(style.label).tag(style) }
                        }
                    } label: { Image(systemName: "paintpalette") }
                    .menuStyle(.borderlessButton)
                    .fixedSize()
                    .accessibilityLabel("Plan Appearance")
                    .help("Choose the plan’s drawing style")
                    WorkspaceIconButton(title: "Zoom Out", symbol: "minus") { model.planZoomSteps -= 1 }
                    WorkspaceIconButton(title: "Zoom In", symbol: "plus") { model.planZoomSteps += 1 }
                    Divider().frame(height: 16).padding(.horizontal, 4)
                    WorkspaceIconButton(title: "Fit Site in Plan", symbol: "viewfinder") { model.fitRequest += 1 }
                }
            }
            PlanView(project: project, model: model, edit: edit)
                .overlay(alignment: .bottomTrailing) { northArrow }
        }
    }

    private var scene: some View {
        VStack(spacing: 0) {
            WorkspaceHeader(title: "3D preview", symbol: "cube") {
                CameraModePicker(camera: model.camera)
                WorkspaceIconButton(title: "Frame 3D View", symbol: "viewfinder", action: frameScene)
            }
            SceneView(project: project, camera: model.camera) { id in
                guard model.tool == .select else { return }
                model.selection = id
            }
        }
    }

    private var northArrow: some View {
        HStack(spacing: 5) {
            Image(systemName: "location.north.fill")
                .rotationEffect(.degrees(project.site.north))
                .accessibilityHidden(true)
            Text("N")
        }
        .font(.system(size: 11, weight: .semibold))
        .foregroundStyle(Color(nsColor: NSColor(hex: "#35443B")))
        .padding(.horizontal, 9)
        .frame(height: 26)
        .background(Color(nsColor: NSColor(hex: "#F9FAF5")).opacity(0.94), in: .capsule)
        .overlay { Capsule().strokeBorder(.black.opacity(0.10)) }
        .padding(12)
        .accessibilityLabel("True north")
        .allowsHitTesting(false)
    }

    private func frameScene() {
        model.camera.frame(project, force: true, animated: !reduceMotion)
    }

    private func fitSite() {
        if model.viewMode != .scene { model.fitRequest += 1 }
        if model.viewMode != .plan { frameScene() }
    }

    // MARK: - Editing with undo

    /// Applies a change to the project as one undoable step.
    func edit(_ actionName: String, _ change: (inout Project) -> Void) {
        let before = document.project
        var after = before
        change(&after)
        guard after != before else { return }
        Self.set($document, after, undo: before, name: actionName, undoManager: undoManager, box: model.undoBox)
    }

    private static func set(_ doc: Binding<ProjectDocument>, _ value: Project, undo old: Project, name: String, undoManager: UndoManager?, box: UndoBox) {
        doc.wrappedValue.project = value
        undoManager?.registerUndo(withTarget: box) { box in
            set(doc, old, undo: value, name: name, undoManager: undoManager, box: box)
        }
        undoManager?.setActionName(name)
    }

    func deleteSelection() {
        guard let id = model.selection, let object = project.object(id: id), !project.isLocked(object) else { return }
        edit("Delete") { $0.objects.removeAll { $0.id == id } }
        model.selection = nil
    }
}

struct StatusBar: View {
    let project: Project
    let model: EditorModel
    let showPlan: () -> Void
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var hint: String {
        if model.viewMode == .scene {
            if model.tool != .select { return "Use the site plan to place or draw." }
            if model.camera.mode == .orbit { return "Drag to orbit. Pinch or scroll to zoom." }
            return model.camera.mode.hint
        }
        if model.tool == .select {
            return project.objects.isEmpty
                ? "Choose a shape in the library to start drawing."
                : "Click to select. Drag to move or reshape."
        }
        return model.tool.hint
    }

    var body: some View {
        HStack(spacing: 9) {
            Label(model.viewMode == .scene && model.tool == .select ? model.camera.mode.rawValue : model.tool.label,
                  systemImage: model.viewMode == .scene && model.tool == .select ? "camera" : model.tool.symbol)
                .fontWeight(.semibold)
                .foregroundStyle(GroundworkStyle.accent)
                .lineLimit(1)
                .help(model.viewMode == .scene ? hint : model.tool.hint)
            Text(hint)
                .lineLimit(1)
                .help(model.viewMode == .scene ? hint : model.tool.hint)
            Spacer(minLength: 4)
            if model.viewMode == .scene && model.tool != .select {
                Button("Show Plan", action: showPlan)
                    .controlSize(.small)
            }
            Text(project.objects.count == 1 ? "1 object" : "\(project.objects.count) objects")
                .monospacedDigit()
                .fixedSize()
            Divider().frame(height: 12)
            Label(project.units == .imperial ? "Feet & inches" : "Meters", systemImage: "ruler")
                .fixedSize()
        }
        .font(.caption)
        .foregroundStyle(.secondary)
        .padding(.horizontal, 12)
        .frame(height: 36)
        .background(Color(nsColor: .controlBackgroundColor))
        .overlay(alignment: .top) { Divider() }
        .animation(reduceMotion ? nil : .easeInOut(duration: 0.18), value: model.tool)
    }
}

// MARK: - Menu commands

struct EditorActions {
    var deleteSelection: () -> Void
    var fitSite: () -> Void
    var export3D: () -> Void = {}
}

extension FocusedValues {
    @Entry var editorModel: EditorModel?
    @Entry var editorActions: EditorActions?
}

struct EditorCommands: Commands {
    @FocusedValue(\.editorModel) private var model
    @FocusedValue(\.editorActions) private var actions

    var body: some Commands {
        CommandGroup(after: .importExport) {
            Button("Export 3D Model…") { actions?.export3D() }
                .keyboardShortcut("e", modifiers: [.command, .shift])
                .disabled(actions == nil)
        }
        CommandMenu("View Mode") {
            ForEach(Array(ViewMode.allCases.enumerated()), id: \.offset) { i, mode in
                Button(mode.rawValue) { model?.viewMode = mode }
                    .keyboardShortcut(KeyEquivalent(Character("\(i + 1)")), modifiers: .command)
                    .disabled(model == nil)
            }
            Divider()
            Button("Fit Site") { actions?.fitSite() }
                .keyboardShortcut("0", modifiers: .command)
                .disabled(actions == nil)
        }
    }
}
