import Foundation
import Testing
@testable import GroundworkCore

// The account's Field visits, against the web app's rules. Expected ids, names and quote numbers were computed with
// the web app's own functions (importedProjectId, importedProjectName, linkedActivityId, generateQuoteNumber), so a
// visit imported on the Mac is the same project as the web app's import. The two packages are the sample packages
// of the Field visit package spec (written by Field for iOS, stored; and by the Field web app, deflated).
@Suite struct FieldVisitsTests {
    func fixture(_ name: String) throws -> Data {
        try Data(contentsOf: Bundle.module.url(forResource: "Fixtures/\(name)", withExtension: nil)!)
    }

    func record(_ over: (inout [String: JSONValue]) -> Void = { _ in }) -> [String: JSONValue] {
        var f: [String: JSONValue] = ["schemaVersion": .number(1), "title": .string("Juniper Lane"), "revision": .number(2),
                                      "projectId": .string(""), "updatedAt": .string("2026-11-03T15:30:00Z"),
                                      "bytes": .number(1234), "packageId": .string("pkg-1.zip")]
        over(&f)
        return f
    }

    @Test func idsNamesAndQuoteNumbersMatchTheWebApp() {
        #expect(FieldVisits.importedProjectID(visitID: "3125e8c7-ae19-419d-a3c7-2ffd08c10291", revision: 2) == "prj_fv_3125e8c7-ae19-419d-a3c7-2ffd08c10291_1xcj801_r2")
        #expect(FieldVisits.importedProjectID(visitID: "visit-juniper", revision: 1) == "prj_fv_visit-juniper_1syrcf2_r1")
        #expect(FieldVisits.importedProjectID(visitID: "Visite été №5 🌳", revision: 3) == "prj_fv_Visitet5_h2mobd_r3")
        #expect(FieldVisits.linkedActivityID(visitID: "visit-juniper", revision: 1) == "act_fv_visit-juniper_1syrcf2_r1")
        #expect(FieldVisits.importedProjectName(title: "  Back yard ", revision: 2) == "Back yard (rev 2)")
        #expect(FieldVisits.importedProjectName(title: "  Back yard ", revision: 1) == "Back yard")
        #expect(FieldVisits.importedProjectName(title: "   ", revision: 1) == "Field visit")
        #expect(FieldVisits.quoteNumber(projectID: "prj_fv_visitjuniper_abc_r1", year: 2026) == "GW-2026-4255")
        #expect(FieldVisits.quoteNumber(projectID: "prj_fv_3125e8c7-ae19-419d-a3c7-2ffd08c10291_1xcj801_r2", year: 2026) == "GW-2026-1731")
    }

    @Test func recordsFollowTheSchemaRules() {
        let ok = FieldVisits.parse(id: "visit-juniper", fields: record())
        #expect(ok == FieldVisitRecord(id: "visit-juniper", title: "Juniper Lane", revision: 2, projectId: "", updatedAt: Date(timeIntervalSince1970: 1_793_719_800), bytes: 1234, packageId: "pkg-1.zip"))
        #expect(FieldVisits.parse(id: "v", fields: record { $0["updatedAt"] = nil })?.updatedAt == nil)
        // Rejected, like the web app's parseVisitDoc
        #expect(FieldVisits.parse(id: "a/b", fields: record()) == nil)
        #expect(FieldVisits.parse(id: "v", fields: record { $0["schemaVersion"] = .number(2) }) == nil)
        #expect(FieldVisits.parse(id: "v", fields: record { $0["revision"] = .number(0) }) == nil)
        #expect(FieldVisits.parse(id: "v", fields: record { $0["revision"] = .number(1.5) }) == nil)
        #expect(FieldVisits.parse(id: "v", fields: record { $0["bytes"] = .number(-1) }) == nil)
        #expect(FieldVisits.parse(id: "v", fields: record { $0["packageId"] = .string("..") }) == nil)
        #expect(FieldVisits.parse(id: "v", fields: record { $0["projectId"] = .string("x/y") }) == nil)
        #expect(FieldVisits.parse(id: "v", fields: record { $0["title"] = nil }) == nil)
        #expect(FieldVisits.parse(id: "v", fields: record { $0["updatedAt"] = .string("not a date") }) == nil)
    }

    @Test func newestFirstWithUnstampedOnTop() {
        let a = FieldVisitRecord(id: "a", title: "", revision: 1, projectId: "", updatedAt: Date(timeIntervalSince1970: 10), bytes: 0, packageId: "p")
        let b = FieldVisitRecord(id: "b", title: "", revision: 1, projectId: "", updatedAt: Date(timeIntervalSince1970: 20), bytes: 0, packageId: "p")
        let c = FieldVisitRecord(id: "c", title: "", revision: 1, projectId: "", updatedAt: nil, bytes: 0, packageId: "p")
        #expect(FieldVisits.sorted([a, b, c]).map(\.id) == ["c", "b", "a"])
    }

