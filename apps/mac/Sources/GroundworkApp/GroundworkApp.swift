// Groundwork Native: app entry point.

import GroundworkCore
import SwiftUI

@main
struct GroundworkApp: App {
    @NSApplicationDelegateAdaptor(GroundworkAppDelegate.self) private var appDelegate

    init() {
        MainActor.assumeIsolated {
            AccountStore.shared.restore()
            AssistantBridge.claude.start()
            AssistantBridge.gemini.start()
        }
    }

    var body: some Scene {
        DocumentGroup(newDocument: ProjectDocument()) { file in
            EditorView(document: file.$document)
        }
        .defaultSize(width: 1440, height: 900)
        .commands {
            EditorCommands()
            AccountCommands()
            KeyboardShortcutsCommands()
            PropertyCaptureCommands()
            CRMHubCommands()
            CommandGroup(after: .appInfo) {
                Button("Add Connector to Antigravity (Gemini)…") { AntigravitySetup.install() }
                Button("Add Connector to Claude Desktop…") { ClaudeDesktopSetup.install() }
            }
        }

        Window("Projects & CRM Pipeline", id: CRMHubView.windowID) {
            CRMHubView()
        }
        .defaultSize(width: 1180, height: 740)

        Window("Keyboard Shortcuts", id: KeyboardShortcutsView.windowID) {
            KeyboardShortcutsView()
        }
        .windowResizability(.contentSize)

        Window("Manage Access", id: ManageAccessView.windowID) {
            ManageAccessView()
        }
        .defaultSize(width: 520, height: 520)
        .windowResizability(.contentSize)

        Window("Capture Property", id: PropertyCaptureView.windowID) {
            PropertyCaptureView()
        }
        .defaultSize(width: 760, height: 780)

        Settings {
            GroundworkSettingsView()
        }
    }
}
