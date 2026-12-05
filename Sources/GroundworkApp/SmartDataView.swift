// Smart Data: quantities per category, the plant schedule, and an editable cost estimate.

import AppKit
import GroundworkCore
import SwiftUI
import UniformTypeIdentifiers

struct SmartDataView: View {
    private enum Report: String, CaseIterable, Identifiable {
        case quantities = "Quantities"
        case estimate = "Estimate"

        var id: Self { self }
    }

    let project: Project
    let model: EditorModel
    let edit: (String, (inout Project) -> Void) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var report = Report.quantities
    @State private var exportError: String?
    @State private var lineItem: CustomEstimateItem?
    @State private var showProposal = false

    private var site: SiteModel { SiteModel(project) }

    var body: some View {
        let site = self.site
        VStack(spacing: 0) {
            WorkflowSheetHeader(title: "Smart Data", subtitle: "Review material quantities, plant counts, and estimated costs.", systemImage: "tablecells")
                .padding(22)
            Divider()
            HStack {
                Picker("Report", selection: $report) {
                    ForEach(Report.allCases) { Text($0.rawValue).tag($0) }
                }
                .labelsHidden()
                .pickerStyle(.segmented)
                .frame(width: 228)
                Spacer()
                if report == .quantities {
                    Text(project.units == .imperial ? "Feet & Inches" : "Metric")
                        .font(.callout)
                        .foregroundStyle(.secondary)
                        .accessibilityLabel(project.units == .imperial ? "Project units, feet and inches" : "Project units, metric")
                }
            }
            .padding(.horizontal, 22)
            .padding(.vertical, 12)
            Divider()
            switch report {
            case .quantities: quantities(site)
            case .estimate: estimate(site)
            }
            Divider()
            HStack(spacing: 10) {
                Button { showProposal = true } label: {
                    Label("Branded Proposal PDF…", systemImage: "doc.text.image")
                }
                .help("Generate a client-ready branded proposal PDF with plan, 3D views, plant schedule, estimate & signature block")

                Button { emailProposal(site) } label: {
                    Label("Email Proposal…", systemImage: "envelope")
                }
                .help("Draft a pre-filled proposal email in your Mail app")

                Spacer()

                Menu {
                    Button("Quantities & Estimate CSV (Standard)…") { exportCSV(site) }
                    Divider()
                    Section("Export to External CRM / Accounting") {
                        ForEach(CRMExportTarget.allCases) { target in
                            Button(target.label) { exportCRMCSV(target, site: site) }
                        }
                    }
                } label: {
                    Label("Export CSV", systemImage: "square.and.arrow.up")
                }
                .help("Export quantities or CRM-formatted CSV for Jobber, LMN, Aspire, QuickBooks, or HubSpot")

                Button("Done") { dismiss() }
                    .keyboardShortcut(.defaultAction)
                    .buttonStyle(.borderedProminent)
            }
            .padding(.horizontal, 22)
            .padding(.vertical, 14)
            .background(.bar)
        }
        .frame(minWidth: 824, idealWidth: 920, minHeight: 560, idealHeight: 620)
        .sheet(item: $lineItem) { item in
            EstimateItemSheet(item: item, existing: project.customEstimateItems?.contains { $0.id == item.id } == true) { item, remove in
                edit(remove ? "Remove Estimate Line" : "Edit Estimate Line") { project in
                    var items = project.customEstimateItems ?? []
                    if remove { items.removeAll { $0.id == item.id } }
                    else if let index = items.firstIndex(where: { $0.id == item.id }) { items[index] = item }
                    else { items.append(item) }
                    project.customEstimateItems = items.isEmpty ? nil : items
                    project.prices[item.id] = nil
                }
            }
        }
        .sheet(isPresented: $showProposal) {
            ProposalSheet(project: project, edit: edit)
        }
        .alert("Couldn’t Export CSV", isPresented: Binding(get: { exportError != nil }, set: { if !$0 { exportError = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(exportError ?? "")
        }
    }

    // MARK: - Quantities

    @ViewBuilder private func quantities(_ site: SiteModel) -> some View {
        let categories = SmartData.compute(project, site: site)
        if categories.isEmpty {
            ContentUnavailableView("No Quantities Yet", systemImage: "ruler", description: Text("Add plants or draw features such as patios, decks, or walls to see their quantities here."))
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 14) {
                    ForEach(categories) { quantityCard($0) }
                }
                .padding(22)
            }
            .background(Color(nsColor: .windowBackgroundColor))
        }
    }

    private func quantityCard(_ category: DataCategory) -> some View {
        VStack(alignment: .leading, spacing: 9) {
            Text(category.label)
                .font(.headline)
                .accessibilityAddTraits(.isHeader)
            ScrollView(.horizontal) {
                Grid(alignment: .leading, horizontalSpacing: 15, verticalSpacing: 8) {
                    GridRow {
                        Text("Item").frame(minWidth: 145, alignment: .leading)
                        ForEach(category.columns, id: \.key) { column in
                            Text(column.label).gridColumnAlignment(.trailing)
                        }
                    }
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)
                    Divider()
                    ForEach(category.rows) { row in
                        GridRow {
                            quantityItem(row)
                            ForEach(category.columns, id: \.key) { column in
                                Text(row.values[column.key]?.formatted(project.units) ?? "").monospacedDigit()
                            }
                        }
                        .contentShape(Rectangle())
                        .onTapGesture { if let id = row.ids.first { model.selection = id } }
                    }
                    if !category.totals.isEmpty {
                        Divider()
                        GridRow {
                            Text("Total")
                            ForEach(category.columns, id: \.key) { column in
                                Text(category.totals[column.key]?.formatted(project.units) ?? "").monospacedDigit()
                            }
                        }
                        .fontWeight(.semibold)
                    }
                }
                .font(.callout)
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color(nsColor: .controlBackgroundColor), in: RoundedRectangle(cornerRadius: 12))
        .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(Color(nsColor: .separatorColor)).allowsHitTesting(false) }
    }

