import SwiftUI

struct FieldPalette {
    let dark: Bool

    var bg: Color { dark ? Color(hex: 0x111A16) : Color(hex: 0xF4F7F2) }
    var paper: Color { dark ? Color(hex: 0x1B2822) : Color(hex: 0xFFFFFF) }
    var well: Color { dark ? Color(hex: 0x15221B) : Color(hex: 0xEAF0E8) }
    var raised: Color { dark ? Color(hex: 0x26382E) : Color(hex: 0xE1ECE1) }
    var line: Color { dark ? Color(hex: 0x364A3F) : Color(hex: 0xCFDCD1) }
    var ink: Color { dark ? Color(hex: 0xEDF5E9) : Color(hex: 0x16241D) }
    var muted: Color { dark ? Color(hex: 0xADC1B5) : Color(hex: 0x53695D) }
    var hero: Color { dark ? Color(hex: 0x18382E) : Color(hex: 0x1D4133) }
    var heroInk: Color { Color(hex: 0xF5F9EF) }
    var heroMuted: Color { Color(hex: 0xD0E2D5) }
    var primaryBg: Color { dark ? Color(hex: 0xD6EDAA) : Color(hex: 0x1E4635) }
    var primaryInk: Color { dark ? Color(hex: 0x192A19) : Color(hex: 0xF5F9EF) }
    var secondaryBg: Color { dark ? Color(hex: 0x24372C) : Color(hex: 0xE7F0E6) }
    var secondaryInk: Color { dark ? Color(hex: 0xDBEFDB) : Color(hex: 0x1C3C2D) }
    var pillBg: Color { dark ? Color(hex: 0x263C2D) : Color(hex: 0xE3EFE2) }
    var pillInk: Color { dark ? Color(hex: 0xC7E5B5) : Color(hex: 0x244936) }
    var bannerBg: Color { dark ? Color(hex: 0x243D30) : Color(hex: 0xE4F1E4) }
    var bannerInk: Color { dark ? Color(hex: 0xD8EDD9) : Color(hex: 0x1C3A2C) }
    var warningBg: Color { dark ? Color(hex: 0x43351D) : Color(hex: 0xFDF3DC) }
    var warningInk: Color { dark ? Color(hex: 0xF7DDA7) : Color(hex: 0x6D4C16) }
    var dangerBg: Color { dark ? Color(hex: 0x913937) : Color(hex: 0xA93834) }
    var dangerInk: Color { Color(hex: 0xFFF1ED) }
    var accentDot: Color { dark ? Color(hex: 0xA8CF78) : Color(hex: 0x3F8C56) }
}
