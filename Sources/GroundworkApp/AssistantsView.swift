import AppKit
import SwiftUI

struct AssistantsButton: View {
    let openChatGPT: () -> Void
    private let claude = AssistantBridge.claude
    private let chatGPT = AssistantBridge.chatGPT
    private let gemini = AssistantBridge.gemini

    var body: some View {
        Menu {
            Button(gemini.enabled ? "Disconnect Gemini (Antigravity)" : "Connect Gemini (Antigravity)", systemImage: "sparkles") {
                gemini.setPersistentEnabled(!gemini.enabled)
            }
            Divider()
            Button("ChatGPT…", systemImage: "bubble.left.and.bubble.right", action: openChatGPT)
            if chatGPT.enabled {
                Button("Stop Sharing with ChatGPT", systemImage: "stop.circle") { chatGPT.stopSharing() }
            }
            Divider()
            Button(claude.enabled ? "Disconnect Claude" : "Connect Claude", systemImage: "link") {
                claude.setClaudeEnabled(!claude.enabled)
            }
        } label: {
            Label("Assistants", systemImage: hasConnection ? "bubble.left.and.bubble.right.fill" : "bubble.left.and.bubble.right")
        }
        .accessibilityLabel("Assistants")
        .help(help)
    }

    private var hasConnection: Bool {
        claude.status == .connected || chatGPT.status == .connected || gemini.status == .connected
    }

    private var help: String {
        let geminiStatus: String
        switch gemini.status {
        case .off: geminiStatus = "Gemini off"
        case .connecting: geminiStatus = "Waiting for Gemini (Antigravity)"
        case .connected:
            let tool = gemini.lastTool?.replacingOccurrences(of: "_", with: " ")
            geminiStatus = tool.map { "Gemini last request · \($0)" } ?? "Gemini connected"
        }
        let claudeStatus: String
        switch claude.status {
        case .off: claudeStatus = "Claude off"
        case .connecting: claudeStatus = "Waiting for Claude connector"
        case .connected:
            let tool = claude.lastTool?.replacingOccurrences(of: "_", with: " ")
            claudeStatus = tool.map { "Claude last request · \($0)" } ?? "Claude connected"
        }
        let chatGPTStatus = chatGPT.sharedProjectName.map { "Sharing \($0) with ChatGPT" } ?? "ChatGPT off"
        return "\(geminiStatus) · \(chatGPTStatus) · \(claudeStatus)"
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
                subtitle: "Use ChatGPT to plan, edit, and render a Groundwork project.",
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
                    Text("In Settings → MCP servers, add a STDIO server named Groundwork. Paste the helper path as the command and add two arguments, `--client` and `chatgpt`. Save and restart the connection.")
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
            if let tool = bridge.lastTool, bridge.status == .connected {
                Text("Last request · \(tool.replacingOccurrences(of: "_", with: " "))")
                    .font(.caption)
                    .foregroundStyle(.secondary)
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
        Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/groundwork-mcp").path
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
