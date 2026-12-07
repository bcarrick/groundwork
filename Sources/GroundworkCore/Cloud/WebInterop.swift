// Runs the web app's own project conversion code on the Mac, through JavaScriptCore, so the three apps share one
// implementation: Resources/web-interop.js is generated from the web app (npm run interop:native there) and defines
// GroundworkInterop.toSharedFile, .fromSharedFile and .metaFromProject.
//
// The cloud stores projects in the web app's own shape; this converts them to the shared .gwnative shape this app
// reads (and back), and builds the summary each cloud record carries.

import Foundation
import JavaScriptCore

public final class WebInterop: @unchecked Sendable {
    public static let shared = WebInterop()

    public enum InteropError: LocalizedError, Equatable {
        case missingScript
        case script(String)
        public var errorDescription: String? {
            switch self {
            case .missingScript: "The web app’s conversion code (web-interop.js) is missing from Groundwork."
            case .script(let message): "Couldn’t convert the project: \(message)"
            }
        }
    }

    private let queue = DispatchQueue(label: "app.groundwork.native.web-interop")
    // Touched only on `queue`.
    private var context: JSContext?
    private var functions: [String: JSValue] = [:]

    public init() {}

    /// A project in the web app's shape (as stored in the cloud) as a shared .gwnative file.
    public func sharedFile(fromWebProject json: Data) throws -> Data {
        try call("toSharedFile", json)
    }

    /// A shared .gwnative file in the web app's shape, for the cloud.
    public func webProject(fromSharedFile data: Data) throws -> Data {
        try call("fromSharedFile", data)
    }

    /// The summary a cloud record carries (ProjectMeta), for a project in the web app's shape.
    public func meta(ofWebProject json: Data) throws -> [String: Any] {
        let data = try call("metaFromProject", json)
        guard let object = try JSONSerialization.jsonObject(with: data) as? [String: Any] else { throw InteropError.script("bad summary") }
        return object
    }

    private func call(_ name: String, _ input: Data) throws -> Data {
        try queue.sync {
            let fn = try function(name)
            let context = fn.context!
            context.exception = nil
            let result = fn.call(withArguments: [String(decoding: input, as: UTF8.self)])
            if let exception = context.exception {
                context.exception = nil
                throw InteropError.script(exception.toString() ?? "unknown error")
            }
            guard let text = result?.toString(), result?.isString == true else { throw InteropError.script("no result") }
            return Data(text.utf8)
        }
    }

    /// A wrapper that parses its JSON argument, calls GroundworkInterop[name], and returns the result as JSON.
    private func function(_ name: String) throws -> JSValue {
        if let fn = functions[name] { return fn }
        let context = try loadedContext()
        guard let fn = context.evaluateScript("(function (text) { return JSON.stringify(GroundworkInterop.\(name)(JSON.parse(text))); })"),
              context.exception == nil else {
            throw InteropError.script(context.exception?.toString() ?? "can’t call \(name)")
        }
        functions[name] = fn
        return fn
    }

    private func loadedContext() throws -> JSContext {
        if let context { return context }
        guard let url = Bundle.main.url(forResource: "web-interop", withExtension: "js")
            ?? Bundle.module.url(forResource: "Resources/web-interop", withExtension: "js"),
            let script = try? String(contentsOf: url, encoding: .utf8) else { throw InteropError.missingScript }
        guard let context = JSContext() else { throw InteropError.script("JavaScriptCore isn’t available") }
        context.evaluateScript(script, withSourceURL: url)
        if let exception = context.exception {
            throw InteropError.script(exception.toString() ?? "the script failed to load")
        }
        guard context.objectForKeyedSubscript("GroundworkInterop")?.isObject == true else { throw InteropError.script("GroundworkInterop isn’t defined") }
        self.context = context
        return context
    }
}
