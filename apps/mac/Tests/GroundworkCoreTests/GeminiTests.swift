import Foundation
import Testing
@testable import GroundworkCore

/// Answers generateContent calls from a script: (status, body) per call, recording each request.
final class FakeGemini: CloudHTTP, @unchecked Sendable {
    var replies: [(Int, String)]
    private(set) var requests: [URLRequest] = []
    init(_ replies: [(Int, String)]) { self.replies = replies }
    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        requests.append(request)
        let (status, body) = replies.isEmpty ? (500, "no more replies") : replies.removeFirst()
        return (Data(body.utf8), HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: nil)!)
    }
    func body(_ i: Int) -> [String: Any] { (try? JSONSerialization.jsonObject(with: requests[i].httpBody!)) as? [String: Any] ?? [:] }
    var models: [String] { requests.map { $0.url!.lastPathComponent.replacingOccurrences(of: ":generateContent", with: "") } }
}

private func answer(_ json: String) -> (Int, String) {
    let escaped = String(data: try! JSONSerialization.data(withJSONObject: [json], options: []), encoding: .utf8)!.dropFirst().dropLast()
    return (200, #"{"candidates":[{"content":{"parts":[{"text":\#(escaped)}]}}]}"#)
}

private func freshModels() -> GeminiModels {
    let d = UserDefaults(suiteName: "gemini-tests-\(UUID().uuidString)")!
    return GeminiModels(defaults: d)
}

@Suite struct GeminiTests {
    @Test func requestsMatchTheWebSDK() async throws {
        let fake = FakeGemini([answer(#"{"ok":true}"#)])
        let text = try await Gemini.generate(GeminiRequest(model: AIRules.buildModel, system: "rules", schema: ["type": "object"],
                                                           contents: [GeminiContent(role: "user", parts: [.text("hi"), .image(Data([1, 2]), mime: "image/png")])]), http: fake)
        #expect(text == #"{"ok":true}"#)
        let r = fake.requests[0]
        #expect(r.url!.absoluteString == "https://firebasevertexai.googleapis.com/v1beta/projects/\(CloudConfig.aiProjectID)/models/\(AIRules.buildModel):generateContent")
        #expect(r.value(forHTTPHeaderField: "x-goog-api-key") == CloudConfig.aiAPIKey)
        let b = fake.body(0)
        #expect((b["systemInstruction"] as? [String: Any])?["role"] as? String == "system")
        let config = try #require(b["generationConfig"] as? [String: Any])
        #expect(config["responseMimeType"] as? String == "application/json")
        #expect((config["thinkingConfig"] as? [String: Any])?["thinkingLevel"] as? String == "LOW", "the build model thinks LOW")
        let parts = ((b["contents"] as? [[String: Any]])?.first?["parts"] as? [[String: Any]]) ?? []
        #expect(parts.count == 2 && (parts[1]["inlineData"] as? [String: Any])?["data"] as? String == "AQI=")
    }

    @Test func flashLiteGetsNoThinkingLevel() async throws {
        let fake = FakeGemini([answer("{}")])
        _ = try await Gemini.generate(GeminiRequest(model: AIRules.defaultModel, system: "", schema: [:], contents: []), http: fake)
        #expect((fake.body(0)["generationConfig"] as? [String: Any])?["thinkingConfig"] == nil)
    }

    @Test func aDailyLimitMovesToTheNextModelAndIsRemembered() async throws {
        let models = freshModels()
        let fake = FakeGemini([
            (429, #"{"error":{"code":429,"message":"You exceeded your current quota. Quota exceeded for metric: generate_content_free_tier_requests, limit: 20, model: x. GenerateRequestsPerDayPerProjectPerModel. Please retry in 3h15m13.06s.","status":"RESOURCE_EXHAUSTED"}}"#),
            answer("{}"),
        ])
        var switched: [String] = []
        let (_, used) = try await models.withFallback(onSwitch: { from, to, why in switched.append("\(from)>\(to):\(why)") }) { model in
            try await Gemini.generate(GeminiRequest(model: model, system: "", schema: [:], contents: []), http: fake)
        }
        let first = AIRules.defaultModel
        #expect(fake.models.first == first && used != first)
        #expect(switched == ["\(first)>\(used):daily"])
        #expect(!models.order().contains(first), "the used-up model is skipped until it resets")
        let reset = try #require(models.exhaustedUntil()[first]).timeIntervalSinceNow
        #expect(abs(reset - 11713) < 60, "remembered for the 3h15m Google gave")
    }

    @Test func aBriefRateLimitIsWaitedOutOnce() async throws {
        let models = freshModels()
        let fake = FakeGemini([(429, #"{"error":{"code":429,"message":"Resource exhausted. Please retry in 7s.","status":"RESOURCE_EXHAUSTED"}}"#), answer("{}")])
        var slept: [Double] = []
        let (_, used) = try await models.withFallback(sleep: { slept.append($0) }) { model in
            try await Gemini.generate(GeminiRequest(model: model, system: "", schema: [:], contents: []), http: fake)
        }
        #expect(slept == [7] && used == AIRules.defaultModel && fake.models.count == 2)
    }

    @Test func billingStopsEverything() async throws {
        let models = freshModels()
        let fake = FakeGemini([(400, #"{"error":{"message":"Your prepayment credits are depleted.","status":"FAILED_PRECONDITION"}}"#)])
        await #expect(throws: GeminiError.self) {
            _ = try await models.withFallback { model in try await Gemini.generate(GeminiRequest(model: model, system: "", schema: [:], contents: []), http: fake) }
        }
        #expect(fake.models.count == 1)
    }

    @Test func errorsAreExplainedWithTheSharedMessages() {
        let e = GeminiError(message: #"[429 too many requests] {"error":{"message":"Quota exceeded. GenerateRequestsPerDayPerProjectPerModel limit: 500. Please retry in 2h0m0s."}}"#, model: "m")
        #expect(e.localizedDescription.hasPrefix("Gemini's daily free limit (500 requests a day) is used up."))
    }

    @Test func promptsComeFromTheSharedRules() {
        #expect(AIRules.designRules.hasPrefix("You are the design assistant inside Landscape Logics"))
        #expect(AIRules.editTools.contains("add_object") && AIRules.reviewPasses == 2)
        let build = AIRules.buildPromptText(instructions: "Add a patio", designText: "D", catalog: "C", prices: "P", budgetNote: "")
        #expect(build.contains("TASK:\nAdd a patio") && build.contains("TOOL REFERENCE (args_json must match these):\nadd_object:"))
        #expect(AIRules.priceList([:]).hasPrefix("PRICE LIST (installed USD, used for the estimate):"))
        #expect(AIRules.catalogDigest(zone: 6).contains("PLANTS (hardy in zone 6)"))
        let plan = ProposalPlan(brief: "B", options: [ProposalOption(tier: .better, name: "Patio Retreat", summary: "S", scope: ["12x16 patio"], budget: 18000)])
        let text = AIRules.optionInstructions(plan: plan, option: plan.options[0], customerInput: "wants shade")
        #expect(text.contains("Option: Patio Retreat (better). S") && text.contains("Target installed cost: about $18,000."))
        #expect(AIRules.isOverBudget(newWork: 11001, budget: 10000) && !AIRules.isOverBudget(newWork: 11000, budget: 10000))
    }
}
