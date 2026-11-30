// Smart Data: quantities per category, the plant schedule, and an editable cost estimate.

import AppKit
import GroundworkCore
import SwiftUI
import UniformTypeIdentifiers

struct SmartDataView: View {
    let project: Project
    let model: EditorModel
    let edit: (String, (inout Project) -> Void) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var tab = 0

    private var site: SiteModel { SiteModel(project) }

    var body: some View {
        let site = self.site
        VStack(spacing: 0) {
            HStack {
                Picker("", selection: $tab) {
                    Text("Quantities").tag(0)
                    Text("Estimate").tag(1)
                }
                .pickerStyle(.segmented)
                .frame(width: 260)
                Spacer()
                Button("Export CSV…") { exportCSV(site) }
                Button("Done") { dismiss() }.keyboardShortcut(.defaultAction)
            }
            .padding(12)
            Divider()
            if tab == 0 { quantities(site) } else { estimate(site) }
        }
        .frame(minWidth: 860, minHeight: 600)
    }

    // MARK: - Quantities

    private func quantities(_ site: SiteModel) -> some View {
        let cats = SmartData.compute(project, site: site)
        return ScrollView {
            LazyVStack(alignment: .leading, spacing: 18) {
                if cats.isEmpty { Text("Nothing to measure yet. Draw a patio, deck, wall or plants.").foregroundStyle(.secondary).padding() }
                ForEach(cats) { c in
                    VStack(alignment: .leading, spacing: 6) {
                        Text(c.label).font(.headline)
                        Grid(alignment: .leading, horizontalSpacing: 18, verticalSpacing: 5) {
                            GridRow {
                                Text("Item").bold()
                                ForEach(c.columns, id: \.key) { Text($0.label).bold().gridColumnAlignment(.trailing) }
                            }
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            Divider()
                            ForEach(c.rows) { r in
                                GridRow {
                                    HStack(spacing: 4) {
                                        Text(r.label).lineLimit(1)
                                        if let w = r.warning { Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.orange).help(w) }
                                    }
                                    ForEach(c.columns, id: \.key) { col in Text(r.values[col.key]?.formatted(project.units) ?? "").monospacedDigit() }
                                }
                                .contentShape(Rectangle())
                                .onTapGesture { if let id = r.ids.first { model.selection = id } }
                            }
                            if !c.totals.isEmpty {
                                Divider()
                                GridRow {
                                    Text("Total").bold()
                                    ForEach(c.columns, id: \.key) { col in Text(c.totals[col.key]?.formatted(project.units) ?? "").bold().monospacedDigit() }
                                }
                            }
                        }
                    }
                    .padding(12)
                    .background(RoundedRectangle(cornerRadius: 8).fill(Color(nsColor: .controlBackgroundColor)))
                }
            }
            .padding(16)
        }
    }

    // MARK: - Estimate

    private func estimate(_ site: SiteModel) -> some View {
        let lines = SmartData.estimate(project, site: site)
        let total = lines.reduce(0) { $0 + $1.total }
        return VStack(alignment: .leading, spacing: 0) {
            Table(lines) {
                TableColumn("Item", value: \.label)
                TableColumn("Quantity") { l in Text(DataValue.num(l.qty, l.unit == "ea" ? 0 : 1) + " " + unitLabel(l.unit)).monospacedDigit() }
                    .width(min: 90, ideal: 110)
                TableColumn("Unit price") { l in PriceField(value: l.unitPrice) { v in edit("Change Price") { $0.prices[l.key] = v } } }
                    .width(min: 90, ideal: 110)
                TableColumn("Total") { l in Text(currency(l.total)).monospacedDigit() }
                    .width(min: 90, ideal: 110)
            }
            Divider()
            HStack {
                Button("Reset Prices") { edit("Reset Prices") { $0.prices = [:] } }
                    .disabled(project.prices.isEmpty)
                Spacer()
                Text("Estimated installed cost").foregroundStyle(.secondary)
                Text(currency(total)).font(.title3.bold()).monospacedDigit()
            }
            .padding(12)
            Text("Rough industry averages in USD. Edit unit prices to match your pricing; they're saved with the project.")
                .font(.caption).foregroundStyle(.secondary).padding([.horizontal, .bottom], 12)
        }
    }

    private func unitLabel(_ u: String) -> String { ["sqft": "sq ft", "lf": "LF", "cuyd": "cu yd", "ea": "ea"][u] ?? u }
    private func currency(_ v: Double) -> String {
        let f = NumberFormatter()
        f.numberStyle = .currency
        f.currencyCode = "USD"
        f.maximumFractionDigits = 0
        return f.string(from: NSNumber(value: v)) ?? "$\(Int(v))"
    }

    private func exportCSV(_ site: SiteModel) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = "\(project.name) quantities.csv"
        panel.allowedContentTypes = [.commaSeparatedText]
        guard panel.runModal() == .OK, let url = panel.url else { return }
        try? SmartData.csv(project, site: site).write(to: url, atomically: true, encoding: .utf8)
    }
}

/// A currency field that commits on Return or focus loss.
struct PriceField: View {
    let value: Double
    let onCommit: (Double) -> Void
    @State private var text = ""
    @FocusState private var focused: Bool
    var body: some View {
        TextField("", text: $text)
            .multilineTextAlignment(.trailing)
            .focused($focused)
            .onAppear { text = String(format: "%.2f", value) }
            .onChange(of: value) { if !focused { text = String(format: "%.2f", value) } }
            .onSubmit(commit)
            .onChange(of: focused) { if !focused { commit() } }
    }
    private func commit() {
        if let v = Double(text.replacingOccurrences(of: "$", with: "").replacingOccurrences(of: ",", with: "")), abs(v - value) > 0.001 { onCommit(max(0, v)) }
        text = String(format: "%.2f", Double(text.replacingOccurrences(of: "$", with: "")) ?? value)
    }
}
