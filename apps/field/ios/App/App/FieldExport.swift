import Foundation
import WebKit

enum FieldExport {
    static let archiveLimit = 120 * 1024 * 1024
    private static let syncEndpoint = "/api/field-visits"

    static func captureFolderName(_ title: String) -> String {
        let cleaned = title.replacingOccurrences(of: #"[^a-zA-Z0-9._ -]+"#, with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
        if cleaned.isEmpty { return "property" }
        return String(cleaned.prefix(64)).trimmingCharacters(in: .whitespacesAndNewlines)
    }

    static func designFileName(_ title: String) -> String {
        "\(captureFolderName(title)).gwnative"
    }

    /// Where the package's local east/north meters are measured from: the house's center, or the visit's
    /// target when no house outline is known. The 3D views use the same origin for their camera positions.
    static func exportOrigin(visit: Visit, pack: JobPack?) -> Position {
        if let pts = FieldGeo.buildingsOnSite(visit, pack).first?.points, !pts.isEmpty {
            let sx = pts.reduce(0.0) { $0 + $1[0] }
            let sy = pts.reduce(0.0) { $0 + $1[1] }
            return [sx / Double(pts.count), sy / Double(pts.count)]
        }
        return visit.target
    }

    /// Writes the visit package ZIP. Its text files (metadata.json, context.md, zones.geojson, the design and
    /// elevation.json) come from the shared writer the web app uses (FieldPackageWriter); this adds the photos,
    /// memos and 3D views it lists.
    static func exportVisitZip(visit: Visit, pack: JobPack?, mediaURL: (String) throws -> URL, outURL: URL) async throws -> URL {
        let package = try await FieldPackageWriter.shared.write(visit: visit, pack: pack)
        let folder = package.folder + "/"
        var entries: [(String, Data)] = package.files.sorted { $0.key < $1.key }.map { (folder + $0.key, Data($0.value.utf8)) }
        for rel in package.media {
            let fileURL = try mediaURL(rel)
            if FileManager.default.fileExists(atPath: fileURL.path) {
                entries.append((folder + rel, try Data(contentsOf: fileURL)))
            }
        }
        let zipData = ZipWriter.archive(entries: entries)
        guard zipData.count <= archiveLimit else {
            throw NSError(domain: "FieldExport", code: 1, userInfo: [NSLocalizedDescriptionKey: "This visit exceeds the 120 MB handoff limit."])
        }
        try FileManager.default.createDirectory(at: outURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        try zipData.write(to: outURL, options: .atomic)
        return outURL
    }

    static func validateServer(_ input: String) throws -> String {
        guard let url = URL(string: input.trimmingCharacters(in: .whitespacesAndNewlines)),
              url.scheme?.lowercased() == "https",
              let host = url.host, !host.isEmpty,
              url.user == nil, url.password == nil,
              (url.path.isEmpty || url.path == "/"),
              url.query == nil, url.fragment == nil else {
            throw NSError(domain: "FieldSync", code: 1, userInfo: [NSLocalizedDescriptionKey: "Enter the HTTPS address of the Landscape Logics server, with no path."])
        }
        return "https://\(host)\(url.port.map { ":\($0)" } ?? "")"
    }

    static func readInbox(server: String, key: String) async throws -> [InboxEntry] {
        var req = URLRequest(url: URL(string: server + syncEndpoint)!, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30)
        req.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
        let (data, resp) = try await URLSession.shared.data(for: req)
        let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
        guard code == 200 else {
            throw NSError(domain: "FieldSync", code: code, userInfo: [NSLocalizedDescriptionKey: "Landscape Logics responded with HTTP \(code)."])
        }
        return try JSONDecoder().decode([InboxEntry].self, from: data)
    }

    static func uploadVisitZip(server: String, key: String, visitId: String, revision: Int, zipURL: URL) async throws -> Int {
        var req = URLRequest(url: URL(string: "\(server)\(syncEndpoint)/\(visitId)/\(revision)")!, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 90)
        req.httpMethod = "PUT"
        req.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
        req.setValue("application/zip", forHTTPHeaderField: "Content-Type")
        let body = try Data(contentsOf: zipURL)
        let (data, resp) = try await URLSession.shared.upload(for: req, from: body)
        let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
        guard code == 200 else {
            throw NSError(domain: "FieldSync", code: code, userInfo: [NSLocalizedDescriptionKey: "Landscape Logics responded with HTTP \(code)."])
        }
        let obj = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        return obj?["revision"] as? Int ?? 0
    }

    static func downloadInboxZip(server: String, key: String, entry: InboxEntry, dest: URL) async throws -> URL {
        var req = URLRequest(url: URL(string: "\(server)\(syncEndpoint)/\(entry.id)/\(entry.revision)")!, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 90)
        req.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
        let (data, resp) = try await URLSession.shared.data(for: req)
        let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
        guard code == 200 else {
            throw NSError(domain: "FieldSync", code: code, userInfo: [NSLocalizedDescriptionKey: "Landscape Logics responded with HTTP \(code)."])
        }
        try FileManager.default.createDirectory(at: dest.deletingLastPathComponent(), withIntermediateDirectories: true)
        try data.write(to: dest, options: .atomic)
        return dest
    }
}

// MARK: - Pure Swift Standard PKZIP Writer (zero external dependencies)

enum ZipWriter {
    private static let crcTable: [UInt32] = (0..<256).map { i -> UInt32 in
        var c = UInt32(i)
        for _ in 0..<8 { c = (c & 1) != 0 ? (0xEDB88320 ^ (c >> 1)) : (c >> 1) }
        return c
    }

    private static func crc32(_ data: Data) -> UInt32 {
        var crc: UInt32 = 0xFFFFFFFF
        for byte in data {
            crc = crcTable[Int((crc ^ UInt32(byte)) & 0xFF)] ^ (crc >> 8)
        }
        return crc ^ 0xFFFFFFFF
    }

    static func archive(entries: [(String, Data)]) -> Data {
        var out = Data()
        var central = Data()
        for (name, payload) in entries {
            let nameData = Data(name.utf8)
            let crc = crc32(payload)
            let size = UInt32(payload.count)
            let localOffset = UInt32(out.count)

            // Local file header
            appendU32(&out, 0x04034B50)
            appendU16(&out, 20) // version needed
            appendU16(&out, 0x0800) // UTF-8 flag
            appendU16(&out, 0) // method: STORE
            appendU16(&out, 0) // mod time
            appendU16(&out, 0) // mod date
            appendU32(&out, crc)
            appendU32(&out, size)
            appendU32(&out, size)
            appendU16(&out, UInt16(nameData.count))
            appendU16(&out, 0) // extra length
            out.append(nameData)
            out.append(payload)

            // Central directory header
            appendU32(&central, 0x02014B50)
            appendU16(&central, 20)
            appendU16(&central, 20)
            appendU16(&central, 0x0800)
            appendU16(&central, 0)
            appendU16(&central, 0)
            appendU16(&central, 0)
            appendU32(&central, crc)
            appendU32(&central, size)
            appendU32(&central, size)
            appendU16(&central, UInt16(nameData.count))
            appendU16(&central, 0)
            appendU16(&central, 0)
            appendU16(&central, 0)
            appendU16(&central, 0)
            appendU32(&central, 0)
            appendU32(&central, localOffset)
            central.append(nameData)
        }
        let cdOffset = UInt32(out.count)
        let cdSize = UInt32(central.count)
        out.append(central)

        // End of central directory
        appendU32(&out, 0x06054B50)
        appendU16(&out, 0)
        appendU16(&out, 0)
        appendU16(&out, UInt16(entries.count))
        appendU16(&out, UInt16(entries.count))
        appendU32(&out, cdSize)
        appendU32(&out, cdOffset)
        appendU16(&out, 0)
        return out
    }

    private static func appendU16(_ d: inout Data, _ v: UInt16) {
        var le = v.littleEndian
        withUnsafeBytes(of: &le) { d.append(contentsOf: $0) }
    }

    private static func appendU32(_ d: inout Data, _ v: UInt32) {
        var le = v.littleEndian
        withUnsafeBytes(of: &le) { d.append(contentsOf: $0) }
    }
}

/// The shared visit-package writer (apps/field src/field/files.ts visitPackageText), run in the bundled engine
/// page (Google3D/google3d.html, which also renders the Google 3D views) in a web view that is never shown.
/// Web, iPhone and Android packages come from the same code, so they match.
@MainActor
final class FieldPackageWriter: NSObject, WKScriptMessageHandler {
    static let shared = FieldPackageWriter()
    struct Package { var folder: String; var files: [String: String]; var media: [String] }

    private var webView: WKWebView?
    private var ready = false

    func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage) {
        if (message.body as? [String: Any])?["type"] as? String == "ready" { ready = true }
    }

    private func pageReady() async throws -> WKWebView {
        if let webView, ready { return webView }
        guard let page = Field3D.googlePageURL else {
            throw NSError(domain: "FieldExport", code: 2, userInfo: [NSLocalizedDescriptionKey:
                "This build of Field doesn’t include its engine page (Google3D/google3d.html). Build it with npm run build:native."])
        }
        let view: WKWebView
        if let webView { view = webView } else {
            let config = WKWebViewConfiguration()
            config.websiteDataStore = .nonPersistent()
            config.userContentController.add(self, name: "gw")
            view = WKWebView(frame: CGRect(x: 0, y: 0, width: 16, height: 16), configuration: config)
            webView = view
        }
        ready = false
        view.loadFileURL(page, allowingReadAccessTo: page.deletingLastPathComponent())
        for _ in 0..<300 where !ready { try await Task.sleep(nanoseconds: 100_000_000) }
        guard ready else {
            webView = nil
            throw NSError(domain: "FieldExport", code: 3, userInfo: [NSLocalizedDescriptionKey: "Field’s engine page didn’t start."])
        }
        return view
    }

    func write(visit: Visit, pack: JobPack?) async throws -> Package {
        let view = try await pageReady()
        let visitJSON = String(decoding: try JSONEncoder().encode(visit), as: UTF8.self)
        let packJSON = try pack.map { String(decoding: try JSONEncoder().encode($0), as: UTF8.self) }
        let result = try await view.callAsyncJavaScript(
            "return window.gwFieldPackage(visit, pack)",
            arguments: ["visit": visitJSON, "pack": packJSON ?? NSNull()], contentWorld: .page)
        guard let text = result as? String,
              let obj = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any] else {
            throw NSError(domain: "FieldExport", code: 4, userInfo: [NSLocalizedDescriptionKey: "Field’s engine page gave no package."])
        }
        if let error = obj["error"] as? String {
            throw NSError(domain: "FieldExport", code: 5, userInfo: [NSLocalizedDescriptionKey: error])
        }
        guard let folder = obj["folder"] as? String, let files = obj["files"] as? [String: String] else {
            throw NSError(domain: "FieldExport", code: 4, userInfo: [NSLocalizedDescriptionKey: "Field’s engine page gave no package."])
        }
        return Package(folder: folder, files: files, media: obj["media"] as? [String] ?? [])
    }
}
