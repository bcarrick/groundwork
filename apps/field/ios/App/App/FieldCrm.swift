import FirebaseAuth
import FirebaseCore
import FirebaseFirestore
import FirebaseStorage
import GoogleSignIn
import SwiftUI
import UIKit

@MainActor
enum FieldCrm {
    struct Project: Identifiable {
        let id: String
        let name: String
        let address: String
        let option: String
    }

    struct Context {
        let projectID: String
        let ownerID: String
        let projectName: String
        let text: String
    }

    private struct ProjectBody: Decodable {
        struct CRM: Decodable {
            struct Revision: Decodable {
                let text: String?
                let done: Bool?
            }
            let clientId: String?
            let revisions: [Revision]?
        }
        let crm: CRM?
    }

    enum LoadError: LocalizedError {
        case signedOut, unavailable, changed, tooLarge, saveConflict

        var errorDescription: String? {
            switch self {
            case .signedOut: "Sign in with the Google account you use for Landscape Logics."
            case .unavailable: "Google sign-in is unavailable in this build."
            case .changed: "The project changed or was removed. Refresh and try again."
            case .tooLarge: "This project is too large to load on the phone."
            case .saveConflict: "This summary ID already belongs to another saved summary."
            }
        }
    }

    private static let database: Firestore = {
        let database = Firestore.firestore()
        let settings = database.settings
        settings.cacheSettings = MemoryCacheSettings()
        database.settings = settings
        return database
    }()

    private static var clientID: String? {
        guard let id = FirebaseApp.app()?.options.clientID,
              let schemes = Bundle.main.object(forInfoDictionaryKey: "CFBundleURLTypes") as? [[String: Any]],
              schemes.contains(where: {
                  ($0["CFBundleURLSchemes"] as? [String])?.contains(id.split(separator: ".").reversed().joined(separator: ".")) == true
              }) else { return nil }
        return id
    }

    static var isAvailable: Bool { clientID != nil }
    static var account: String? { Auth.auth().currentUser?.email }
    static func handleURL(_ url: URL) { _ = GIDSignIn.sharedInstance.handle(url) }