    private func quantityItem(_ row: DataRow) -> some View {
        HStack(spacing: 6) {
            if let id = row.ids.first {
                let isSelected = model.selection.map(row.ids.contains) ?? false
                Button { model.selection = id } label: {
                    Label(row.label, systemImage: isSelected ? "checkmark.circle.fill" : "scope")
                        .lineLimit(1)
                        .foregroundStyle(isSelected ? Color.accentColor : Color.primary)
                }
                .buttonStyle(.borderless)
                .help("Select \(row.label) in the workspace")
                .accessibilityHint("Selects the item in the workspace")
                .accessibilityAddTraits(isSelected ? .isSelected : [])
            } else {
                Text(row.label).lineLimit(1).help(row.label)
            }
            if let warning = row.warning {
                Image(systemName: "exclamationmark.triangle.fill")
                    .foregroundStyle(.orange)
                    .help(warning)
                    .accessibilityLabel(warning)
            }
        }
        .frame(maxWidth: 240, alignment: .leading)
    }

    // MARK: - Estimate

    private func estimate(_ site: SiteModel) -> some View {
        let lines = SmartData.estimate(project, site: site)
        let total = lines.reduce(0) { $0 + $1.total }
        return VStack(spacing: 0) {
            if lines.isEmpty {
                ContentUnavailableView("No Estimate Yet", systemImage: "dollarsign.circle", description: Text("Add items with an installed cost to calculate an estimate."))
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                Table(lines) {
                    TableColumn("Item") { line in
                        if var item = project.customEstimateItems?.first(where: { $0.id == line.key }) {
                            Button(line.label) {
                                item.price = line.unitPrice
                                lineItem = item
                            }.buttonStyle(.link)
                        } else { Text(line.label) }
                    }
                    TableColumn("Quantity") { line in
                        Text(DataValue.num(line.qty, line.unit == "ea" ? 0 : 1) + " " + unitLabel(line.unit))
                            .monospacedDigit()
                            .frame(maxWidth: .infinity, alignment: .trailing)
                    }
                    .width(min: 92, ideal: 110)
                    TableColumn("Unit Price (USD)") { line in
                        PriceField(item: line.label, value: line.unitPrice) { value in
                            edit("Change Price") { $0.prices[line.key] = value }
                        }
                    }
                    .width(min: 108, ideal: 128)
                    TableColumn("Total") { line in
                        Text(currency(line.total)).monospacedDigit().frame(maxWidth: .infinity, alignment: .trailing)
                    }
                    .width(min: 92, ideal: 110)
                }
                .alternatingRowBackgrounds(.enabled)
            }
            Divider()
            HStack(alignment: .center, spacing: 14) {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Prices start at industry averages and can be edited for this project.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    Button("Reset Prices") { edit("Reset Prices") { $0.prices = [:] } }
                        .disabled(project.prices.isEmpty)
                        .help("Restore the default prices for this project")
                }
                Spacer()
                Button("Add Estimate Line…") { lineItem = CustomEstimateItem() }
                VStack(alignment: .trailing, spacing: 3) {
                    Text("Estimated Installed Cost").font(.callout).foregroundStyle(.secondary)
                    Text(currency(total)).font(.title2.weight(.semibold)).monospacedDigit()
                }
                .accessibilityElement(children: .combine)
            }
            .padding(.horizontal, 22)
            .padding(.vertical, 12)
            .background(Color(nsColor: .controlBackgroundColor))
        }
    }

    private func unitLabel(_ u: String) -> String { ["sqft": "sq ft", "lf": "LF", "cuyd": "cu yd", "ea": "ea"][u] ?? u }
    private func currency(_ v: Double) -> String {
        v.formatted(.currency(code: "USD").precision(.fractionLength(0)))
    }

    private func exportCSV(_ site: SiteModel) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = "\(project.name) quantities.csv"
        panel.allowedContentTypes = [.commaSeparatedText]
        guard panel.runModal() == .OK, let url = panel.url else { return }
        do {
            try SmartData.csv(project, site: site).write(to: url, atomically: true, encoding: .utf8)
        } catch {
            exportError = error.localizedDescription
        }
    }

    private func exportCRMCSV(_ target: CRMExportTarget, site: SiteModel) {
        let panel = NSSavePanel()
        let safe = project.name.replacingOccurrences(of: "/", with: "-")
        panel.nameFieldStringValue = "\(safe)-\(target.fileSuffix).csv"
        panel.allowedContentTypes = [.commaSeparatedText]
        guard panel.runModal() == .OK, let url = panel.url else { return }
        let linked = project.crm?.clientID.flatMap { CRMStore.shared.client(id: $0) }
        let csv = CRMExport.csv(for: target, project: project, site: site, client: linked)
        do {
            try csv.write(to: url, atomically: true, encoding: .utf8)
            edit("Log CRM Export") { p in
                var c = p.crm ?? ProjectCRM()
                c.addActivity("Exported \(target.label) CSV", kind: .note)
                p.crm = c
            }
        } catch {
            exportError = error.localizedDescription
        }
    }

    private func emailProposal(_ site: SiteModel) {
        let linked = project.crm?.clientID.flatMap { CRMStore.shared.client(id: $0) }
        if let url = CRMExport.proposalMailtoURL(project: project, site: site, brand: CRMStore.shared.brand, client: linked) {
            NSWorkspace.shared.open(url)
            edit("Log Proposal Email") { p in
                var c = p.crm ?? ProjectCRM()
                c.addActivity("Drafted proposal email", kind: .email)
                p.crm = c
            }
        }
    }
}

