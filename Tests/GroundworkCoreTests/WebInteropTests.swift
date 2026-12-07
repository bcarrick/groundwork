import Foundation
import Testing
@testable import GroundworkCore

// The web app's own conversion code, run through JavaScriptCore, against results the web app produced for the same
// project (Fixtures/web-project*.json: the sample backyard with a full CRM block, its toSharedFile output and its
// metaFromProject summary).
@Suite struct WebInteropTests {
    func fixture(_ name: String) throws -> Data {
        try Data(contentsOf: Bundle.module.url(forResource: "Fixtures/\(name)", withExtension: nil)!)
    }

    func object(_ data: Data) throws -> NSDictionary {
        try #require(JSONSerialization.jsonObject(with: data) as? NSDictionary)
    }

    @Test func toSharedFileMatchesTheWebApp() throws {
        let shared = try WebInterop.shared.sharedFile(fromWebProject: try fixture("web-project.json"))
        #expect(try object(shared) == object(try fixture("web-project.shared.json")))
        // And this app opens it, with the CRM converted to its own names.
        let p = try Project.decode(shared)
        #expect(p.crm?.stage == .proposalSent && p.crm?.clientID == "client-7")
        #expect(p.crm?.otherFields["quoteNumber"] == .string("GW-2026-7777"))
    }

    @Test func metaMatchesTheWebApp() throws {
        let meta = try WebInterop.shared.meta(ofWebProject: try fixture("web-project.json"))
        #expect(NSDictionary(dictionary: meta) == (try object(try fixture("web-project.meta.json"))))
    }

    @Test func aProjectSavedHereGoesBackToTheWebShape() throws {
        // Web shape → shared file → this app's model, saved → web shape again: the CRM comes back in the web's names.
        let shared = try WebInterop.shared.sharedFile(fromWebProject: try fixture("web-project.json"))
        var p = try Project.decode(shared)
        p.crm?.stage = .approved
        let web = try object(try WebInterop.shared.webProject(fromSharedFile: try p.encoded()))
        let crm = try #require(web["crm"] as? [String: Any])
        #expect(crm["status"] as? String == "approved")
        #expect(crm["clientId"] as? String == "client-7")
        #expect(crm["quoteNumber"] as? String == "GW-2026-7777")
        #expect((web["objects"] as? [Any])?.count == p.objects.count)
    }

    @Test func badInputIsAnError() {
        #expect(throws: WebInterop.InteropError.self) { _ = try WebInterop.shared.sharedFile(fromWebProject: Data("not json".utf8)) }
    }
}
