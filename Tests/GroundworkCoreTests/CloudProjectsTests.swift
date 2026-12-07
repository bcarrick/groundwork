import Foundation
import Testing
@testable import GroundworkCore

/// An in-memory Firestore that answers the REST calls CloudProjects makes: list, get and commit.
final class FakeFirestore: CloudHTTP, @unchecked Sendable {
    private let lock = NSLock()
    /// Full document name → typed fields.
    private(set) var docs: [String: [String: Any]] = [:]
    var commits = 0
    let prefix = "projects/\(CloudConfig.projectID)/databases/(default)/documents/"

    /// Stores a document directly (typed fields), as another app would have written it.
    func put(_ path: String, _ fields: [String: Any]) async throws {
        lock.withLock { docs[prefix + path] = fields }
    }

    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let (status, body) = lock.withLock { handle(request) }
        return (try JSONSerialization.data(withJSONObject: body), HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: nil)!)
    }

    private func handle(_ request: URLRequest) -> (Int, Any) {
        let url = request.url!.absoluteString
        if url.hasSuffix(":commit") {
            commits += 1
            let body = (try? JSONSerialization.jsonObject(with: request.httpBody!)) as? [String: Any] ?? [:]
            for write in body["writes"] as? [[String: Any]] ?? [] {
                if let u = write["update"] as? [String: Any], let name = u["name"] as? String { docs[name] = u["fields"] as? [String: Any] ?? [:] }
                if let name = write["delete"] as? String { docs[name] = nil }
            }
            return (200, [:])
        }
        let path = String(request.url!.path.split(separator: "/documents/", maxSplits: 1).last ?? "")
        let full = prefix + (path.removingPercentEncoding ?? path)
        if let fields = docs[full] { return (200, ["name": full, "fields": fields]) }
        // A collection: its direct children.
        let children = docs.filter { name, _ in
            guard name.hasPrefix(full + "/") else { return false }
            return !name.dropFirst(full.count + 1).contains("/")
        }
        if children.isEmpty && path.split(separator: "/").count % 2 == 0 { return (404, ["error": ["message": "not found"]]) }
        return (200, ["documents": children.map { ["name": $0.key, "fields": $0.value] }])
    }
}

@Suite struct CloudProjectsTests {
    let uid = "u1"

