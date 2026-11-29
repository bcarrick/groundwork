// The document type: a .groundwork.json project file.

import GroundworkCore
import SwiftUI
import UniformTypeIdentifiers

struct ProjectDocument: FileDocument {
    static var readableContentTypes: [UTType] { [.json] }
    static var writableContentTypes: [UTType] { [.json] }

    var project: Project

    init(project: Project = .new()) { self.project = project }

    init(configuration: ReadConfiguration) throws {
        guard let data = configuration.file.regularFileContents else { throw CocoaError(.fileReadCorruptFile) }
        project = try Project.decode(data)
    }

    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        var p = project
        p.modified = Date().timeIntervalSince1970 * 1000
        return FileWrapper(regularFileWithContents: try p.encoded())
    }
}
