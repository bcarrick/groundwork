// Keeps this Mac's copy of the account's projects and clients level with the cloud, with the web app's rules
// (src/cloud/sync.ts there): at sign-in and then every 30 seconds while the app is open (any window, or none), newest `modified`
// wins each way; a project saved here uploads two seconds after the save; deletes leave tombstones.
//
// The account's projects are .gwnative files in AccountStore.projectsFolder. The cloud stores them in the web app's
// shape, converted with the web app's own code (WebInterop). A project open in a window here is never replaced
// under the person: when the account has a newer copy, it's listed in `newerInCloud` and the window offers Reload.

import AppKit
import GroundworkCore
import Observation

@MainActor
@Observable
final class AccountSync {
    static let shared = AccountSync()

    enum Status: Equatable { case off, syncing, synced, offline, failed(String) }

    private(set) var status: Status = .off
    private(set) var lastSynced: Date?
    /// Projects open here whose account copy is newer (changed on another computer), by project id.
    private(set) var newerInCloud: Set<String> = []

    @ObservationIgnored private var uploads: [String: Task<Void, Never>] = [:]
    /// The background loop: syncs and checks for new Field visits every 30 seconds while signed in.
    @ObservationIgnored private var loop: Task<Void, Never>?
    @ObservationIgnored private var syncing = false
    @ObservationIgnored private var observer: NSObjectProtocol?
    /// The last client records the account had, so uploading keeps fields this app doesn't use (captureFolder).
    @ObservationIgnored private var cloudClientRecs: [String: [String: Any]] = [:]
    /// The account's last pictures of its projects (ProjectMeta.thumb), kept on upload if a new one can't be rendered.
    @ObservationIgnored private var cloudThumbs: [String: String] = [:]

    private init() {
        observer = NotificationCenter.default.addObserver(forName: .groundworkDidSaveDocument, object: nil, queue: .main) { note in
            guard let id = note.object as? String else { return }
            MainActor.assumeIsolated { AccountSync.shared.scheduleUpload(id) }
        }
    }

    // MARK: - Full merge

    /// Merges the account and this Mac (projects, then clients). Safe to call often; overlapping calls are skipped.
    func syncNow() async {
        let account = AccountStore.shared
        guard account.isSignedIn, let uid = account.uid, let folder = account.projectsFolder, !syncing else { return }
        syncing = true
        defer { syncing = false }
        status = .syncing
        do {
            let session = try await account.validSession()
            try await sendPendingDeletes(uid: uid, idToken: session.idToken, http: account.http)
            try await syncProjects(uid: uid, folder: folder, idToken: session.idToken, http: account.http)
            try await syncClients(uid: uid, idToken: session.idToken, http: account.http)
            status = .synced
            lastSynced = Date()
        } catch let error as CloudError {
            if case .network = error { status = .offline } else { status = .failed(error.localizedDescription) }
        } catch {
            status = .failed(error.localizedDescription)
        }
        CRMStore.shared.refreshProjects()
    }

