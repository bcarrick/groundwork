// Gemini through Firebase AI Logic (the Gemini Developer API backend) over REST, as the web app's Firebase SDK
// calls it (firebase/ai there): the AI project's public key, no App Check (the web app sets none on that project).
//
//   POST https://firebasevertexai.googleapis.com/v1beta/projects/{aiProject}/models/{model}:generateContent
//
// The model fallback follows the web app's withFallback() in src/ai/gemini.ts: a model whose daily free pool is
// used up is remembered until it resets and the next one is tried; a brief rate limit is waited out once; a
// timeout moves on; billing errors stop everything.

import Foundation

public enum GeminiPart: Sendable {
    case text(String)
    case image(Data, mime: String)

    var json: [String: Any] {
        switch self {
        case .text(let t): ["text": t]
        case .image(let d, let mime): ["inlineData": ["mimeType": mime, "data": d.base64EncodedString()]]
        }
    }
}

public struct GeminiContent: Sendable {
    public var role: String
    public var parts: [GeminiPart]

    public init(role: String, parts: [GeminiPart]) {
        self.role = role
        self.parts = parts
    }

    var json: [String: Any] { ["role": role, "parts": parts.map(\.json)] }
}

/// A refused or failed request. `message` carries the HTTP status and Google's whole answer, which the shared rules
/// read (rate limits, retry delays, billing).
public struct GeminiError: LocalizedError, Sendable {
    public let message: String
    public let model: String
    public var errorDescription: String? { AIRules.explain(message, model: model) }
}

public struct GeminiStopped: Error, Sendable {}

public struct GeminiRequest: @unchecked Sendable {
    public var model: String
    public var system: String
    public var schema: Any
    public var contents: [GeminiContent]

    public init(model: String, system: String, schema: Any, contents: [GeminiContent]) {
        self.model = model
        self.system = system
        self.schema = schema
        self.contents = contents
    }
}

public enum Gemini {
    static let host = "https://firebasevertexai.googleapis.com/v1beta"

    /// One generateContent call; returns the reply's text (the JSON the schema asks for).
    public static func generate(_ r: GeminiRequest, http: CloudHTTP) async throws -> String {
        var config: [String: Any] = ["responseMimeType": "application/json", "responseSchema": r.schema]
        // Full Flash thinks long by default and can hit Google's ~3 min deadline; Flash-Lite takes no thinking level.
        if r.model == AIRules.buildModel { config["thinkingConfig"] = ["thinkingLevel": "LOW"] }
        let body: [String: Any] = [
            "contents": r.contents.map(\.json),
            "systemInstruction": ["role": "system", "parts": [["text": r.system]]],
            "generationConfig": config,
        ]
        var request = URLRequest(url: URL(string: "\(host)/projects/\(CloudConfig.aiProjectID)/models/\(r.model):generateContent")!)
        request.httpMethod = "POST"
        request.timeoutInterval = 180
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(CloudConfig.aiAPIKey, forHTTPHeaderField: "x-goog-api-key")
        request.setValue("groundwork-native fire/rest", forHTTPHeaderField: "x-goog-api-client")
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        let data: Data, response: HTTPURLResponse
        do {
            (data, response) = try await http.send(request)
        } catch let e as URLError where e.code == .timedOut {
            throw GeminiError(message: "Timeout has expired (\(e.localizedDescription))", model: r.model)
        } catch {
            throw GeminiError(message: error.localizedDescription, model: r.model)
        }
        let raw = String(decoding: data, as: UTF8.self)
        guard (200..<300).contains(response.statusCode) else {
            let status = HTTPURLResponse.localizedString(forStatusCode: response.statusCode)
            throw GeminiError(message: "[\(response.statusCode) \(status)] \(raw.prefix(4000))", model: r.model)
        }
        let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
        let parts = ((json["candidates"] as? [[String: Any]])?.first?["content"] as? [String: Any])?["parts"] as? [[String: Any]] ?? []
        let text = parts.filter { $0["thought"] as? Bool != true }.compactMap { $0["text"] as? String }.joined()
        guard !text.isEmpty else {
            let reason = (json["candidates"] as? [[String: Any]])?.first?["finishReason"] as? String
                ?? (json["promptFeedback"] as? [String: Any])?["blockReason"] as? String ?? "no text"
            throw GeminiError(message: "Gemini returned no answer (\(reason)).", model: r.model)
        }
        return text
    }
}

