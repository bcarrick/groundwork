// Groundwork Native: app entry point.

import GroundworkCore
import SwiftUI

@main
struct GroundworkApp: App {
    init() {
        MainActor.assumeIsolated { AssistantBridge.claude.start() }
    }

    var body: some Scene {
        DocumentGroup(newDocument: ProjectDocument()) { file in
            EditorView(document: file.$document)
        }
        .defaultSize(width: 1440, height: 900)
        .commands {
            EditorCommands()
            CommandGroup(after: .appInfo) {
                Button("Add Connector to Claude Desktop…") { ClaudeDesktopSetup.install() }
            }
        }
    }
}
