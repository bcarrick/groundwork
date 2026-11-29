// Groundwork Native: app entry point.

import GroundworkCore
import SwiftUI

@main
struct GroundworkApp: App {
    var body: some Scene {
        DocumentGroup(newDocument: ProjectDocument()) { file in
            EditorView(document: file.$document)
        }
        .defaultSize(width: 1440, height: 900)
        .commands {
            EditorCommands()
        }
    }
}
