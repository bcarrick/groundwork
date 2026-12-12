import AppKit
import SwiftUI

struct AssistantsButton: View {
    let openChatGPT: () -> Void
    private let claude = AssistantBridge.claude
    private let chatGPT = AssistantBridge.chatGPT
    private let gemini = AssistantBridge.gemini

    var body: some View {
        Menu {
            Section("Claude") {
                status(claude)
                Button(claude.enabled ? "Disconnect Claude" : "Connect Claude", systemImage: "link") {
                    claude.setClaudeEnabled(!claude.enabled)
                }
                if claude.summary().tone == .problem || claude.status == .connecting {
                    Button("Retry Now", systemImage: "arrow.clockwise") { claude.retryNow() }
                }
                if ClaudeDesktopSetup.installState != .added {
                    Button("Add Landscape Logics to Claude Desktop…", systemImage: "plus.circle") { ClaudeDesktopSetup.install() }
                }
            }
            Section("ChatGPT") {
                if chatGPT.enabled { status(chatGPT) }
                Button("ChatGPT…", systemImage: "bubble.left.and.bubble.right", action: openChatGPT)
                if chatGPT.enabled {
                    Button("Stop Sharing with ChatGPT", systemImage: "stop.circle") { chatGPT.stopSharing() }
                }
            }
            Section("Gemini") {
                if gemini.enabled { status(gemini) }
                Button(gemini.enabled ? "Disconnect Gemini (Antigravity)" : "Connect Gemini (Antigravity)", systemImage: "sparkles") {
                    gemini.setPersistentEnabled(!gemini.enabled)
                }
                if gemini.enabled, gemini.status == .connecting {
                    Button("Retry Now", systemImage: "arrow.clockwise") { gemini.retryNow() }
                }
            }
        } label: {
            // Ticks so "working for 12 s" and "not found" stay current while the toolbar is visible.
            TimelineView(.periodic(from: .now, by: 1)) { ctx in
                let lead = leading(ctx.date)
                Label("Assistants", systemImage: symbol(lead?.tone))
                    .foregroundStyle(color(lead?.tone))
                    .accessibilityValue(lead?.title ?? "Off")
                    .help(lead.map { [$0.title, $0.detail, $0.fix].compactMap { $0 }.joined(separator: " ") } ?? "Connect Claude, ChatGPT or Gemini to design in Landscape Logics")
            }
        }
        .accessibilityLabel("Assistants")
    }

    /// One disabled menu row with the status, and the detail and fix under it.
    @ViewBuilder private func status(_ bridge: AssistantBridge) -> some View {
        let s = bridge.summary()
        Text(s.title)
        if let detail = s.detail { Text(detail) }
        if let fix = s.fix { Text(fix) }
    }

    /// The assistant that most needs attention: working, then failing, then connected.
    private func leading(_ now: Date) -> AssistantStatusSummary? {
        let rank: (AssistantStatusSummary.Tone) -> Int = { tone in
            switch tone {
            case .busy: 4
            case .problem: 3
            case .ok: 2
            case .searching: 1
            case .off: 0
            }
        }
        return [claude, chatGPT, gemini]
            .filter(\.enabled)
            .map { $0.summary(now: now) }
            .max { rank($0.tone) < rank($1.tone) }
    }

    private func symbol(_ tone: AssistantStatusSummary.Tone?) -> String {
        switch tone {
        case .busy, .ok: "bubble.left.and.bubble.right.fill"
        case .problem: "exclamationmark.bubble"
        default: "bubble.left.and.bubble.right"
        }
    }

    private func color(_ tone: AssistantStatusSummary.Tone?) -> Color {
        switch tone {
        case .busy: .blue
        case .ok: GroundworkStyle.accent
        case .problem: .orange
        default: .primary
        }
    }
}

struct ChatGPTConnectionSheet: View {
    let editor: EditorHandle
    let projectName: String
    @Environment(\.dismiss) private var dismiss
    @State private var copied: CopyItem?
    private let bridge = AssistantBridge.chatGPT

    private enum CopyItem { case path, tunnel }