    static func signIn() async throws {
        guard let clientID,
              let window = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene })
                .flatMap(\.windows).first(where: \.isKeyWindow),
              var presenter = window.rootViewController else { throw LoadError.unavailable }
        while let next = presenter.presentedViewController { presenter = next }
        GIDSignIn.sharedInstance.configuration = GIDConfiguration(clientID: clientID)
        let result = try await GIDSignIn.sharedInstance.signIn(withPresenting: presenter)
        guard let token = result.user.idToken?.tokenString else { throw LoadError.signedOut }
        let credential = GoogleAuthProvider.credential(withIDToken: token,
                                                        accessToken: result.user.accessToken.tokenString)
        _ = try await Auth.auth().signIn(with: credential)
    }

    static func signOut() throws {
        try Auth.auth().signOut()
        GIDSignIn.sharedInstance.signOut()
    }

    private static func userDocument() throws -> DocumentReference {
        guard let user = Auth.auth().currentUser, user.isEmailVerified else { throw LoadError.signedOut }
        return database.collection("users").document(user.uid)
    }

    static func projects() async throws -> [Project] {
        let snapshot = try await userDocument().collection("projects").getDocuments(source: .server)
        return snapshot.documents.compactMap { doc -> Project? in
            let data = doc.data()
            guard data["deleted"] as? Bool != true, let meta = data["meta"] as? [String: Any] else { return nil }
            return Project(id: doc.documentID, name: meta["name"] as? String ?? "Untitled project",
                           address: meta["address"] as? String ?? "", option: meta["optionLabel"] as? String ?? "")
        }.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
    }

    static func context(for project: Project) async throws -> Context {
        let user = try userDocument()
        let reference = user.collection("projects").document(project.id)
        guard let record = try await reference.getDocument(source: .server).data(),
              record["deleted"] as? Bool != true,
              let count = record["chunks"] as? Int, count > 0,
              let version = record["version"] as? Int64 else { throw LoadError.changed }
        guard count <= 64 else { throw LoadError.tooLarge }

        var json = ""
        for index in 0..<count {
            try Task.checkCancellation()
            let chunk = try await reference.collection("chunks").document("\(version)_\(index)").getDocument(source: .server)
            guard let part = chunk.get("d") as? String else { throw LoadError.changed }
            json.append(part)
        }
        let projectBody = try JSONDecoder().decode(ProjectBody.self, from: Data(json.utf8))
        var blocks: [String] = []
        if let clientID = projectBody.crm?.clientId ?? (record["meta"] as? [String: Any])?["clientId"] as? String,
           !clientID.isEmpty, !clientID.contains("/") {
            let client = try await user.collection("clients").document(clientID).getDocument(source: .server)
            if client.get("deleted") as? Bool != true,
               let notes = (client.get("rec") as? [String: Any])?["notes"] as? String {
                let wishList = notes.trimmingCharacters(in: .whitespacesAndNewlines)
                if !wishList.isEmpty { blocks.append("Client notes and wish list\n\(wishList)") }
            }
        }
        let requests = (projectBody.crm?.revisions ?? []).compactMap { revision -> String? in
            guard let text = revision.text?.trimmingCharacters(in: .whitespacesAndNewlines),
                  !text.isEmpty, revision.done != true else { return nil }
            return "• \(text)"
        }
        if !requests.isEmpty { blocks.append("Open change requests\n\(requests.joined(separator: "\n"))") }
        guard user.documentID == Auth.auth().currentUser?.uid else { throw LoadError.signedOut }
        return Context(projectID: project.id, ownerID: user.documentID, projectName: project.name,
                       text: blocks.joined(separator: "\n\n"))
    }

    static var cloudUserID: String? {
        guard FirebaseApp.app() != nil, let user = Auth.auth().currentUser, user.isEmailVerified else { return nil }
        return user.uid
    }

    static func cloudInbox() async throws -> [InboxEntry] {
        let user = try userDocument()
        let result = try await user.collection("fieldVisits").order(by: "updatedAt", descending: true)
            .limit(to: 50).getDocuments(source: .server)
        guard cloudUserID == user.documentID else { throw LoadError.signedOut }
        return result.documents.compactMap { document in
            guard let revision = document.get("revision") as? Int,
                  let bytes = document.get("bytes") as? Int,
                  let updated = document.get("updatedAt") as? Timestamp,
                  let packageID = document.get("packageId") as? String else { return nil }
            return InboxEntry(id: document.documentID, revision: revision,
                              updated: updated.dateValue().timeIntervalSince1970 * 1000, bytes: bytes,
                              title: document.get("title") as? String, packageID: packageID, ownerID: user.documentID)
        }
    }

    static func downloadCloudVisit(_ entry: InboxEntry, to destination: URL) async throws -> URL {
        guard let owner = entry.ownerID, cloudUserID == owner, let packageID = entry.packageID else {
            throw LoadError.signedOut
        }
        let path = "users/\(owner)/fieldVisits/\(entry.id)/\(packageID)"
        let file = try await Storage.storage().reference(withPath: path).writeAsync(toFile: destination)
        guard cloudUserID == owner else {
            try? FileManager.default.removeItem(at: file)
            throw LoadError.signedOut
        }
        return file
    }

    static func uploadVisit(_ visit: Visit, zip: URL, owner: String) async throws -> Int {
        let user = try userDocument()
        guard user.documentID == owner else { throw LoadError.signedOut }
        let index = user.collection("fieldVisits").document(visit.id)
        let remoteRevision = try await index.getDocument(source: .server).get("revision") as? Int ?? 0
        if remoteRevision >= visit.revision { return remoteRevision }

        let bytes = try zip.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
        guard bytes > 4 && bytes <= 120 * 1024 * 1024 else { throw LoadError.tooLarge }
        let packageID = UUID().uuidString.lowercased() + ".zip"
        let path = "users/\(owner)/fieldVisits/\(visit.id)/\(packageID)"
        let metadata = StorageMetadata()
        metadata.contentType = "application/zip"
        _ = try await Storage.storage().reference(withPath: path).putFileAsync(from: zip, metadata: metadata)
        guard cloudUserID == owner else { throw LoadError.signedOut }
        let fields: [String: Any] = [
            "schemaVersion": 1, "revision": visit.revision, "title": String(visit.title.prefix(240)),
            "projectId": visit.projectId ?? "", "updatedAt": FieldValue.serverTimestamp(),
            "bytes": bytes, "packageId": packageID,
        ]
        let result = try await database.runTransaction { transaction, error in
            do {
                let current = try transaction.getDocument(index).get("revision") as? Int ?? 0
                if current >= visit.revision { return current }
                transaction.setData(fields, forDocument: index)
                return visit.revision
            } catch let failure as NSError {
                error?.pointee = failure
                return nil
            }
        }
        return result as? Int ?? 0
    }

    static func saveSummary(_ text: String, id: UUID, visitID: String, context: Context) async throws {
        let user = try userDocument()
        guard user.documentID == context.ownerID else { throw LoadError.signedOut }
        let project = user.collection("projects").document(context.projectID)
        let summary = project.collection("fieldSummaries").document(id.uuidString.lowercased())
        _ = try await database.runTransaction { transaction, error in
            do {
                let projectRecord = try transaction.getDocument(project)
                guard projectRecord.exists, projectRecord.get("deleted") as? Bool != true else {
                    throw LoadError.changed
                }
                let previous = try transaction.getDocument(summary)
                if previous.exists {
                    guard previous.get("text") as? String == text,
                          previous.get("visitId") as? String == visitID else { throw LoadError.saveConflict }
                } else {
                    transaction.setData(["schemaVersion": 1, "text": text, "visitId": visitID,
                                         "reviewedAt": FieldValue.serverTimestamp()], forDocument: summary)
                }
            } catch let failure as NSError {
                error?.pointee = failure
            }
            return nil
        }
    }
}

