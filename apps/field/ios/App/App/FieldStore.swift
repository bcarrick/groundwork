import Combine
import Foundation
import SwiftUI
import UIKit

enum FieldPage {
    case visits, setup, workspace, settings, privacy, inbox
}

enum WorkspaceTab: String, CaseIterable, Identifiable {
    case map, photos, notes, pack
    var id: String { rawValue }
    var label: String {
        switch self {
        case .map: return "Site map"
        case .photos: return "Photos"
        case .notes: return "Notes"
        case .pack: return "Job pack"
        }
    }
}

struct DraftFeature {
    var kind: ZoneKind = .bed
    var name: String = ""
    var points: [Position] = []
    var gps: Bool = false
    var accuracy: Double? = nil
}

private struct PersistedIndex: Codable {
    var selected: String?
    var appearance: AppearanceMode
    var serverUrl: String
    var teamKey: String
    // Older builds saved a Google Maps key here as "googleKey". Decoding skips it now, so the next save drops it.
    var visits: [Visit]
}

@MainActor
final class FieldStore: ObservableObject {
    @Published var page: FieldPage = .visits
    @Published var tab: WorkspaceTab = .map
    @Published var visits: [Visit] = []
    @Published var activeId: String?
    @Published var activePack: JobPack?
    @Published var selectedZoneId: String?
    @Published var draft: DraftFeature?
    @Published var walkPerimeter = false
    @Published var useEsriLayer = false

    @Published var appearance: AppearanceMode = .system
    @Published var serverUrl: String = ""
    @Published var teamKey: String = ""
    /// The 3D views capture in progress: its source, status, latest view and the Google page running it.
    @Published var views3DSource: String?
    @Published var views3DStatus = ""
    @Published var views3DPreview: UIImage?
    @Published var google3D: Google3DCapture?
    @Published var views3DKeyPending = false
    private var views3DCancelled = false

    @Published var candidates: [ParcelCandidate] = []
    @Published private(set) var addressResults: [AddressCandidate] = []
    @Published private(set) var addressSuggestions: [FieldGis.AddressSuggestion] = []
    @Published private(set) var addressStatus = ""
    private var addressTask: Task<Void, Never>?
    @Published var inboxEntries: [InboxEntry] = []

    @Published var bannerText: String = ""
    @Published var bannerWarning: Bool = false
    @Published var busyText: String = ""
    @Published var shareURL: URL?

    let location = FieldLocationManager()
    let network = FieldNetworkMonitor()
    let audio = FieldAudioRecorder()

    private let rootDir: URL
    private var cancellables = Set<AnyCancellable>()
    private var autoLookupDone = false
    private var lastGpsTraceTime: Double = 0
    private var activeMemoId: String?
    private var activeMemoZoneId: String?
    private var cloudSyncRunning = false
    private var cloudSyncRequested = false
    @Published var cloudAccount: String?

    var activeVisit: Visit? {
        guard let activeId else { return nil }
        return visits.first(where: { $0.id == activeId })
    }

    var pendingSyncCount: Int {
        let account = FieldCrm.cloudUserID
        let hasTeamServer = !teamKey.isEmpty && !serverUrl.isEmpty
        return visits.filter { visit in
            guard visit.practice != true else { return false }
            if let owner = visit.cloudSyncOwner {
                return owner == account && (visit.cloudSyncedRevision ?? 0) < visit.revision
            }
            return hasTeamServer && (visit.syncedRevision ?? 0) < visit.revision
        }.count
    }

    init() {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? FileManager.default.temporaryDirectory
        rootDir = base.appendingPathComponent("native-field", isDirectory: true)
        try? FileManager.default.createDirectory(at: rootDir, withIntermediateDirectories: true)
        loadIndex()

        location.$fix
            .receive(on: RunLoop.main)
            .sink { [weak self] fix in
                guard let self, let fix else { return }
                self.handleFix(fix)
            }
            .store(in: &cancellables)

        network.$isOnline
            .receive(on: RunLoop.main)
            .sink { [weak self] online in
                if online { self?.triggerAutoSync() }
            }
            .store(in: &cancellables)

        audio.objectWillChange
            .sink { [weak self] in self?.objectWillChange.send() }
            .store(in: &cancellables)

        location.start()
    }

    private var indexURL: URL { rootDir.appendingPathComponent("visits.json") }

    private func loadIndex() {
        guard let data = try? Data(contentsOf: indexURL),
              let doc = try? JSONDecoder().decode(PersistedIndex.self, from: data) else { return }
        visits = doc.visits
        appearance = doc.appearance
        serverUrl = doc.serverUrl
        teamKey = doc.teamKey
        if let sel = doc.selected, visits.contains(where: { $0.id == sel }) {
            activeId = sel
            activePack = loadPack(visitId: sel)
            page = .workspace
        }
    }

