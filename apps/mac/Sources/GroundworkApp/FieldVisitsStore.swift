// The Field visits inbox on the Mac: the visits Landscape Logics Field synced to the signed-in account, checked again every
// 30 seconds while the inbox is on screen, and imported with the web app's rules (src/app/fieldVisitImport.ts):
//  - one project per visit revision, with the same id as the web app's import, so importing a revision again (here,
//    on another computer or on the web) opens the first import instead of making a copy;
//  - existing projects are never overwritten; a linked CRM project only gains one activity entry;
//  - a newer revision is a new project, so edits to the earlier import are kept.

import AppKit
import GroundworkCore
import Observation

@MainActor
@Observable
final class FieldVisitsStore {
    static let shared = FieldVisitsStore()

    enum State: Equatable { case idle, loading, ready, failed(String) }

    private(set) var state: State = .idle
    private(set) var visits: [FieldVisitRecord] = []
    /// The last check failed, so `visits` are from an earlier one.
    private(set) var offline = false
    private(set) var lastChecked: Date?
    /// Imports in progress, by imported project id.
    private(set) var busy: Set<String> = []
    /// The last import error, by imported project id.
    private(set) var errors: [String: String] = [:]

    /// The imported project for a visit revision, if it's in the account's projects.
    func imported(_ visit: FieldVisitRecord, in projects: [ProjectSummary]) -> ProjectSummary? {
        let id = FieldVisits.importedProjectID(visitID: visit.id, revision: visit.revision)
        return projects.first { $0.projectID == id }
    }

    /// Visits with a revision that isn't in the account's projects yet (the count on the Field Visits tab).
    func newCount(in projects: [ProjectSummary]) -> Int {
        guard state == .ready else { return 0 }
        return visits.filter { imported($0, in: projects) == nil }.count
    }

    func refresh() async {
        let account = AccountStore.shared
        guard account.isSignedIn, let uid = account.uid else {
            state = .idle
            visits = []
            return
        }
        if state != .ready { state = .loading }
        do {
            let session = try await account.validSession()
            visits = try await FieldVisits.list(uid: uid, idToken: session.idToken, http: account.http)
            state = .ready
            offline = false
            lastChecked = Date()
        } catch {
            if state == .ready {
                offline = true
            } else {
                state = .failed(error.localizedDescription)
            }
        }
    }

    /// Checks for new visits until the task is cancelled (the inbox leaves the screen).
    func poll() async {
        while !Task.isCancelled {
            await refresh()
            try? await Task.sleep(for: .seconds(30))
        }
    }

    /// Imports a visit revision as a project of its own and opens it; opens the earlier import if there is one.
    func importVisit(_ visit: FieldVisitRecord) async {
        let crm = CRMStore.shared
        let account = AccountStore.shared
        let id = FieldVisits.importedProjectID(visitID: visit.id, revision: visit.revision)
        if let existing = imported(visit, in: crm.projects) {
            crm.openProject(existing)
            return
        }
        guard let uid = account.uid, let folder = account.projectsFolder else { return }
        busy.insert(id)
        errors[id] = nil
        defer { busy.remove(id) }
        do {
            let session = try await account.validSession()
            let zip = try await FieldVisits.download(uid: uid, visit: visit, idToken: session.idToken, http: account.http)
            let design = try FieldVisits.designData(fromPackage: zip)
            let linkedSummary = visit.projectId.isEmpty ? nil : crm.projects.first { $0.projectID == visit.projectId }
            let linked = linkedSummary.flatMap { s in s.url.flatMap { try? Project.decode(Data(contentsOf: $0)) } }
            let now = Date()
            let project = try FieldVisits.project(from: visit, design: design, linked: linked, now: now)

            // Another window may have finished the same import while this one downloaded; keep that one.
            crm.refreshProjects()
            if let raced = imported(visit, in: crm.projects) {
                crm.openProject(raced)
                return
            }
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let url = Self.freeURL(in: folder, name: project.name)
            try project.encoded(pretty: true).write(to: url, options: .atomic)
            if let linkedSummary {
                addActivityOnce(FieldVisits.linkedProjectActivity(visit: visit, importedName: project.name, now: now), to: linkedSummary)
            }
            crm.refreshProjects()
            NSDocumentController.shared.openDocument(withContentsOf: url, display: true) { _, _, _ in }
        } catch {
            errors[id] = error.localizedDescription
        }
    }

    /// Adds the import's activity to the linked project unless it's already there: through its window if it's open,
    /// otherwise in its saved file, so nothing else in it changes.
    private func addActivityOnce(_ entry: ActivityEntry, to summary: ProjectSummary) {
        func add(_ p: inout Project) {
            var crm = p.crm ?? ProjectCRM()
            guard !crm.activities.contains(where: { $0.id == entry.id }) else { return }
            crm.activities.insert(entry, at: 0)
            p.crm = crm
        }
        if let editor = EditorRegistry.shared.all.first(where: { $0.project().id == summary.projectID }) {
            editor.apply("Field Visit Imported") { add(&$0) }
            return
        }
        guard let url = summary.url, var project = try? Project.decode(Data(contentsOf: url)) else { return }
        let before = project
        add(&project)
        if project != before, let data = try? project.encoded(pretty: true) { try? data.write(to: url, options: .atomic) }
    }

    /// "<name>.gwnative" in the folder, or "<name> 2.gwnative" and so on if that's taken.
    static func freeURL(in folder: URL, name: String) -> URL {
        let safe = name.map { "/:\\".contains($0) ? "-" : $0 }.reduce(into: "") { $0.append($1) }.trimmingCharacters(in: .whitespaces)
        let base = safe.isEmpty ? "Field visit" : safe
        var url = folder.appendingPathComponent("\(base).gwnative")
        var n = 2
        while FileManager.default.fileExists(atPath: url.path) {
            url = folder.appendingPathComponent("\(base) \(n).gwnative")
            n += 1
        }
        return url
    }
}
