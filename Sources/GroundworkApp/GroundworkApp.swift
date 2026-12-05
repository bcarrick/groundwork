// Groundwork Native: app entry point.

import GroundworkCore
import SwiftUI

@main
struct GroundworkApp: App {
    @NSApplicationDelegateAdaptor(GroundworkAppDelegate.self) private var appDelegate

    init() {
        MainActor.assumeIsolated {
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
            PropertyCaptureCommands()
            CommandGroup(after: .appInfo) {
                Button("Add Connector to Antigravity (Gemini)…") { AntigravitySetup.install() }
                Button("Add Connector to Claude Desktop…") { ClaudeDesktopSetup.install() }
            }
        }

        Window("Capture Property", id: PropertyCaptureView.windowID) {
            PropertyCaptureView()
        }
        .defaultSize(width: 760, height: 780)
    }
}