struct FieldCrmPicker: View {
    @Environment(\.dismiss) private var dismiss
    let onSelect: (FieldCrm.Context) -> Void

    @State private var account = FieldCrm.account
    @State private var projects: [FieldCrm.Project]?
    @State private var status = ""
    @State private var loading = false

    var body: some View {
        NavigationStack {
            List {
                if let account {
                    Section {
                        Text(account).foregroundStyle(.secondary)
                        Button("Sign out") {
                            do {
                                try FieldCrm.signOut()
                                self.account = nil
                                projects = nil
                                status = ""
                            } catch { status = "Couldn’t sign out. Try again." }
                        }.disabled(loading)
                    }
                    if let projects {
                        Section("Projects") {
                            if projects.isEmpty { Text("No synced projects found.") }
                            ForEach(projects) { project in
                                Button {
                                    load {
                                        let context = try await FieldCrm.context(for: project)
                                        try Task.checkCancellation()
                                        onSelect(context)
                                        dismiss()
                                    }
                                } label: {
                                    VStack(alignment: .leading, spacing: 4) {
                                        Text(project.name)
                                        let details = [project.address, project.option].filter { !$0.isEmpty }
                                        if !details.isEmpty {
                                            Text(details.joined(separator: " · ")).font(.caption).foregroundStyle(.secondary)
                                        }
                                    }
                                }.disabled(loading)
                            }
                        }
                    } else if !loading {
                        Button("Load projects") { load { projects = try await FieldCrm.projects() } }
                    }
                } else {
                    Button("Sign in with Google") {
                        load {
                            try await FieldCrm.signIn()
                            account = FieldCrm.account
                            projects = try await FieldCrm.projects()
                        }
                    }.disabled(loading)
                }
                if loading { ProgressView() }
                if !status.isEmpty { Text(status).foregroundStyle(.secondary) }
            }
            .navigationTitle("Landscape Logics CRM")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() }.disabled(loading) } }
            .interactiveDismissDisabled(loading)
            .task {
                if account != nil, projects == nil { load { projects = try await FieldCrm.projects() } }
            }
        }
    }

    private func load(_ operation: @escaping @MainActor () async throws -> Void) {
        loading = true
        status = ""
        Task {
            defer { loading = false }
            do { try await operation() }
            catch let error as FieldCrm.LoadError { status = error.localizedDescription }
            catch {
                status = "Couldn’t access the CRM. Check your connection and use the Google account you use for Landscape Logics."
            }
        }
    }
}
