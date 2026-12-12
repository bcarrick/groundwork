// The visits Landscape Logics Field synced to the account, and importing one as a project of its own. The same records,
// rules and project ids as the web app (src/cloud/fieldVisitModel.ts and src/app/fieldVisitImport.ts there), so a
// visit imported on any platform is the same project everywhere. The package format is specified in the Landscape Logics
// Field repo (docs/field-visit-package.md).
//
// Firestore: users/{uid}/fieldVisits/{visitId}
//   { schemaVersion: 1, title, revision, projectId ('' if unlinked), updatedAt (timestamp), bytes, packageId }
// Storage:   users/{uid}/fieldVisits/{visitId}/{packageId}   a ZIP with the visit's .gwnative design inside.

import Foundation

public struct FieldVisitRecord: Equatable, Sendable, Identifiable {
    public let id: String
    public let title: String
    /// Goes up each time the phone saves the visit again; imports are kept per revision.
    public let revision: Int
    /// The CRM project the visit is linked to, or "" if unlinked.
    public let projectId: String
    /// nil until the server stamps it.
    public let updatedAt: Date?
    public let bytes: Int
    public let packageId: String

    public init(id: String, title: String, revision: Int, projectId: String, updatedAt: Date?, bytes: Int, packageId: String) {
        self.id = id
        self.title = title
        self.revision = revision
        self.projectId = projectId
        self.updatedAt = updatedAt
        self.bytes = bytes
        self.packageId = packageId
    }
}

public enum FieldVisitError: LocalizedError, Equatable {
    case message(String)
    public var errorDescription: String? {
        if case .message(let m) = self { return m }
        return nil
    }
}

public enum FieldVisits {
    public static let schemaVersion = 1
    /// Largest package this app downloads (the web app's limit; Storage rules allow the same).
    public static let maxPackageBytes = 200 * 1024 * 1024