/// Which models to try and which are used up for the day (kept across launches, like the web app's localStorage).
public final class GeminiModels: @unchecked Sendable {
    public static let shared = GeminiModels()

    private let defaults: UserDefaults
    private let now: () -> Date
    static let overrideKey = "groundwork.aiModel"
    static let exhaustedKey = "groundwork.aiExhausted"

    public init(defaults: UserDefaults = .standard, now: @escaping () -> Date = Date.init) {
        self.defaults = defaults
        self.now = now
    }

    /// A per-Mac model override (defaults write … groundwork.aiModel), else the shared default.
    public var preferred: String {
        let o = defaults.string(forKey: Self.overrideKey)?.trimmingCharacters(in: .whitespaces) ?? ""
        return o.isEmpty ? AIRules.defaultModel : o
    }

    var hasOverride: Bool { !(defaults.string(forKey: Self.overrideKey)?.trimmingCharacters(in: .whitespaces).isEmpty ?? true) }

    /// model → when its pool resets, for models still used up.
    func exhaustedUntil() -> [String: Date] {
        let all = defaults.dictionary(forKey: Self.exhaustedKey) as? [String: Double] ?? [:]
        let t = now().timeIntervalSince1970
        return all.filter { $0.value > t }.mapValues { Date(timeIntervalSince1970: $0) }
    }

    func markExhausted(_ model: String, seconds: Double) {
        var all = exhaustedUntil().mapValues(\.timeIntervalSince1970)
        all[model] = now().timeIntervalSince1970 + seconds
        defaults.set(all, forKey: Self.exhaustedKey)
    }

    /// Models to try, preferred first (`prefer` unless overridden), skipping used-up ones.
    public func order(prefer: String? = nil) -> [String] {
        let first = prefer.flatMap { hasOverride ? nil : $0 } ?? preferred
        let all = [first] + AIRules.fallbackModels.filter { $0 != first }
        let out = exhaustedUntil()
        let ready = all.filter { out[$0] == nil }
        // Everything used up: try the one that resets first, so the error shows a real retry time.
        return ready.isEmpty ? Array(all.sorted { (out[$0] ?? .distantPast) < (out[$1] ?? .distantPast) }.prefix(1)) : ready
    }

    public enum SwitchReason: String, Sendable { case daily, busy, timeout }

    /// Runs `call` on the first model with quota left, moving on as the web app does. Returns the result and model.
    public func withFallback<T>(
        prefer: String? = nil,
        sleep: (Double) async throws -> Void = { try await Task.sleep(for: .seconds($0)) },
        onSwitch: (String, String, SwitchReason) -> Void = { _, _, _ in },
        onWait: (String, Int) -> Void = { _, _ in },
        _ call: (String) async throws -> T
    ) async throws -> (T, String) {
        var lastError: Error?
        var previous: String?
        var why = SwitchReason.busy
        for model in order(prefer: prefer) {
            if let previous { onSwitch(previous, model, why) }
            var attempt = 0
            while true {
                do {
                    return (try await call(model), model)
                } catch let e as GeminiError {
                    let msg = e.message
                    if AIRules.isBillingError(msg) { throw e }
                    if AIRules.isTimeout(msg) { lastError = e; why = .timeout; break }
                    guard AIRules.isRateLimit(msg) || AIRules.isUnavailable(msg) else { throw e }
                    lastError = e
                    if AIRules.isDailyQuota(msg) {
                        markExhausted(model, seconds: AIRules.retrySeconds(msg) ?? 6 * 3600)
                        why = .daily
                        break
                    }
                    let secs = AIRules.retrySeconds(msg)
                    if attempt == 0 && (secs == nil || secs! <= 30) {
                        let wait = Int(min(30, max(5, (secs ?? 10).rounded(.up))))
                        onWait(model, wait)
                        try await sleep(Double(wait))
                        attempt += 1
                        continue
                    }
                    markExhausted(model, seconds: max(120, min(secs ?? 0, 15 * 60)))
                    why = .busy
                    break
                }
            }
            previous = model
        }
        throw lastError ?? GeminiError(message: "No Gemini model is available.", model: preferred)
    }
}
