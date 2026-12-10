import AppKit
import SwiftUI

enum GroundworkStyle {
    static let accent = Color(nsColor: NSColor(name: nil) { appearance in
        appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
            ? NSColor(hex: "#A6CBB0")
            : NSColor(hex: "#325E4A")
    })
}

/// A compact, persistent header that keeps viewport actions off the drawing surface.
struct WorkspaceHeader<Actions: View>: View {
    let title: String
    let symbol: String
    @ViewBuilder let actions: () -> Actions

    var body: some View {
        HStack(spacing: 8) {
            Label {
                Text(title)
                    .lineLimit(1)
                    .foregroundStyle(.primary)
            } icon: {
                Image(systemName: symbol)
                    .foregroundStyle(GroundworkStyle.accent)
            }
            .font(.system(size: 12, weight: .semibold))
            .accessibilityAddTraits(.isHeader)
            Spacer(minLength: 0)
            actions()
        }
        .padding(.horizontal, 12)
        .frame(height: 42)
        .background(Color(nsColor: .controlBackgroundColor))
        .overlay(alignment: .bottom) { Divider() }
    }
}

struct WorkspaceIconButton: View {
    let title: String
    let symbol: String
    let action: () -> Void
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.isEnabled) private var isEnabled
    @State private var hovered = false

    var body: some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.system(size: 13, weight: .medium))
                .foregroundStyle(hovered && isEnabled ? GroundworkStyle.accent : .secondary)
                .frame(width: 28, height: 28)
                .background(
                    GroundworkStyle.accent.opacity(hovered && isEnabled ? 0.12 : 0),
                    in: RoundedRectangle(cornerRadius: 7, style: .continuous)
                )
                .contentShape(Rectangle())
        }
        .buttonStyle(.borderless)
        .onHover { hovered = $0 }
        .animation(reduceMotion ? nil : .easeOut(duration: 0.14), value: hovered)
        .accessibilityLabel(title)
        .help(title)
    }
}
