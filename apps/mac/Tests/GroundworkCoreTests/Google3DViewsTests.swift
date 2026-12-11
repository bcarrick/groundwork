import Foundation
import Testing
@testable import GroundworkCore

/// Google 3D views on the Mac: the bundled page is in the build, the counts match the shared plan
/// (packages/studio orbit3d.ts), and the views lead the yard work in the prompt and start images.
@Suite struct Google3DViewsTests {
    @Test func pageIsBundled() throws {
        let dir = try #require(Google3DViews.resourceDir)
        for f in ["index.html", "google3d.js", "draco_wasm_wrapper.js", "draco_decoder.wasm"] {
            #expect(FileManager.default.fileExists(atPath: dir.appendingPathComponent(f).path), "\(f)")
        }
        let js = try String(contentsOf: dir.appendingPathComponent("google3d.js"), encoding: .utf8)
        #expect(js.contains("Groundwork3D"))
    }

    @Test @MainActor func plannedCountsMatchTheSharedPlan() {
        #expect([CaptureOptions.Coverage.quick, .standard, .detailed].map(Google3DViews.plannedCount) == [16, 28, 44])
        var o = CaptureOptions()
        let before = PropertyCaptureEngine.estimatedImages(o)
        o.google3d = true
        #expect(PropertyCaptureEngine.estimatedImages(o) == before + 28)
    }

    @Test func promptAndStartImagesUseGoogleViews() {
        var r = PropertyReport(address: "1 Test Lane", resolvedAddress: "1 Test Lane", lat: 43.2, lon: -77.5, createdAt: Date(timeIntervalSince1970: 1_800_000_000))
        r.images = [
            CapturedImage(file: "aerial/esri_top_down.jpg", source: "Esri", kind: "aerial", description: "aerial", key: true),
            CapturedImage(file: "3d-orbit/orbit_d120_tilt35_h000.jpg", source: "Apple Maps 3D Flyover", kind: "orbit", description: "flyover", key: true),
            CapturedImage(file: "3d-orbit/orbit_yard_d060_tilt60_h000.jpg", source: "Google Photorealistic 3D Tiles", kind: "orbit", description: "yard",
                          headingDeg: 0, lookDownDeg: 60, distanceM: 60, camera: [0, -30, 52], fovDeg: 45, key: true),
        ]
        #expect(r.surveyPrompt().contains("3d-orbit/orbit_yard_*"))
        let prompt = r.buildPrompt()
        #expect(prompt.contains("Groundwork tools"))
        #expect(!(r.surveyPrompt() + prompt).lowercased().contains("blender"))
        let start = r.startImages().map(\.file)
        #expect(start.firstIndex(of: "3d-orbit/orbit_yard_d060_tilt60_h000.jpg")! < start.firstIndex(of: "3d-orbit/orbit_d120_tilt35_h000.jpg")!)
    }
}