/// A currency field that commits on Return or focus loss.
private struct PriceField: View {
    let item: String
    let value: Double
    let onCommit: (Double) -> Void
    @State private var text = ""
    @FocusState private var focused: Bool
    var body: some View {
        TextField("Unit price for \(item), US dollars", text: $text)
            .labelsHidden()
            .textFieldStyle(.roundedBorder)
            .monospacedDigit()
            .multilineTextAlignment(.trailing)
            .focused($focused)
            .onAppear { text = String(format: "%.2f", value) }
            .onChange(of: value) { if !focused { text = String(format: "%.2f", value) } }
            .onSubmit(commit)
            .onChange(of: focused) { if !focused { commit() } }
    }
    private func commit() {
        let normalized = text.trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "$", with: "")
            .replacingOccurrences(of: ",", with: "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        guard let entered = Double(normalized), entered.isFinite else {
            text = String(format: "%.2f", value)
            return
        }
        let price = max(0, entered)
        if abs(price - value) > 0.001 { onCommit(price) }
        text = String(format: "%.2f", price)
    }
}

private struct EstimateItemSheet: View {
    @State var item: CustomEstimateItem
    let existing: Bool
    let save: (CustomEstimateItem, Bool) -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(existing ? "Edit Estimate Line" : "Add Estimate Line").font(.title2.bold())
            Form {
                TextField("Description", text: $item.label, prompt: Text("Labor, excavation or delivery"))
                TextField("Quantity", value: $item.quantity, format: .number)
                TextField("Unit", text: $item.unit, prompt: Text("ea, hr, LF"))
                TextField("Unit price (USD)", value: $item.price, format: .number)
            }.formStyle(.grouped)
            HStack {
                if existing { Button("Remove", role: .destructive) { save(item, true); dismiss() } }
                Spacer()
                Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
                Button("Save") {
                    item.label = item.label.trimmingCharacters(in: .whitespacesAndNewlines)
                    save(item, false)
                    dismiss()
                }
                .keyboardShortcut(.defaultAction)
                .disabled(item.label.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !item.quantity.isFinite || item.quantity <= 0 || !item.price.isFinite || item.price < 0)
            }
        }
        .padding(20)
        .frame(width: 440)
    }
}