    func saveIndex() {
        let doc = PersistedIndex(
            selected: activeId,
            appearance: appearance,
            serverUrl: serverUrl,
            teamKey: teamKey,
            visits: visits
        )
        if let data = try? JSONEncoder().encode(doc) {
            try? data.write(to: indexURL, options: .atomic)
        }
    }

    func mediaURL(visitId: String, relative: String) throws -> URL {
        guard visitId.range(of: #"^[a-fA-F0-9-]{36}$"#, options: .regularExpression) != nil,
              relative.range(of: #"^(photos|memos|maps|3d-orbit)/[a-zA-Z0-9_.-]+$"#, options: .regularExpression) != nil,
              !relative.contains("..") else {
            throw NSError(domain: "FieldStore", code: 1, userInfo: [NSLocalizedDescriptionKey: "Invalid visit media path."])
        }
        let url = rootDir.appendingPathComponent(visitId, isDirectory: true).appendingPathComponent(relative)
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        return url
    }

    func loadPack(visitId: String) -> JobPack? {
        let url = rootDir.appendingPathComponent(visitId, isDirectory: true).appendingPathComponent("pack.json")
        guard let data = try? Data(contentsOf: url) else { return nil }
        return try? JSONDecoder().decode(JobPack.self, from: data)
    }

    func savePack(visitId: String, pack: JobPack) {
        let dir = rootDir.appendingPathComponent(visitId, isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        if let data = try? JSONEncoder().encode(pack) {
            try? data.write(to: dir.appendingPathComponent("pack.json"), options: .atomic)
        }
    }

    func updateActiveVisit(_ mutate: (inout Visit) -> Void) {
        guard let activeId, let idx = visits.firstIndex(where: { $0.id == activeId }) else { return }
        mutate(&visits[idx])
        visits[idx].revision += 1
        visits[idx].updated = Date().timeIntervalSince1970 * 1000.0
        saveIndex()
        if visits[idx].cloudSyncOwner != nil { triggerCloudSync() }
    }

    func setBanner(_ msg: String, warning: Bool = false) {
        bannerText = msg
        bannerWarning = warning
    }

    func syncLabel(for visit: Visit) -> String {
        if visit.practice ?? false { return "Training only" }
        if visit.cloudSyncOwner != nil {
            return (visit.cloudSyncedRevision ?? 0) >= visit.revision ? "Synced to Studio" : "Queued for cloud sync"
        }
        if teamKey.isEmpty || serverUrl.isEmpty { return "Saved on device" }
        if (visit.syncedRevision ?? 0) >= visit.revision { return "Synced" }
        return network.isOnline ? "Queued for sync" : "Offline · queued"
    }

    func go(_ next: FieldPage) {
        if page == .setup && next != .setup { resetAddressLookup() }
        if next == .setup { candidates = [] }
        page = next
        if next == .visits {
            activeId = nil
            saveIndex()
        }
        bannerText = ""
    }

    func openVisit(_ visit: Visit) {
        if page == .setup { resetAddressLookup() }
        activeId = visit.id
        activePack = loadPack(visitId: visit.id)
        selectedZoneId = nil
        draft = nil
        walkPerimeter = false
        tab = .map
        page = .workspace
        bannerText = ""
        saveIndex()
    }

    func openPracticeVisit() {
        if let existing = visits.first(where: { $0.practice ?? false }) {
            openVisit(existing)
            return
        }
        let (visit, pack) = FieldGeo.makePracticeVisit()
        visits.append(visit)
        savePack(visitId: visit.id, pack: pack)
        openVisit(visit)
    }

    // MARK: - Location & Auto-Lookup / GPS Trace

    private func handleFix(_ fix: Fix) {
        if page == .workspace, let visit = activeVisit, !(visit.practice ?? false),
           var d = draft, d.gps {
            if fix.time > lastGpsTraceTime && fix.accuracy <= 12.0 && FieldGeo.distance(visit.target, fix.point) <= 500.0 && d.points.count < 400 {
                let minStep = max(1.2, min(4.0, fix.accuracy * 0.4))
                if d.points.last == nil || FieldGeo.distance(d.points.last!, fix.point) >= minStep {
                    lastGpsTraceTime = fix.time
                    d.points.append(fix.point)
                    d.accuracy = max(d.accuracy ?? 0, fix.accuracy)
                    draft = d
                }
            }
            return
        }
        if page == .visits && !autoLookupDone && fix.accuracy <= 30.0 {
            if let existing = visits.first(where: { !($0.practice ?? false) && $0.parcel != nil && FieldGeo.inParcel($0.parcel!, fix.point) }) {
                autoLookupDone = true
                openVisit(existing)
                return
            }
            if network.isOnline {
                autoLookupDone = true
                Task {
                    if let matches = try? await FieldGis.parcelsAt(lon: fix.point[0], lat: fix.point[1]), !matches.isEmpty, page == .visits {
                        candidates = matches.map {
                            ParcelCandidate(label: $0.record.address ?? "Current parcel", point: fix.point, parcel: $0, gps: fix.accuracy)
                        }
                    }
                }
            }
        }
    }

    private func resetAddressLookup() {
        addressTask?.cancel()
        addressTask = nil
        addressResults = []
        addressSuggestions = []
        addressStatus = ""
        candidates = []
    }

    func lookupByGPS() {
        guard let fix = location.fix else {
            resetAddressLookup()
            location.start()
            addressStatus = "Waiting for GPS signal. Try again or enter an address."
            return
        }
        selectAddress(AddressCandidate(label: "Current location", point: fix.point), accuracy: fix.accuracy)
    }

    func suggestAddresses(_ query: String) {
        resetAddressLookup()
        bannerText = ""
        let text = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard FieldGis.canSuggestAddresses(text), network.isOnline else { return }
        addressTask = Task {
            do {
                try await Task.sleep(for: .milliseconds(350))
                let suggestions = try await FieldGis.addressSuggestions(text)
                guard !Task.isCancelled else { return }
                addressSuggestions = suggestions
            } catch {
                // A completed search can show connection errors without interrupting typing.
            }
        }
    }

    func lookupAddress(_ query: String, magicKey: String? = nil) {
        resetAddressLookup()
        bannerText = ""
        let text = query.trimmingCharacters(in: .whitespacesAndNewlines)

        do {
            if magicKey == nil, let coordinates = try FieldGis.coordinates(in: text) {
                selectAddress(coordinates)
                return
            }
        } catch {
            addressStatus = error.localizedDescription
            return
        }

        guard text.count >= 4 else {
            addressStatus = "Enter a street address or coordinates."
            return
        }
        guard network.isOnline else {
            addressStatus = "Address search needs an internet connection. You can still use GPS or coordinates."
            return
        }
        addressStatus = "Searching addresses…"
        addressTask = Task {
            do {
                let results = try await FieldGis.addressSearch(text, magicKey: magicKey)
                guard !Task.isCancelled else { return }
                if magicKey != nil, let match = results.first {
                    await lookupParcel(match, accuracy: nil)
                } else if !results.isEmpty {
                    addressStatus = ""
                    addressResults = results
                } else {
                    let suggestions = magicKey == nil ? try await FieldGis.addressSuggestions(text) : []
                    guard !Task.isCancelled else { return }
                    addressSuggestions = suggestions
                    addressStatus = suggestions.isEmpty
                        ? "No matching New York address. Check the street number and add a city or ZIP code."
                        : ""
                }
            } catch {
                guard !Task.isCancelled else { return }
                addressStatus = "Address search is unavailable. Check your connection and try again."
            }
        }
    }

    func selectAddress(_ match: AddressCandidate, accuracy: Double? = nil) {
        resetAddressLookup()
        bannerText = ""
        addressTask = Task { await lookupParcel(match, accuracy: accuracy) }
    }

    private func lookupParcel(_ match: AddressCandidate, accuracy: Double?) async {
        guard !Task.isCancelled else { return }
        addressStatus = "Loading Monroe County parcels…"
        do {
            let matches = network.isOnline ? try await FieldGis.parcelsAt(lon: match.point[0], lat: match.point[1]) : []
            guard !Task.isCancelled else { return }
            addressStatus = ""
            if matches.isEmpty {
                candidates = [ParcelCandidate(label: match.label, point: match.point, parcel: nil, gps: accuracy)]
            } else {
                candidates = matches.map {
                    ParcelCandidate(label: $0.record.address ?? match.label, point: match.point, parcel: $0, gps: accuracy)
                }
            }
        } catch {
            guard !Task.isCancelled else { return }
            candidates = [ParcelCandidate(label: match.label, point: match.point, parcel: nil, gps: accuracy)]
            addressStatus = "Parcel lookup is unavailable. You can continue with the selected location."
        }
    }

    func startVisit(from candidate: ParcelCandidate) {
        let now = Date().timeIntervalSince1970 * 1000.0
        let visit = Visit(
            id: UUID().uuidString.lowercased(),
            created: now,
            updated: now,
            revision: 1,
            syncedRevision: nil,
            title: candidate.label,
            target: candidate.point,
            parcel: candidate.parcel,
            zones: [],
            photos: [],
            notes: [],
            tasks: [],
            practice: nil
        )
        visits.append(visit)
        openVisit(visit)
    }

    // MARK: - Map & Zones

    func handleMapTap(point: Position) {
        guard let visit = activeVisit else { return }
        if var d = draft {
            if d.gps { return }
            if d.kind.shape == .point {
                d.points = [point]
            } else {
                if let last = d.points.last, FieldGeo.distance(last, point) < 0.15 { return }
                if d.points.count < 400 { d.points.append(point) }
            }
            draft = d
            return
        }
        selectedZoneId = FieldGeo.zoneAt(visit.zones, point, radius: 2.2)?.id
    }

    func placeDraftPinAtGPS() {
        guard var d = draft, d.kind.shape == .point, let visit = activeVisit else { return }
        guard let fix = location.fix else {
            setBanner("GPS unavailable. Tap the map to place the pin.", warning: true)
            return
        }
        guard FieldGeo.distance(visit.target, fix.point) <= 500.0 else {
            setBanner("Your GPS position is outside this job. Tap the map to place the pin.", warning: true)
            return
        }
        d.points = [fix.point]
        d.accuracy = fix.accuracy
        draft = d
        setBanner("Pin placed with GPS (±\(Int(fix.accuracy.rounded())) m).")
    }

    func finishDraftZone() {
        guard let d = draft else { return }
        let pts = FieldGeo.openRing(d.points)
        if d.kind.shape == .polygon && (pts.count < 3 || FieldGeo.selfIntersects(pts) || FieldGeo.dimensions(pts, closed: true).sqFt < 0.5) {
            setBanner("Draw a closed area with at least three corners and no crossing sides.", warning: true)
            return
        }
        if d.kind.shape == .line && pts.count < 2 {
            setBanner("Add at least two points to the edge.", warning: true)
            return
        }
        if pts.isEmpty {
            setBanner("Tap the map to place this pin.", warning: true)
            return
        }
        let zone = Zone(
            id: UUID().uuidString.lowercased(),
            name: d.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? d.kind.displayName : d.name.trimmingCharacters(in: .whitespacesAndNewlines),
            kind: d.kind,
            points: pts,
            method: d.gps ? "gps" : "map",
            tapeFeet: nil,
            tapeSqFt: nil,
            traceAccuracyM: d.accuracy
        )
        updateActiveVisit { $0.zones.append(zone) }
        selectedZoneId = zone.id
        draft = nil
        setBanner("\(zone.name) saved on this device.")
    }

    func saveTape(zoneId: String, feetText: String, sqFtText: String) {
        let fTrim = feetText.trimmingCharacters(in: .whitespacesAndNewlines)
        let sTrim = sqFtText.trimmingCharacters(in: .whitespacesAndNewlines)
        let fVal = fTrim.isEmpty ? nil : Double(fTrim)
        let sVal = sTrim.isEmpty ? nil : Double(sTrim)
        if (!fTrim.isEmpty && (fVal == nil || fVal! <= 0)) || (!sTrim.isEmpty && (sVal == nil || sVal! <= 0)) {
            setBanner("Enter positive tape measurements.", warning: true)
            return
        }
        updateActiveVisit { v in
            if let idx = v.zones.firstIndex(where: { $0.id == zoneId }) {
                v.zones[idx].tapeFeet = fVal
                v.zones[idx].tapeSqFt = sVal
            }
        }
        setBanner("Tape measurements saved.")
    }

    func removeZone(zoneId: String) {
        updateActiveVisit { v in
            v.zones.removeAll { $0.id == zoneId }
            for i in v.notes.indices where v.notes[i].zoneId == zoneId { v.notes[i].zoneId = nil }
            for i in v.photos.indices where v.photos[i].zoneId == zoneId { v.photos[i].zoneId = nil }
        }
        if selectedZoneId == zoneId { selectedZoneId = nil }
        setBanner("Zone removed. Its photos and notes are under Whole property.")
    }

    // MARK: - Photos & Perimeter

    func nextPerimeterStop(for visit: Visit) -> PerimeterStop? {
        let stops = FieldGeo.perimeterStops(visit.parcel)
        let done = Set(visit.photos.compactMap { $0.checkpointId })
        return stops.first { !done.contains($0.id) }
    }

    func savePhoto(jpegData: Data, fix: Fix?, pose: OrientationPose, checkpointId: String?) {
        guard let visit = activeVisit else { return }
        let photoId = UUID().uuidString.lowercased()
        let rel = "photos/\(photoId).jpg"
        do {
            let dest = try mediaURL(visitId: visit.id, relative: rel)
            try jpegData.write(to: dest, options: .atomic)
            let gpsReliable = fix != nil && fix!.accuracy <= 25.0
            let gpsInParcel = gpsReliable && visit.parcel != nil && FieldGeo.inParcel(visit.parcel!, fix!.point)
            let foundZone = gpsReliable ? FieldGeo.zoneAt(visit.zones, fix!.point)?.id : selectedZoneId
            let photo = FieldPhoto(
                id: photoId,
                file: rel,
                created: Date().timeIntervalSince1970 * 1000.0,
                fix: fix,
                zoneId: foundZone,
                parcelId: visit.parcel?.id,
                checkpointId: checkpointId,
                parcelMatch: gpsInParcel ? "gps" : (visit.parcel != nil ? "visit" : nil),
                heading: pose.heading,
                lookDown: pose.lookDown,
                reference: pose.reference,
                fovDeg: nil
            )
            updateActiveVisit { $0.photos.append(photo) }
            setBanner("Photo saved to visit.")
        } catch {
            setBanner("Could not save photo: \(error.localizedDescription)", warning: true)
        }
    }

    // MARK: - Notes & Offline Voice Transcription

    func saveNote(text: String, editingId: String?) {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        updateActiveVisit { v in
            if let editingId, let idx = v.notes.firstIndex(where: { $0.id == editingId }) {
                v.notes[idx].text = trimmed
            } else {
                v.notes.append(FieldNote(
                    id: UUID().uuidString.lowercased(),
                    zoneId: selectedZoneId,
                    created: Date().timeIntervalSince1970 * 1000.0,
                    text: trimmed,
                    file: nil,
                    transcription: nil
                ))
            }
        }
        setBanner("Note saved.")
    }

    func toggleRecording() {
        guard let visit = activeVisit else { return }
        if audio.isRecording {
            audio.stopRecording()
            guard let memoId = activeMemoId else { return }
            let rel = "memos/\(memoId).m4a"
            let note = FieldNote(
                id: memoId,
                zoneId: activeMemoZoneId,
                created: Date().timeIntervalSince1970 * 1000.0,
                text: "",
                file: rel,
                transcription: "recorded"
            )
            updateActiveVisit { $0.notes.append(note) }
            activeMemoId = nil
            transcribe(noteId: memoId, rel: rel)
        } else {
            let memoId = UUID().uuidString.lowercased()
            let rel = "memos/\(memoId).m4a"
            do {
                let url = try mediaURL(visitId: visit.id, relative: rel)
                try audio.startRecording(to: url)
                activeMemoId = memoId
                activeMemoZoneId = selectedZoneId
            } catch {
                setBanner("Microphone error: \(error.localizedDescription)", warning: true)
            }
        }
    }

    func transcribe(noteId: String, rel: String) {
        guard let visit = activeVisit else { return }
        busyText = "Transcribing offline on device…"
        Task {
            defer { busyText = "" }
            do {
                let url = try mediaURL(visitId: visit.id, relative: rel)
                let text = try await FieldSpeechTranscriber.transcribeOffline(audioURL: url)
                if text.isEmpty {
                    setBanner("No speech detected. The recording is saved and you can add a transcript.")
                } else {
                    updateActiveVisit { v in
                        if let idx = v.notes.firstIndex(where: { $0.id == noteId }), v.notes[idx].text.isEmpty {
                            v.notes[idx].text = text
                            v.notes[idx].transcription = "transcribed"
                        }
                    }
                    setBanner("English transcript saved.")
                }
            } catch {
                setBanner(error.localizedDescription, warning: true)
            }
        }
    }

    func toggleTag(_ tag: String) {
        updateActiveVisit { v in
            if let idx = v.tasks.firstIndex(where: { $0.zoneId == selectedZoneId && $0.tag == tag }) {
                v.tasks.remove(at: idx)
            } else {
                v.tasks.append(FieldTask(zoneId: selectedZoneId, tag: tag, done: false))
            }
        }
    }

    func toggleTaskDone(_ task: FieldTask) {
        updateActiveVisit { v in
            if let idx = v.tasks.firstIndex(where: { $0.id == task.id }) {
                v.tasks[idx].done.toggle()
            }
        }
    }

    // MARK: - Job Pack, Export & Sync

    func downloadJobPack() {
        guard let visit = activeVisit, busyText.isEmpty else { return }
        busyText = "Preparing offline job pack…"
        Task {
            defer { busyText = "" }
            var target = visit
            if target.parcel == nil {
                if let matches = try? await FieldGis.parcelsAt(lon: target.target[0], lat: target.target[1]), matches.count == 1 {
                    updateActiveVisit { v in
                        v.parcel = matches[0]
                        if let addr = matches[0].record.address, !addr.isEmpty { v.title = addr }
                    }
                    target = activeVisit ?? target
                }
            }
            let saved = await FieldGis.downloadPack(
                visit: target,
                previous: activePack,
                mediaURL: { rel in try self.mediaURL(visitId: target.id, relative: rel) },
                progress: { msg in Task { @MainActor in self.busyText = msg } }
            )
            savePack(visitId: target.id, pack: saved)
            activePack = saved
            updateActiveVisit { _ in }
            setBanner(saved.savedAt != nil
                      ? "The job pack is ready for offline use."
                      : "Part of the pack was saved. Retry when connected for missing layers.")
        }
    }

    func exportActiveVisitZIP() {
        guard let visit = activeVisit else { return }
        busyText = "Building Landscape Logics visit ZIP…"
        Task {
            defer { busyText = "" }
            do {
                let outURL = FileManager.default.temporaryDirectory
                    .appendingPathComponent("\(FieldExport.captureFolderName(visit.title)).groundwork.zip")
                let zipURL = try await FieldExport.exportVisitZip(
                    visit: visit,
                    pack: activePack,
                    mediaURL: { rel in try self.mediaURL(visitId: visit.id, relative: rel) },
                    outURL: outURL
                )
                shareURL = zipURL
                setBanner("Visit export created.")
            } catch {
                setBanner("Export failed: \(error.localizedDescription)", warning: true)
            }
        }
    }

    // MARK: - 3D views (Field3DViews.swift)

    var canTakeViews3D: Bool {
        views3DSource == nil && !views3DKeyPending && busyText.isEmpty && network.isOnline && activeVisit?.practice != true
    }

    func cancelViews3D() {
        views3DCancelled = true
        google3D?.cancel()
        views3DStatus = "Stopping…"
    }

    /// Takes Google's 3D views of the active visit's property and saves them in the visit.
    func takeGoogle3DViews() {
        guard let visit = activeVisit, canTakeViews3D else { return }
        guard FieldNoteSummary.isSignedIn else {
            setBanner("Sign in with Google under Settings > Landscape Logics cloud sync to take Google 3D views.", warning: true)
            return
        }
        // Landscape Logics hands out the Google Maps key for this one capture after checking the sign-in; it is kept in
        // memory only.
        views3DKeyPending = true
        views3DStatus = "Getting Google access…"
        Task {
            defer { views3DKeyPending = false }
            do {
                let key = try await FieldFunctions.mapsKey()
                views3DStatus = ""
                startGoogle3DViews(visit: visit, mapsKey: key)
            } catch {
                views3DStatus = ""
                setBanner(FieldFunctions.message(for: error, feature: "Google 3D views",
                                                 fallback: "Couldn’t get Google access. Check your connection and try again."),
                          warning: true)
            }
        }
    }

    private func startGoogle3DViews(visit: Visit, mapsKey: String) {
        guard views3DSource == nil else { return }
        let frame = Field3D.framing(visit: visit, pack: activePack)
        var request: [String: Any] = ["apiKey": mapsKey, "lat": frame.origin[1], "lon": frame.origin[0], "coverage": "quick"]
        if let fp = frame.footprint { request["footprint"] = fp }
        if let pl = frame.parcel { request["parcelOutline"] = pl }
        let capture = Google3DCapture()
        startViews3D(Field3D.googleSource)
        google3D = capture
        Task {
            var views: [View3D] = []
            var files: [(String, Data)] = []
            let done = await capture.run(request: request, onStatus: { self.views3DStatus = $0 }, onShot: { m in
                guard let file = m["file"] as? String, let b64 = m["jpegBase64"] as? String, let data = Data(base64Encoded: b64) else { return }
                let num = { (k: String) in (m[k] as? NSNumber)?.doubleValue ?? 0 }
                views.append(View3D(file: file, ring: m["ring"] as? String ?? "yard", description: m["description"] as? String ?? "Google 3D view",
                                    headingDeg: num("headingDeg"), lookDownDeg: num("lookDownDeg"), fovDeg: num("fovDeg"),
                                    distanceM: num("distanceM"), camera: (m["camera"] as? [NSNumber])?.map(\.doubleValue) ?? [],
                                    key: (m["key"] as? NSNumber)?.boolValue ?? false, attribution: m["attribution"] as? String))
                files.append((file, data))
            })
            google3D = nil
            let error = done["error"] as? String
            finishViews3D(visitId: visit.id, source: Field3D.googleSource, views: views, files: files,
                          sources: done["sources"] as? [String] ?? [], notes: done["notes"] as? [String] ?? [],
                          error: (done["cancelled"] as? NSNumber)?.boolValue == true ? nil : error)
        }
    }

    /// Takes Apple's 3D Flyover views of the active visit's property and saves them in the visit.
    func takeAppleFlyoverViews() {
        guard let visit = activeVisit, canTakeViews3D else { return }
        let frame = Field3D.framing(visit: visit, pack: activePack)
        startViews3D(Field3D.appleSource)
        Task {
            var views: [View3D] = []
            var files: [(String, Data)] = []
            let error = await AppleFlyover.capture(
                origin: frame.origin, footprint: frame.footprint, parcel: frame.parcel,
                isCancelled: { self.views3DCancelled },
                onStatus: { self.views3DStatus = $0 },
                onShot: { view, jpeg, image in
                    views.append(view)
                    files.append((view.file, jpeg))
                    self.views3DPreview = image
                })
            finishViews3D(visitId: visit.id, source: Field3D.appleSource, views: views, files: files,
                          sources: AppleFlyover.sources, notes: AppleFlyover.notes, error: error)
        }
    }

    private func startViews3D(_ source: String) {
        // A capture takes a few minutes; keep the screen on so the phone doesn't pause it.
        UIApplication.shared.isIdleTimerDisabled = true
        views3DCancelled = false
        views3DSource = source
        views3DPreview = nil
        views3DStatus = "Starting…"
    }

    /// Saves a finished capture: writes its JPEGs, replaces the source's previous views, and drops their
    /// files. A cancelled or failed capture keeps the previous views.
    private func finishViews3D(visitId: String, source: String, views: [View3D], files: [(String, Data)],
                               sources: [String], notes: [String], error: String?) {
        defer {
            UIApplication.shared.isIdleTimerDisabled = false
            views3DSource = nil
            views3DStatus = ""
            views3DPreview = nil
        }
        if views3DCancelled { setBanner("3D views stopped; nothing was changed."); return }
        guard error == nil || !views.isEmpty, !views.isEmpty else {
            setBanner(error ?? "No 3D views were taken.", warning: true)
            return
        }
        guard activeId == visitId, let old = activeVisit else { return }
        do {
            for (file, data) in files { try data.write(to: try mediaURL(visitId: visitId, relative: file), options: .atomic) }
        } catch {
            setBanner("Could not save the 3D views: \(error.localizedDescription)", warning: true)
            return
        }
        let kept = Set(views.map(\.file))
        for stale in (old.views3d ?? []).filter({ $0.source == source }).flatMap(\.views) where !kept.contains(stale.file) {
            if let url = try? mediaURL(visitId: visitId, relative: stale.file) { try? FileManager.default.removeItem(at: url) }
        }
        var allNotes = notes
        if let error { allNotes.append(error) }
        let set = Views3DSet(source: source, captured: Date().timeIntervalSince1970 * 1000.0, views: views, sources: sources, notes: allNotes)
        updateActiveVisit { v in
            var sets = (v.views3d ?? []).filter { $0.source != source }
            sets.append(set)
            v.views3d = sets.sorted { $0.source < $1.source }
        }
        setBanner("\(views.count) \(source == Field3D.googleSource ? "Google" : "Apple") 3D views saved to the visit.")
    }

    func saveTeamSettings(url: String, key: String) {
        let trimmedKey = key.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmedKey.isEmpty && trimmedKey.count < 24 {
            setBanner("Enter the team key (at least 24 characters).", warning: true)
            return
        }
        busyText = "Connecting to Landscape Logics…"
        Task {
            defer { busyText = "" }
            do {
                let validServer = trimmedKey.isEmpty ? "" : try FieldExport.validateServer(url)
                if !trimmedKey.isEmpty {
                    guard network.isOnline else {
                        throw NSError(domain: "FieldSync", code: 1, userInfo: [NSLocalizedDescriptionKey: "Connect to the internet before pairing."])
                    }
                    inboxEntries = try await FieldExport.readInbox(server: validServer, key: trimmedKey)
                }
                serverUrl = validServer
                teamKey = trimmedKey
                saveIndex()
                setBanner(trimmedKey.isEmpty ? "Sync disconnected." : "Landscape Logics connected. Visits will sync automatically.")
                if !trimmedKey.isEmpty { triggerAutoSync() }
            } catch {
                setBanner(error.localizedDescription, warning: true)
            }
        }
    }

    func triggerAutoSync() {
        triggerCloudSync()
        guard network.isOnline, !teamKey.isEmpty, !serverUrl.isEmpty else { return }
        let server = serverUrl, key = teamKey
        Task {
            for visit in visits where !(visit.practice ?? false) && (visit.syncedRevision ?? 0) < visit.revision {
                let tmp = FileManager.default.temporaryDirectory.appendingPathComponent("sync-\(visit.id)-\(visit.revision).zip")
                defer { try? FileManager.default.removeItem(at: tmp) }
                do {
                    _ = try await FieldExport.exportVisitZip(
                        visit: visit,
                        pack: loadPack(visitId: visit.id),
                        mediaURL: { rel in try self.mediaURL(visitId: visit.id, relative: rel) },
                        outURL: tmp
                    )
                    let ack = try await FieldExport.uploadVisitZip(server: server, key: key, visitId: visit.id, revision: visit.revision, zipURL: tmp)
                    if ack >= visit.revision, let idx = visits.firstIndex(where: { $0.id == visit.id }) {
                        visits[idx].syncedRevision = ack
                        saveIndex()
                    }
                } catch {}
            }
        }
    }

    func refreshCloudAccount() {
        let owner = FieldCrm.cloudUserID
        cloudAccount = owner == nil ? nil : FieldCrm.account
        inboxEntries.removeAll { $0.ownerID != nil && $0.ownerID != owner }
    }

    func signInForCloud() {
        Task {
            do {
                try await FieldCrm.signIn()
                refreshCloudAccount()
                triggerCloudSync()
            } catch { setBanner(error.localizedDescription, warning: true) }
        }
    }

    func linkCloudProject(_ project: FieldCrm.Context, visitID: String) {
        guard activeId == visitID,
              let visit = activeVisit,
              visit.cloudSyncOwner == nil || visit.cloudSyncOwner == project.ownerID else { return }
        updateActiveVisit {
            $0.cloudProjectOwner = project.ownerID
            $0.projectId = project.projectID
            $0.projectName = project.projectName
        }
    }

    func queueCloudVisit(_ visitID: String) {
        guard let owner = FieldCrm.cloudUserID else {
            signInForCloud()
            return
        }
        guard let idx = visits.firstIndex(where: { $0.id == visitID }), visits[idx].practice != true else { return }
        guard (visits[idx].cloudSyncOwner == nil || visits[idx].cloudSyncOwner == owner),
              (visits[idx].cloudProjectOwner == nil || visits[idx].cloudProjectOwner == owner) else {
            setBanner("This visit belongs to a different Landscape Logics account.", warning: true)
            return
        }
        visits[idx].cloudSyncOwner = owner
        saveIndex()
        setBanner("Visit queued for cloud sync.")
        triggerCloudSync()
    }

    func finishVisit(_ visit: Visit) {
        go(.visits)
        if visit.practice != true, FieldCrm.cloudUserID != nil {
            queueCloudVisit(visit.id)
        } else {
            triggerAutoSync()
            setBanner("Visit saved to My visits.")
        }
    }

    func triggerCloudSync() {
        refreshCloudAccount()
        guard network.isOnline, let owner = FieldCrm.cloudUserID else { return }
        if cloudSyncRunning {
            cloudSyncRequested = true
            return
        }
        cloudSyncRunning = true
        Task {
            defer {
                cloudSyncRunning = false
                if cloudSyncRequested {
                    cloudSyncRequested = false
                    triggerCloudSync()
                }
            }
            let queued = visits.filter {
                $0.practice != true && $0.cloudSyncOwner == owner && ($0.cloudSyncedRevision ?? 0) < $0.revision
            }
            for visit in queued {
                guard FieldCrm.cloudUserID == owner, network.isOnline else { break }
                let zip = FileManager.default.temporaryDirectory.appendingPathComponent("cloud-\(UUID()).zip")
                defer { try? FileManager.default.removeItem(at: zip) }
                do {
                    _ = try await FieldExport.exportVisitZip(
                        visit: visit, pack: loadPack(visitId: visit.id),
                        mediaURL: { try self.mediaURL(visitId: visit.id, relative: $0) }, outURL: zip
                    )
                    let revision = try await FieldCrm.uploadVisit(visit, zip: zip, owner: owner)
                    if let idx = visits.firstIndex(where: { $0.id == visit.id && $0.cloudSyncOwner == owner }) {
                        visits[idx].cloudSyncedRevision = max(visits[idx].cloudSyncedRevision ?? 0, revision)
                        saveIndex()
                        setBanner("Visit synced to Studio.")
                    }
                } catch {
                    setBanner("Cloud sync: " + error.localizedDescription, warning: true)
                }
            }
        }
    }

    func refreshInbox() {
        refreshCloudAccount()
        let useCloud = FieldCrm.cloudUserID != nil
        guard network.isOnline, useCloud || (!teamKey.isEmpty && !serverUrl.isEmpty) else { return }
        busyText = "Loading sync inbox…"
        Task {
            defer { busyText = "" }
            do {
                if useCloud {
                    inboxEntries = try await FieldCrm.cloudInbox()
                } else {
                    inboxEntries = try await FieldExport.readInbox(server: serverUrl, key: teamKey)
                }
            } catch {
                setBanner(error.localizedDescription, warning: true)
            }
        }
    }

    func downloadInboxEntry(_ entry: InboxEntry) {
        busyText = "Downloading visit package…"
        Task {
            defer { busyText = "" }
            do {
                let dest = FileManager.default.temporaryDirectory
                    .appendingPathComponent("visit-\(entry.id)-r\(entry.revision).groundwork.zip")
                if entry.ownerID != nil {
                    shareURL = try await FieldCrm.downloadCloudVisit(entry, to: dest)
                } else {
                    shareURL = try await FieldExport.downloadInboxZip(server: serverUrl, key: teamKey, entry: entry, dest: dest)
                }
            } catch {
                setBanner(error.localizedDescription, warning: true)
            }
        }
    }
}