    var body: some View {
        VStack(spacing: 0) {
            WorkflowSheetHeader(
                title: "Connect ChatGPT",
                subtitle: "Use ChatGPT to plan, edit, and render a Landscape Logics project.",
                systemImage: "bubble.left.and.bubble.right"
            )
            .padding(22)
            Divider()
            VStack(alignment: .leading, spacing: 16) {
                sharingStatus
                setupStep("ChatGPT on the web", symbol: "globe") {
                    Text("Set up an OpenAI Secure MCP Tunnel for your workspace. Use its tunnel ID and runtime key in Terminal, then add it as a custom MCP server under ChatGPT Plugins.")
                    HStack {
                        Button(copied == .tunnel ? "Copied" : "Copy Tunnel Setup Command") { copy(tunnelCommand, item: .tunnel) }
                            .help("Set CONTROL_PLANE_TUNNEL_ID and CONTROL_PLANE_API_KEY in Terminal first. After setup, run tunnel-client run --profile groundwork.")
                        Link("Secure Tunnel Guide", destination: URL(string: "https://developers.openai.com/api/docs/guides/secure-mcp-tunnels")!)
                    }
                }
                setupStep("Local Codex in the ChatGPT desktop app", symbol: "desktopcomputer") {
                    Text("In Settings → MCP servers, add a STDIO server named Landscape Logics. Paste the helper path as the command and add two arguments, `--client` and `chatgpt`. Save and restart the connection.")
                    Button(copied == .path ? "Copied" : "Copy Helper Path") { copy(helperPath, item: .path) }
                }
            }
            .padding(22)
            Divider()
            HStack(spacing: 10) {
                if bridge.enabled {
                    Button("Stop Sharing", role: .destructive) { bridge.stopSharing() }
                }
                Spacer()
                Button("Done") { dismiss() }
                    .keyboardShortcut(.defaultAction)
                if !bridge.isSharing(editor) {
                    Button("Share This Project") { bridge.share(editor) }
                        .buttonStyle(.borderedProminent)
                }
            }
            .padding(.horizontal, 22)
            .padding(.vertical, 14)
            .background(.bar)
        }
        .frame(width: 540)
    }

    private var sharingStatus: some View {
        VStack(alignment: .leading, spacing: 5) {
            Label(statusTitle, systemImage: statusSymbol)
                .font(.headline)
                .foregroundStyle(bridge.status == .connected ? GroundworkStyle.accent : .primary)
            Text(statusMessage)
                .font(.callout)
                .foregroundStyle(.secondary)
                .fixedSize(horizontal: false, vertical: true)
            if bridge.enabled {
                let s = bridge.summary()
                Text([s.title, s.detail, s.fix].compactMap { $0 }.joined(separator: " · "))
                    .font(.caption)
                    .foregroundStyle(s.tone == .problem ? Color.orange : Color.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(13)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color(nsColor: .controlBackgroundColor), in: RoundedRectangle(cornerRadius: 10))
        .overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(.primary.opacity(0.12)) }
        .accessibilityElement(children: .combine)
    }

    private var statusTitle: String {
        switch bridge.status {
        case .off: "Sharing is off"
        case .connecting: "Waiting for the local connector"
        case .connected: "Local connector ready"
        }
    }

    private var statusSymbol: String {
        switch bridge.status {
        case .off: "lock"
        case .connecting: "clock"
        case .connected: "checkmark.circle.fill"
        }
    }

    private var statusMessage: String {
        if bridge.isSharing(editor) {
            return "ChatGPT can read and edit \(projectName). Stop sharing at any time, or close the shared project."
        }
        if let shared = bridge.sharedProjectName {
            return "Currently sharing \(shared). Share This Project switches access to \(projectName)."
        }
        return "Share This Project gives the connected ChatGPT client access to read and edit \(projectName)."
    }

    private func setupStep<Content: View>(_ title: String, symbol: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 7) {
            Label(title, systemImage: symbol)
                .font(.headline)
                .accessibilityAddTraits(.isHeader)
            content()
                .font(.callout)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var helperPath: String {
        Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/landscapelogics-mcp").path
    }

    private var tunnelCommand: String {
        let command = "\(shellQuoted(helperPath)) --client chatgpt"
        return "tunnel-client init --sample sample_mcp_stdio_local --profile groundwork --tunnel-id \"$CONTROL_PLANE_TUNNEL_ID\" --mcp-command \(shellQuoted(command))"
    }

    private func shellQuoted(_ value: String) -> String {
        "'" + value.replacingOccurrences(of: "'", with: "'\\''") + "'"
    }

    private func copy(_ value: String, item: CopyItem) {
        NSPasteboard.general.clearContents()
        if NSPasteboard.general.setString(value, forType: .string) { copied = item }
    }
}
