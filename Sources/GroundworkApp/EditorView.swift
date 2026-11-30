// The document window: library sidebar, plan and 3D views, inspector, status bar.

import GroundworkCore
import SwiftUI

struct EditorView: View {
    @Binding var document: ProjectDocument
    @Environment(\.undoManager) private var undoManager
    @State private var model = EditorModel()
    @State private var showInspector = true
    @State private var handle = EditorHandle()
    @State private var showData = false
    @State private var showPhoto = false
    @State private var showVideo = false
    @State private var showConstruction = false
    @State private var showAR = false

    var project: Project { document.project }

    var body: some View {
        NavigationSplitView {
            LibraryView(model: model, units: project.units)
                .navigationSplitViewColumnWidth(min: 220, ideal: 250, max: 340)
        } detail: {
            VStack(spacing: 0) {
                content
                Divider()
                StatusBar(project: project, model: model)
            }
        }
        .inspector(isPresented: $showInspector) {
            InspectorView(project: project, model: model, edit: edit)
                .inspectorColumnWidth(min: 260, ideal: 300, max: 400)
        }
        .toolbar {
            ToolbarItem(placement: .principal) {
                Picker("View", selection: $model.viewMode) {
                    ForEach(ViewMode.allCases) { Text($0.rawValue).tag($0) }
                }
                .pickerStyle(.segmented)
                .frame(width: 220)
            }
            ToolbarItem(placement: .navigation) {
                ClaudeButton()
            }
            ToolbarItem {
                PresentMenu(project: project, model: model, edit: edit, showPhoto: $showPhoto, showVideo: $showVideo, showAR: $showAR)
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
                Button { model.fitRequest += 1 } label: { Label("Fit Site", systemImage: "arrow.up.left.and.down.right.magnifyingglass") }
                    .help("Fit the site in the plan view")
            }
            ToolbarItem {
                Button { showInspector.toggle() } label: { Label("Inspector", systemImage: "sidebar.right") }
                    .help("Show or hide the inspector")
            }
        }
        .navigationTitle(project.name)
        .sheet(isPresented: $showData) { SmartDataView(project: project, model: model, edit: edit) }
        .sheet(isPresented: $showPhoto) { PhotoSheet(project: project, camera: model.camera) }
        .sheet(isPresented: $showVideo) { VideoSheet(project: project, camera: model.camera, edit: edit) }
        .sheet(isPresented: $showAR) { ARSheet(project: project) }
        .sheet(isPresented: $showConstruction) { ConstructionView(project: project, camera: model.camera, edit: edit) }
        .focusedSceneValue(\.editorModel, model)
        .focusedSceneValue(\.editorActions, EditorActions(deleteSelection: deleteSelection))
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
        }
        .task { await DebugSnapshots.write(project) }
        .background(WindowReader { window in
            handle.window = window
            EditorRegistry.shared.register(handle)
        })
        .onAppear(perform: connectHandle)
        .onChange(of: undoManager) { connectHandle() }
    }

    /// Lets Claude's tools read and edit this window's project.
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
                plan.frame(minWidth: 300)
                scene.frame(minWidth: 300)
            }
        }
    }

    private var plan: some View {
        PlanView(project: project, model: model, edit: edit)
    }

    private var scene: some View {
        SceneView(project: project, selection: model.selection, camera: model.camera)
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
        guard let id = model.selection else { return }
        edit("Delete") { $0.objects.removeAll { $0.id == id } }
        model.selection = nil
    }
}

struct StatusBar: View {
    let project: Project
    let model: EditorModel

    var body: some View {
        HStack {
            Text(model.tool.hint)
            Spacer()
            Text("\(project.objects.count) objects")
            Text(project.units == .imperial ? "Feet & inches" : "Meters")
        }
        .font(.caption)
        .foregroundStyle(.secondary)
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .background(.bar)
    }
}

// MARK: - Menu commands

struct EditorActions {
    var deleteSelection: () -> Void
}

extension FocusedValues {
    @Entry var editorModel: EditorModel?
    @Entry var editorActions: EditorActions?
}

struct EditorCommands: Commands {
    @FocusedValue(\.editorModel) private var model

    var body: some Commands {
        CommandMenu("View Mode") {
            ForEach(Array(ViewMode.allCases.enumerated()), id: \.offset) { i, mode in
                Button(mode.rawValue) { model?.viewMode = mode }
                    .keyboardShortcut(KeyEquivalent(Character("\(i + 1)")), modifiers: .command)
                    .disabled(model == nil)
            }
            Divider()
            Button("Fit Site") { model?.fitRequest += 1 }
                .keyboardShortcut("0", modifiers: .command)
                .disabled(model == nil)
        }
    }
}