    @Test func listsTheAccountsVisitsAcrossPages() async throws {
        let http = StubHTTP { request in
            let token = URLComponents(url: request.url!, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "pageToken" }?.value
            func doc(_ id: String, _ stamp: String) -> [String: Any] {
                ["name": "projects/p/databases/(default)/documents/users/u1/fieldVisits/\(id)",
                 "fields": ["schemaVersion": ["integerValue": "1"], "title": ["stringValue": id], "revision": ["integerValue": "1"],
                            "projectId": ["stringValue": ""], "updatedAt": ["timestampValue": stamp], "bytes": ["integerValue": "10"], "packageId": ["stringValue": "p.zip"]]]
            }
            if token == nil { return (200, ["documents": [doc("old", "2026-01-01T00:00:00Z"), ["name": "x/bad", "fields": [:]]], "nextPageToken": "t2"]) }
            return (200, ["documents": [doc("new", "2026-06-01T00:00:00Z")]])
        }
        let visits = try await FieldVisits.list(uid: "u1", idToken: "tok", http: http)
        #expect(visits.map(\.id) == ["new", "old"])
        #expect(http.requests.count == 2)
        #expect(http.requests[0].url!.path.hasSuffix("/documents/users/u1/fieldVisits"))
        #expect(http.requests[0].value(forHTTPHeaderField: "Authorization") == "Bearer tok")
    }

    @Test func downloadsFromTheAccountsOwnFolder() async throws {
        let visit = FieldVisitRecord(id: "v1", title: "T", revision: 1, projectId: "", updatedAt: nil, bytes: 10, packageId: "pkg.zip")
        let url = try FieldVisits.packageURL(uid: "u1", visit: visit)
        #expect(url.absoluteString == "https://firebasestorage.googleapis.com/v0/b/\(CloudConfig.storageBucket)/o/users%2Fu1%2FfieldVisits%2Fv1%2Fpkg.zip?alt=media")
        let missing = StubHTTP { _ in (404, [:]) }
        await #expect(throws: FieldVisitError.message("The visit’s package isn’t in the cloud yet. Wait for the phone to finish uploading, then try again.")) {
            _ = try await FieldVisits.download(uid: "u1", visit: visit, idToken: "t", http: missing)
        }
        #expect(missing.requests.first?.value(forHTTPHeaderField: "Authorization") == "Firebase t")
        #expect(throws: FieldVisitError.self) { _ = try FieldVisits.packageURL(uid: "u1", visit: FieldVisitRecord(id: "..", title: "", revision: 1, projectId: "", updatedAt: nil, bytes: 0, packageId: "p")) }
    }

    @Test func readsTheDesignFromBothSamplePackages() throws {
        for name in ["field-visit-ios.zip", "field-visit-web.zip"] {
            let design = try FieldVisits.designData(fromPackage: try fixture(name))
            let p = try Project.decode(design)
            #expect(p.name == "Practice property", "\(name)")
        }
        #expect(throws: FieldVisitError.message("The visit package isn’t a readable ZIP file.")) { _ = try FieldVisits.designData(fromPackage: Data([1, 2, 3])) }
    }

    @Test func importBuildsTheSameProjectAsTheWebApp() throws {
        let visit = FieldVisitRecord(id: "3125e8c7-ae19-419d-a3c7-2ffd08c10291", title: "Practice property", revision: 2, projectId: "prj_linked",
                                     updatedAt: nil, bytes: 25161, packageId: "pkg.zip")
        let design = try FieldVisits.designData(fromPackage: try fixture("field-visit-ios.zip"))
        var linked = Project.new(name: "Smith backyard")
        linked.id = "prj_linked"
        linked.info.client = "Pat Smith"
        linked.info.clientEmail = "pat@example.com"
        var lcrm = ProjectCRM(stage: .proposalSent, clientID: "client-7")
        lcrm.otherFields["leadSource"] = .string("Referral")
        linked.crm = lcrm
        let now = Date(timeIntervalSince1970: 1_796_600_000)

        let p = try FieldVisits.project(from: visit, design: design, linked: linked, now: now)
        #expect(p.id == "prj_fv_3125e8c7-ae19-419d-a3c7-2ffd08c10291_1xcj801_r2")
        #expect(p.name == "Practice property (rev 2)")
        #expect(p.created == 1_796_600_000_000 && p.modified == p.created)
        #expect(p.fieldVisit == FieldVisitOrigin(visitId: visit.id, revision: 2, packageId: "pkg.zip", linkedProjectId: "prj_linked", importedAt: 1_796_600_000_000))
        let crm = try #require(p.crm)
        #expect(crm.otherFields["quoteNumber"] == .string("GW-2026-1731"))
        #expect(crm.stage == .proposalSent && crm.clientID == "client-7" && crm.otherFields["leadSource"] == .string("Referral"))
        #expect(crm.activities.map(\.id) == ["act_fv_3125e8c7-ae19-419d-a3c7-2ffd08c10291_1xcj801_r2"])
        #expect(crm.activities.first?.kind == .visit)
        #expect(crm.activities.first?.text == "Imported from field visit “Practice property” (revision 2), linked to “Smith backyard”")
        #expect(crm.revisions.map(\.title) == ["Back lawn · Drainage issue", "Whole property · Client wants patio"])
        #expect(p.info.client == "Pat Smith" && p.info.clientEmail == "pat@example.com")
        // It saves and opens again with the origin kept.
        #expect(try Project.decode(try p.encoded()).fieldVisit == p.fieldVisit)

        let entry = FieldVisits.linkedProjectActivity(visit: visit, importedName: p.name, now: now)
        #expect(entry.id == crm.activities.first?.id)
        #expect(entry.text == "Field visit “Practice property” (revision 2) imported as “Practice property (rev 2)”")
    }
}