    @Test func uploadListDownloadAndReplace() async throws {
        let fs = FakeFirestore()
        let json = Data(#"{"id":"p1","name":"Back yard","objects":[]}"#.utf8)
        let meta: [String: Any] = ["id": "p1", "name": "Back yard", "modified": 1000.0, "objects": 0, "estimateTotal": 1234.5]
        try await CloudProjects.upload(uid: uid, projectID: "p1", json: json, meta: meta, modified: 1000, idToken: "t", http: fs, now: Date(timeIntervalSince1970: 5))
        var records = try await CloudProjects.listProjects(uid: uid, idToken: "t", http: fs)
        #expect(records.count == 1)
        let r = try #require(records.first)
        #expect(r.id == "p1" && r.modified == 1000 && r.version == 5000 && r.chunks == 1 && !r.deleted && r.name == "Back yard")
        #expect(r.meta["estimateTotal"] as? Double == 1234.5)
        // Whole numbers are written as integers, like the web SDK.
        let stored = try #require(fs.docs[fs.prefix + "users/u1/projects/p1"])
        #expect((stored["modified"] as? [String: Any])?["integerValue"] as? String == "1000")
        #expect(try await CloudProjects.download(uid: uid, record: r, idToken: "t", http: fs) == json)

        // A new version replaces the old chunks.
        let json2 = Data(#"{"id":"p1","name":"Back yard 2","objects":[]}"#.utf8)
        try await CloudProjects.upload(uid: uid, projectID: "p1", json: json2, meta: meta, modified: 2000, idToken: "t", http: fs, now: Date(timeIntervalSince1970: 6))
        records = try await CloudProjects.listProjects(uid: uid, idToken: "t", http: fs)
        #expect(try await CloudProjects.download(uid: uid, record: records[0], idToken: "t", http: fs) == json2)
        #expect(fs.docs.keys.filter { $0.contains("/chunks/") } == [fs.prefix + "users/u1/projects/p1/chunks/6000_0"])
    }

    @Test func theThumbnailTravelsInTheSummary() async throws {
        let fs = FakeFirestore()
        let thumb = "data:image/jpeg;base64,/9j/4AAQSkZJRg=="
        try await CloudProjects.upload(uid: uid, projectID: "p1", json: Data("{}".utf8), meta: ["id": "p1", "thumb": thumb], modified: 1, idToken: "t", http: fs)
        let r = try #require(try await CloudProjects.listProjects(uid: uid, idToken: "t", http: fs).first)
        #expect(r.meta["thumb"] as? String == thumb)
    }

    @Test func bigProjectsAreSplitWithoutBreakingCharacters() async throws {
        let text = String(repeating: "é🌳a", count: 200_000)    // 2 + 4 + 1 bytes each: 1.4 MB
        let parts = CloudProjects.chunks(text)
        #expect(parts.count == 2 && parts.joined() == text)
        #expect(parts.allSatisfy { $0.utf8.count <= CloudProjects.chunkBytes })

        let fs = FakeFirestore()
        let json = Data(("{\"t\":\"" + text + "\"}").utf8)
        try await CloudProjects.upload(uid: uid, projectID: "big", json: json, meta: ["id": "big"], modified: 1, idToken: "t", http: fs, now: Date(timeIntervalSince1970: 1))
        let r = try #require(try await CloudProjects.listProjects(uid: uid, idToken: "t", http: fs).first)
        // {"t":"…"} is 8 bytes more than the text, so it takes a third chunk.
        #expect(r.chunks == 3 && r.chunks == CloudProjects.chunks(String(decoding: json, as: UTF8.self)).count)
        #expect(try await CloudProjects.download(uid: uid, record: r, idToken: "t", http: fs) == json)
    }

    @Test func deleteLeavesATombstoneAndNoChunks() async throws {
        let fs = FakeFirestore()
        try await CloudProjects.upload(uid: uid, projectID: "p1", json: Data("{}".utf8), meta: ["id": "p1"], modified: 1, idToken: "t", http: fs)
        try await CloudProjects.delete(uid: uid, projectID: "p1", idToken: "t", http: fs, now: Date(timeIntervalSince1970: 9))
        let r = try #require(try await CloudProjects.listProjects(uid: uid, idToken: "t", http: fs).first)
        #expect(r.deleted && r.modified == 9000 && r.chunks == 0)
        #expect(!fs.docs.keys.contains { $0.contains("/chunks/") })
    }

    @Test func clientsRoundTrip() async throws {
        let fs = FakeFirestore()
        let rec: [String: Any] = ["id": "c1", "name": "Pat Smith", "phone": "", "email": "pat@example.com", "address": "", "leadSource": "Referral",
                                  "budgetRange": "", "notes": "", "captureFolder": "/x", "created": 1.0, "modified": 2.0]
        try await CloudProjects.putClient(uid: uid, rec: rec, idToken: "t", http: fs)
        var clients = try await CloudProjects.listClients(uid: uid, idToken: "t", http: fs)
        #expect(clients.first?.rec?["name"] as? String == "Pat Smith" && clients.first?.rec?["captureFolder"] as? String == "/x" && clients.first?.modified == 2)
        try await CloudProjects.deleteClient(uid: uid, clientID: "c1", idToken: "t", http: fs, now: Date(timeIntervalSince1970: 3))
        clients = try await CloudProjects.listClients(uid: uid, idToken: "t", http: fs)
        #expect(clients.first?.deleted == true && clients.first?.rec == nil && clients.first?.modified == 3000)
    }

    @Test func projectsDeletedHereAreNotDownloadedAgainBeforeTheTombstoneIsSent() {
        let actions = SyncPlan.plan(local: ["kept": 1], cloud: ["kept": (2, false), "deletedHere": (5, false)], pendingDeletes: ["deletedHere"])
        #expect(actions == [.download("kept")])
    }

    @Test func mergeFollowsTheWebAppsRules() {
        let actions = SyncPlan.plan(
            local: ["same": 5, "localNewer": 9, "cloudNewer": 1, "onlyLocal": 3, "deletedOld": 2, "deletedButEditedHere": 8],
            cloud: ["same": (5, false), "localNewer": (4, false), "cloudNewer": (7, false), "onlyCloud": (1, false),
                    "deletedOld": (6, true), "deletedButEditedHere": (6, true), "deletedNotHere": (6, true)])
        #expect(Set(actions.map { "\($0)" }) == Set([
            SyncAction.upload("localNewer"), .download("cloudNewer"), .download("onlyCloud"), .removeLocal("deletedOld"),
            .upload("deletedButEditedHere"), .upload("onlyLocal"),
        ].map { "\($0)" }))
    }
}