    private func syncProjects(uid: String, folder: URL, idToken: String, http: CloudHTTP) async throws {
        let local = Self.localProjects(in: folder)
        let records = try await CloudProjects.listProjects(uid: uid, idToken: idToken, http: http)
        let byID = Dictionary(records.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        for r in records { if let t = r.meta["thumb"] as? String { cloudThumbs[r.id] = t } }
        let plan = SyncPlan.plan(local: local.mapValues(\.modified), cloud: byID.mapValues { ($0.modified, $0.deleted) },
                                 pendingDeletes: pendingDeletes(uid: uid))
        var stillNewer: Set<String> = []
        for action in plan {
            switch action {
            case .download(let id):
                guard let record = byID[id] else { continue }
                if Self.isOpen(id) {
                    stillNewer.insert(id)
                    continue
                }
                guard let json = try await CloudProjects.download(uid: uid, record: record, idToken: idToken, http: http) else { continue }
                let shared = try WebInterop.shared.sharedFile(fromWebProject: json)
                let url = local[id]?.url ?? FieldVisitsStore.freeURL(in: folder, name: record.name.isEmpty ? "Project" : record.name)
                try shared.write(to: url, options: .atomic)
            case .upload(let id):
                guard let file = local[id] else { continue }
                try await upload(fileAt: file.url, uid: uid, idToken: idToken, http: http)
            case .removeLocal(let id):
                guard let file = local[id], !Self.isOpen(id) else { continue }
                try? FileManager.default.trashItem(at: file.url, resultingItemURL: nil)
            }
        }
        newerInCloud = stillNewer
    }

    private func syncClients(uid: String, idToken: String, http: CloudHTTP) async throws {
        let crm = CRMStore.shared
        let records = try await CloudProjects.listClients(uid: uid, idToken: idToken, http: http)
        for r in records { if let rec = r.rec { cloudClientRecs[r.id] = rec } }
        let byID = Dictionary(records.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        let local = Dictionary(crm.clients.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        let plan = SyncPlan.plan(local: local.mapValues(\.modified), cloud: byID.mapValues { ($0.modified, $0.deleted) })
        for action in plan {
            switch action {
            case .download(let id):
                guard let rec = byID[id]?.rec, let client = Self.client(from: rec) else { continue }
                crm.putClientFromCloud(client)
            case .upload(let id):
                guard let client = local[id] else { continue }
                try await CloudProjects.putClient(uid: uid, rec: cloudRec(for: client), idToken: idToken, http: http)
            case .removeLocal(let id):
                crm.removeClientFromCloud(id: id)
            }
        }
    }

    /// The account's picture of a project (ProjectMeta.thumb, a JPEG data URL), from the last sync or upload.
    func cloudThumb(_ projectID: String) -> String? { cloudThumbs[projectID] }

    /// Starts syncing in the background (signed in): now, then every 30 seconds, with new Field visits checked each
    /// time, as long as the app runs, whether or not Projects & CRM is open. The web app stays live while open too.
    func startBackground() {
        loop?.cancel()
        loop = Task { [weak self] in
            while !Task.isCancelled {
                await self?.syncNow()
                await FieldVisitsStore.shared.refresh()
                try? await Task.sleep(for: .seconds(30))
            }
        }
    }

    /// Signed out: pending uploads are dropped (they happen at the next sign-in, when this Mac's copy is newer).
    func stop() {
        loop?.cancel()
        loop = nil
        uploads.values.forEach { $0.cancel() }
        uploads = [:]
        newerInCloud = []
        cloudClientRecs = [:]
        cloudThumbs = [:]
        status = .off
    }

    // MARK: - Changes made here

    /// Uploads a saved project two seconds after its last save (a burst of saves uploads once).
    func scheduleUpload(_ projectID: String) {
        guard AccountStore.shared.isSignedIn else { return }
        uploads[projectID]?.cancel()
        uploads[projectID] = Task { [weak self] in
            try? await Task.sleep(for: .seconds(2))
            guard !Task.isCancelled else { return }
            await self?.uploadSaved(projectID)
        }
    }

    private func uploadSaved(_ projectID: String) async {
        uploads[projectID] = nil
        let account = AccountStore.shared
        guard let uid = account.uid, let folder = account.projectsFolder,
              let file = Self.localProjects(in: folder)[projectID] else { return }   // not one of the account's projects
        do {
            let session = try await account.validSession()
            try await upload(fileAt: file.url, uid: uid, idToken: session.idToken, http: account.http)
            newerInCloud.remove(projectID)
            status = .synced
            lastSynced = Date()
        } catch {
            status = .failed(error.localizedDescription)
        }
    }

    /// An account project was deleted here (its file is already in the Trash): the account gets a tombstone, so the
    /// web app and Landscape Logics for Windows remove it too. Until the tombstone is sent (offline, say), the project is
    /// remembered and not downloaded again.
    func projectDeleted(_ projectID: String) {
        guard let uid = AccountStore.shared.uid else { return }
        uploads[projectID]?.cancel()
        uploads[projectID] = nil
        newerInCloud.remove(projectID)
        var pending = pendingDeletes(uid: uid)
        pending.insert(projectID)
        setPendingDeletes(pending, uid: uid)
        Task {
            do {
                let session = try await AccountStore.shared.validSession()
                try await sendPendingDeletes(uid: uid, idToken: session.idToken, http: AccountStore.shared.http)
            } catch let error as CloudError {
                if case .network = error { status = .offline } else { status = .failed(error.localizedDescription) }
            } catch {
                status = .failed(error.localizedDescription)
            }
        }
    }

    private func sendPendingDeletes(uid: String, idToken: String, http: CloudHTTP) async throws {
        for id in pendingDeletes(uid: uid).sorted() {
            try await CloudProjects.delete(uid: uid, projectID: id, idToken: idToken, http: http)
            var pending = pendingDeletes(uid: uid)
            pending.remove(id)
            setPendingDeletes(pending, uid: uid)
        }
    }

    private func pendingDeletes(uid: String) -> Set<String> {
        Set(UserDefaults.standard.stringArray(forKey: "accountPendingDeletes.\(uid)") ?? [])
    }

    private func setPendingDeletes(_ ids: Set<String>, uid: String) {
        UserDefaults.standard.set(ids.sorted(), forKey: "accountPendingDeletes.\(uid)")
    }

    func clientChanged(_ client: ClientRecord) {
        guard let uid = AccountStore.shared.uid else { return }
        Task {
            do {
                let session = try await AccountStore.shared.validSession()
                try await CloudProjects.putClient(uid: uid, rec: cloudRec(for: client), idToken: session.idToken, http: AccountStore.shared.http)
            } catch {
                status = .failed(error.localizedDescription)
            }
        }
    }

    func clientDeleted(_ id: String) {
        guard let uid = AccountStore.shared.uid else { return }
        Task {
            do {
                let session = try await AccountStore.shared.validSession()
                try await CloudProjects.deleteClient(uid: uid, clientID: id, idToken: session.idToken, http: AccountStore.shared.http)
            } catch {
                status = .failed(error.localizedDescription)
            }
        }
    }

    /// Replaces an open project's window contents with the account's newer copy.
    func reloadFromCloud(_ projectID: String) async {
        guard let editor = EditorRegistry.shared.all.first(where: { $0.project().id == projectID }) else { return }
        let account = AccountStore.shared
        guard let uid = account.uid else { return }
        do {
            let session = try await account.validSession()
            let records = try await CloudProjects.listProjects(uid: uid, idToken: session.idToken, http: account.http)
            guard let record = records.first(where: { $0.id == projectID && !$0.deleted }),
                  let json = try await CloudProjects.download(uid: uid, record: record, idToken: session.idToken, http: account.http) else { return }
            let newer = try Project.decode(try WebInterop.shared.sharedFile(fromWebProject: json))
            editor.apply("Reload from Account") { $0 = newer }
            newerInCloud.remove(projectID)
        } catch {
            status = .failed(error.localizedDescription)
        }
    }

    // MARK: - Helpers

    private func upload(fileAt url: URL, uid: String, idToken: String, http: CloudHTTP) async throws {
        let data = try Data(contentsOf: url)
        let project = try Project.decode(data)
        let web = try WebInterop.shared.webProject(fromSharedFile: data)
        var meta = try WebInterop.shared.meta(ofWebProject: web)
        if let thumb = await ProjectThumbnail.dataURL(for: project) ?? cloudThumbs[project.id] {
            meta["thumb"] = thumb
            cloudThumbs[project.id] = thumb
        }
        try await CloudProjects.upload(uid: uid, projectID: project.id, json: web, meta: meta, modified: project.modified,
                                       idToken: idToken, http: http)
    }

    /// The account's project files on this Mac: id → (modified, url). The newest file wins if an id appears twice.
    static func localProjects(in folder: URL) -> [String: (modified: Double, url: URL)] {
        struct Head: Decodable { let id: String; let modified: Double }
        let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
        var out: [String: (modified: Double, url: URL)] = [:]
        for url in files where url.pathExtension.lowercased() == "gwnative" {
            guard let data = try? Data(contentsOf: url), let head = try? JSONDecoder().decode(Head.self, from: data) else { continue }
            if let existing = out[head.id], existing.modified >= head.modified { continue }
            out[head.id] = (head.modified, url)
        }
        return out
    }

    static func isOpen(_ projectID: String) -> Bool {
        EditorRegistry.shared.all.contains { $0.project().id == projectID }
    }

    /// The web app's ClientRecord for a client, keeping fields this app doesn't use from the account's last copy.
    private func cloudRec(for client: ClientRecord) -> [String: Any] {
        var rec = cloudClientRecs[client.id] ?? [:]
        if let data = try? JSONEncoder().encode(client), let mine = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            rec.merge(mine) { _, new in new }
        }
        return rec
    }

    static func client(from rec: [String: Any]) -> ClientRecord? {
        guard let data = try? JSONSerialization.data(withJSONObject: rec) else { return nil }
        return try? JSONDecoder().decode(ClientRecord.self, from: data)
    }
}
