// Picking the house to capture on a satellite map, among the recorded building outlines.

import GroundworkCore
import MapKit
import SwiftUI

extension PropertyCaptureModel {
    /// Loads the building outlines around the selected match and pre-selects the likely house.
    func loadBuildings() {
        guard let m = selectedMatch else { buildings = []; picked = nil; return }
        loadingBuildings = true
        userPicked = false
        let typed = address
        Task {
            let found = (try? await USAStructures.near(lat: m.lat, lon: m.lon, radiusM: 110)) ?? []
            guard selectedMatch?.id == m.id else { return }
            buildings = found
            let want = ParsedAddress(typed)
            picked = found.first { $0.address.map { ParsedAddress($0).same(want) } ?? false }
                ?? found.first { Self.contains($0, lat: m.lat, lon: m.lon) }
                ?? found.min { PropertyCaptureEngine.distance($0.lat, $0.lon, m.lat, m.lon) < PropertyCaptureEngine.distance($1.lat, $1.lon, m.lat, m.lon) }
            loadingBuildings = false
        }
    }

    func pick(_ c: CLLocationCoordinate2D) {
        guard let b = buildings.first(where: { Self.contains($0, lat: c.latitude, lon: c.longitude) }) else { return }
        picked = b
        userPicked = true
    }

    static func contains(_ b: BuildingRecord, lat: Double, lon: Double) -> Bool {
        let pts = b.outline.map { GIS.toLocal(lat, lon, $0[0], $0[1]) }
        return Polygon.contains(pts, Vec2(0, 0))
    }

    var pickNote: String {
        if loadingBuildings { return "Loading building outlines…" }
        if buildings.isEmpty { return "No recorded building outlines here (outside the US?). The capture aims at the address point or the nearest OpenStreetMap building." }
        guard let p = picked else { return "Click the house to capture." }
        let name = p.address ?? "the highlighted building"
        if userPicked { return "Capturing \(name), picked on the map. Click another building to change it." }
        let want = ParsedAddress(address)
        if p.address.map({ ParsedAddress($0).same(want) }) == true { return "\(name) matches the address. Click another building if this isn't the house." }
        return "No building here is recorded as \(address.split(separator: ",").first ?? ""). Highlighted: \(name), nearest to the address point. Click the right house."
    }
}

struct BuildingPickMap: View {
    @ObservedObject var model: PropertyCaptureModel
    @State private var position: MapCameraPosition = .automatic

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            MapReader { proxy in
                Map(position: $position) {
                    ForEach(Array(model.buildings.enumerated()), id: \.offset) { _, b in
                        let on = b == model.picked
                        MapPolygon(coordinates: b.outline.map { CLLocationCoordinate2D(latitude: $0[0], longitude: $0[1]) })
                            .foregroundStyle((on ? Color.orange : Color.white).opacity(on ? 0.45 : 0.12))
                            .stroke(on ? Color.orange : Color.white.opacity(0.8), lineWidth: on ? 2.5 : 1)
                        if let a = b.address, let n = ParsedAddress(a).number {
                            Annotation("", coordinate: CLLocationCoordinate2D(latitude: b.lat, longitude: b.lon), anchor: .center) {
                                Text(n).font(.caption2.weight(.bold)).foregroundStyle(.white)
                                    .padding(.horizontal, 3).background(.black.opacity(0.55), in: Capsule())
                                    .allowsHitTesting(false)
                            }
                        }
                    }
                    if let m = model.selectedMatch {
                        Annotation("Address point", coordinate: CLLocationCoordinate2D(latitude: m.lat, longitude: m.lon)) {
                            Circle().fill(.red).frame(width: 9, height: 9).overlay(Circle().stroke(.white, lineWidth: 1.5)).allowsHitTesting(false)
                        }
                    }
                }
                .mapStyle(.imagery)
                .onTapGesture { p in if let c = proxy.convert(p, from: .local) { model.pick(c) } }
            }
            .frame(height: 260)
            .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
            Text(model.pickNote).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
        }
        .onAppear(perform: recenter)
        .onChange(of: model.selection) { recenter() }
    }

    private func recenter() {
        guard let m = model.selectedMatch else { return }
        position = .camera(MapCamera(centerCoordinate: CLLocationCoordinate2D(latitude: m.lat, longitude: m.lon), distance: 260))
    }
}