    /// A single Storage/Firestore path segment: no slashes, not "." or "..".
    public static func isSafeSegment(_ s: String) -> Bool {
        guard (1...200).contains(s.count), s != ".", s != ".." else { return false }
        return s.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "." || $0 == "_" || $0 == "-") }
    }

    /// One visit document, or nil for documents this version can't show (newer schema, missing or wrongly typed
    /// fields, unsafe ids), so one bad document never hides the rest of the inbox.
    public static func parse(id: String, fields: [String: JSONValue]) -> FieldVisitRecord? {
        guard isSafeSegment(id), fields["schemaVersion"] == .number(Double(schemaVersion)) else { return nil }
        guard let title = fields["title"]?.stringValue else { return nil }
        guard let revision = wholeNumber(fields["revision"]), revision >= 1 else { return nil }
        guard let projectId = fields["projectId"]?.stringValue, projectId.isEmpty || isSafeSegment(projectId) else { return nil }
        guard let bytes = wholeNumber(fields["bytes"]), bytes >= 0 else { return nil }
        guard let packageId = fields["packageId"]?.stringValue, isSafeSegment(packageId) else { return nil }
        var updatedAt: Date?
        if let stamp = fields["updatedAt"], stamp != .null {
            guard let date = FirestoreREST.date(stamp) else { return nil }
            updatedAt = date
        }
        return FieldVisitRecord(id: id, title: title, revision: revision, projectId: projectId, updatedAt: updatedAt, bytes: bytes, packageId: packageId)
    }

    private static func wholeNumber(_ v: JSONValue?) -> Int? {
        guard let d = v?.doubleValue, d.rounded() == d, abs(d) < 1e15 else { return nil }
        return Int(d)
    }

    /// Newest first by updatedAt; visits the server hasn't stamped yet are the newest of all (they were just saved).
    public static func sorted(_ visits: [FieldVisitRecord]) -> [FieldVisitRecord] {
        visits.sorted { a, b in
            let ka = a.updatedAt?.timeIntervalSince1970 ?? .infinity
            let kb = b.updatedAt?.timeIntervalSince1970 ?? .infinity
            return ka != kb ? ka > kb : a.id < b.id
        }
    }

    /// The account's visits, newest first.
    public static func list(uid: String, idToken: String, http: CloudHTTP) async throws -> [FieldVisitRecord] {
        guard isSafeSegment(uid) else { throw FieldVisitError.message("Invalid account.") }
        var visits: [FieldVisitRecord] = []
        var pageToken: String?
        repeat {
            var c = URLComponents(url: FirestoreREST.url("users/\(uid)/fieldVisits"), resolvingAgainstBaseURL: false)!
            c.queryItems = [URLQueryItem(name: "pageSize", value: "300")] + (pageToken.map { [URLQueryItem(name: "pageToken", value: $0)] } ?? [])
            var request = URLRequest(url: c.url!)
            request.setValue("Bearer \(idToken)", forHTTPHeaderField: "Authorization")
            let json = try await http.json(request)
            for doc in json["documents"] as? [[String: Any]] ?? [] {
                guard let name = doc["name"] as? String, let id = name.split(separator: "/").last.map(String.init) else { continue }
                if let visit = parse(id: id, fields: FirestoreREST.fields(doc["fields"])) { visits.append(visit) }
            }
            pageToken = json["nextPageToken"] as? String
        } while pageToken != nil
        return sorted(visits)
    }

    /// The visit's ZIP in Cloud Storage, always under the signed-in account's own folder.
    public static func packageURL(uid: String, visit: FieldVisitRecord) throws -> URL {
        guard isSafeSegment(uid), isSafeSegment(visit.id), isSafeSegment(visit.packageId) else {
            throw FieldVisitError.message("Invalid field visit package path.")
        }
        let object = "users/\(uid)/fieldVisits/\(visit.id)/\(visit.packageId)"
        let encoded = object.addingPercentEncoding(withAllowedCharacters: .alphanumerics.union(CharacterSet(charactersIn: "-._~"))) ?? object
        return URL(string: "https://firebasestorage.googleapis.com/v0/b/\(CloudConfig.storageBucket)/o/\(encoded)?alt=media")!
    }

    /// Downloads the visit's package.
    public static func download(uid: String, visit: FieldVisitRecord, idToken: String, http: CloudHTTP) async throws -> Data {
        if visit.bytes > maxPackageBytes {
            throw FieldVisitError.message("This visit’s package is too large to import (\(visit.bytes / 1_048_576) MB).")
        }
        var request = URLRequest(url: try packageURL(uid: uid, visit: visit))
        request.setValue("Firebase \(idToken)", forHTTPHeaderField: "Authorization")
        let data: Data
        let response: HTTPURLResponse
        do {
            (data, response) = try await http.send(request)
        } catch {
            throw FieldVisitError.message("You’re offline or the server couldn’t be reached. Connect to the internet and try again.")
        }
        switch response.statusCode {
        case 200: break
        case 404: throw FieldVisitError.message("The visit’s package isn’t in the cloud yet. Wait for the phone to finish uploading, then try again.")
        case 401, 403: throw FieldVisitError.message("Your account can’t download this visit’s package.")
        default: throw FieldVisitError.message("Couldn’t download the visit’s package (HTTP \(response.statusCode)).")
        }
        guard data.count <= maxPackageBytes else { throw FieldVisitError.message("This visit’s package is too large to import.") }
        return data
    }

    /// The .gwnative design inside a visit package: the one nearest the top of the ZIP.
    public static func designData(fromPackage zip: Data, maxBytes: Int = 256 * 1024 * 1024) throws -> Data {
        let reader: ZipReader
        do {
            reader = try ZipReader(zip)
        } catch {
            throw FieldVisitError.message("The visit package isn’t a readable ZIP file.")
        }
        let designs = reader.entries.filter { entry in
            let name = entry.name.replacingOccurrences(of: "\\", with: "/")
            let base = name.split(separator: "/").last.map(String.init) ?? ""
            return !name.hasSuffix("/") && !name.hasPrefix("__MACOSX/") && !base.hasPrefix("._") && base.lowercased().hasSuffix(".gwnative")
        }
        guard !designs.isEmpty else { throw FieldVisitError.message("The visit package doesn’t contain a .gwnative design.") }
        let depth = { (e: ZipReader.Entry) in e.name.replacingOccurrences(of: "\\", with: "/").split(separator: "/", omittingEmptySubsequences: false).count }
        let shallowest = designs.map(depth).min()!
        let top = designs.filter { depth($0) == shallowest }
        guard top.count == 1 else { throw FieldVisitError.message("The visit package contains \(top.count) designs; expected one.") }
        guard top[0].size <= maxBytes else {
            throw FieldVisitError.message("The design in this package is too large to open (\(top[0].size / 1_048_576) MB).")
        }
        do {
            return try reader.contents(of: top[0], maxBytes: maxBytes)
        } catch {
            throw FieldVisitError.message("The visit package isn’t a readable ZIP file.")
        }
    }

    // MARK: - Importing (the same ids and names as the web app)

    /// FNV-1a over UTF-16 code units, in base 36: the web app's hash36.
    static func hash36(_ s: String) -> String {
        var h: UInt32 = 2_166_136_261
        for unit in s.utf16 { h = (h ^ UInt32(unit)) &* 16_777_619 }
        return String(h, radix: 36)
    }

    /// The project id an import of this visit revision gets. Deterministic, so importing the same revision twice
    /// (double click, two computers, the web app and this one) finds the same project instead of making another.
    public static func importedProjectID(visitID: String, revision: Int) -> String {
        let safe = String(visitID.filter { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "_" || $0 == "-") }.prefix(40))
        return "prj_fv_\(safe)_\(hash36(visitID))_r\(revision)"
    }

    /// The imported design's name: the visit's title, with the revision once there's more than one.
    public static func importedProjectName(title: String, revision: Int) -> String {
        let base = title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "Field visit" : title.trimmingCharacters(in: .whitespacesAndNewlines)
        return revision > 1 ? "\(base) (rev \(revision))" : base
    }

    public static func linkedActivityID(visitID: String, revision: Int) -> String {
        "act_" + importedProjectID(visitID: visitID, revision: revision).dropFirst(4)
    }

    /// The web app's quote number for a project id (generateQuoteNumber): GW-<year>-<1000…9999>.
    public static func quoteNumber(projectID: String, year: Int) -> String {
        var hash = 0
        for unit in projectID.utf16 { hash = (hash * 31 + Int(unit)) & 0xffff }
        return "GW-\(year)-\(1000 + hash % 9000)"
    }

    /// The project for a visit, from its design (pure: no storage).
    public static func project(from visit: FieldVisitRecord, design: Data, linked: Project?, now: Date) throws -> Project {
        var p: Project
        do {
            p = try Project.decode(design)
        } catch {
            throw FieldVisitError.message("The design in this visit couldn’t be opened: \(error.localizedDescription)")
        }
        let id = importedProjectID(visitID: visit.id, revision: visit.revision)
        let ms = (now.timeIntervalSince1970 * 1000).rounded()
        p.id = id
        p.name = importedProjectName(title: visit.title, revision: visit.revision)
        p.created = ms
        p.modified = ms
        p.fieldVisit = FieldVisitOrigin(visitId: visit.id, revision: visit.revision, packageId: visit.packageId, linkedProjectId: visit.projectId, importedAt: ms)

        var crm = p.crm ?? ProjectCRM()
        // A new design gets its own quote number and history, even if the phone embedded the linked project's.
        let quote = quoteNumber(projectID: id, year: Calendar.current.component(.year, from: now))
        crm.otherFields["quoteNumber"] = .string(quote)
        if crm.proposal != nil { crm.proposal?.quoteNumber = quote }
        let title = visit.title.isEmpty ? "Untitled" : visit.title
        crm.activities = [ActivityEntry(id: linkedActivityID(visitID: visit.id, revision: visit.revision), timestamp: ms, kind: .visit,
                                        text: "Imported from field visit “\(title)” (revision \(visit.revision))\(linked.map { ", linked to “\($0.name)”" } ?? "")")]
        if let lc = linked?.crm {
            crm.clientID = lc.clientID ?? crm.clientID
            crm.stage = lc.stage
            for key in ["leadSource", "budgetRange", "budgetTarget"] {
                if let v = lc.otherFields[key] { crm.otherFields[key] = v }
            }
        }
        p.crm = crm
        if let linked {
            // Fill in client details the design doesn't have from the linked project.
            if p.info.client.isEmpty { p.info.client = linked.info.client }
            if p.info.clientPhone.isEmpty { p.info.clientPhone = linked.info.clientPhone }
            if p.info.clientEmail.isEmpty { p.info.clientEmail = linked.info.clientEmail }
            if p.info.address.isEmpty { p.info.address = linked.info.address }
        }
        return p
    }

    /// The activity added once to the linked project when a visit is imported.
    public static func linkedProjectActivity(visit: FieldVisitRecord, importedName: String, now: Date) -> ActivityEntry {
        let title = visit.title.isEmpty ? "Untitled" : visit.title
        return ActivityEntry(id: linkedActivityID(visitID: visit.id, revision: visit.revision), timestamp: (now.timeIntervalSince1970 * 1000).rounded(),
                             kind: .visit, text: "Field visit “\(title)” (revision \(visit.revision)) imported as “\(importedName)”")
    }
}