@Suite struct AccessListTests {
    @Test func adminsAddChangeAndRemovePeople() async throws {
        let fs = FakeFirestore()
        try await AccountAccess.grant("  Pat@Example.com ", role: .member, by: "Owner@x.com", idToken: "t", http: fs, now: Date(timeIntervalSince1970: 2))
        try await AccountAccess.grant("ann@example.com", role: .admin, by: "owner@x.com", idToken: "t", http: fs)
        var people = try await AccountAccess.list(idToken: "t", http: fs)
        #expect(people.map(\.email) == ["ann@example.com", "pat@example.com"])
        #expect(people[1] == AccessEntry(email: "pat@example.com", role: .member, addedBy: "owner@x.com", addedAt: 2000))
        // Stored as the web app writes it.
        let doc = try #require(fs.docs[fs.prefix + "access/pat@example.com"])
        #expect((doc["role"] as? [String: Any])?["stringValue"] as? String == "member")

        try await AccountAccess.grant("pat@example.com", role: .admin, by: "owner@x.com", idToken: "t", http: fs)
        people = try await AccountAccess.list(idToken: "t", http: fs)
        #expect(people.first { $0.email == "pat@example.com" }?.role == .admin)

        try await AccountAccess.revoke("PAT@example.com", idToken: "t", http: fs)
        #expect(try await AccountAccess.list(idToken: "t", http: fs).map(\.email) == ["ann@example.com"])
    }

    @Test func badAddressesAndTheOwnerAreRefused() async throws {
        let fs = FakeFirestore()
        for bad in ["", "pat", "pat@", "pat@example", "pat smith@example.com", "a/b@example.com"] {
            #expect(!AccountAccess.isValidEmail(bad))
            await #expect(throws: AccessError.invalidEmail) {
                try await AccountAccess.grant(bad, role: .member, by: "o@x.com", idToken: "t", http: fs)
            }
        }
        #expect(AccountAccess.isValidEmail("pat.smith+work@example.co.uk"))
        await #expect(throws: AccessError.ownerAlwaysHasAccess) {
            try await AccountAccess.revoke(CloudConfig.ownerEmail.uppercased(), idToken: "t", http: fs)
        }
        #expect(fs.commits == 0)
    }
}

@Suite struct FieldSummariesTests {
    @Test func listedNewestFirstWithUnstampedLast() async throws {
        let fs = FakeFirestore()
        let base = "users/u1/projects/p1/fieldSummaries/"
        func put(_ id: String, _ text: String, _ stamp: String?) async throws {
            var fields: [String: Any] = ["schemaVersion": ["integerValue": "1"], "text": ["stringValue": text], "visitId": ["stringValue": "v1"]]
            if let stamp { fields["reviewedAt"] = ["timestampValue": stamp] }
            try await fs.put(base + id, fields)
        }
        try await put("a", "Older", "2026-12-01T10:00:00Z")
        try await put("b", "Newer", "2026-12-05T10:00:00.123456Z")
        try await put("c", "Pending", nil)
        let items = try await FieldSummaries.list(uid: "u1", projectID: "p1", idToken: "t", http: fs)
        #expect(items.map(\.text) == ["Newer", "Older", "Pending"])
        #expect(items[0].visitId == "v1")
        let expected = ISO8601DateFormatter().date(from: "2026-12-05T10:00:00Z")!.addingTimeInterval(0.123)
        #expect(abs(try #require(items[0].reviewedAt).timeIntervalSince(expected)) < 0.001)
        #expect(items[2].reviewedAt == nil)
        #expect(try await FieldSummaries.list(uid: "u1", projectID: "other", idToken: "t", http: fs).isEmpty)
    }
}
