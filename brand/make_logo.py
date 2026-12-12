import sys, os
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
import cairosvg

OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True)
FONT = "/usr/share/fonts/opentype/inter/InterDisplay-Bold.otf"

C1, C2, C3 = "#B6F23A", "#19C37D", "#0B9FC4"   # lime, emerald, teal
LEAF = "#FFE14D"
INK = "#0E2A22"

def defs(id_):
    return (f'<defs><linearGradient id="{id_}" x1="0" y1="0" x2="1" y2="1">'
            f'<stop offset="0" stop-color="{C1}"/><stop offset="0.55" stop-color="{C2}"/>'
            f'<stop offset="1" stop-color="{C3}"/></linearGradient></defs>')

# The mark, drawn on a 1024 grid: a white L (ground line and stem) with a yellow leaf in its corner.
GLYPH = ('<path d="M308 300 A64 64 0 0 1 436 300 V626 H720 A64 64 0 0 1 720 754 H372 A64 64 0 0 1 308 690 Z" fill="#FFFFFF"/>'
         f'<path d="M488 590 Q 488 352 726 352 Q 726 590 488 590 Z" fill="{LEAF}"/>')

def mark(x=0, y=0, size=1024, radius=232, gid="ll"):
    s = size / 1024
    return (f'<g transform="translate({x} {y}) scale({s})">'
            f'<rect width="1024" height="1024" rx="{radius}" fill="url(#{gid})"/>{GLYPH}</g>')

def svg(w, h, body, gid="ll"):
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">{defs(gid)}{body}</svg>'

def text_path(txt, size):
    f = TTFont(FONT); gs = f.getGlyphSet(); cmap = f.getBestCmap(); upm = f["head"].unitsPerEm
    hmtx = f["hmtx"]; s = size / upm; x = 0; parts = []
    for ch in txt:
        g = cmap[ord(ch)]
        pen = SVGPathPen(gs)
        gs[g].draw(TransformPen(pen, (s, 0, 0, -s, x, 0)))
        d = pen.getCommands()
        if d: parts.append(d)
        x += hmtx[g][0] * s - size * 0.01
    return " ".join(parts), x

def write(name, content):
    open(os.path.join(OUT, name), "w").write(content)

# 1. App mark, full bleed rounded square.
write("landscape-logics-mark.svg", svg(1024, 1024, mark()))
# 2. Square, no rounding (Android adaptive layers, iOS: the OS rounds it).
write("landscape-logics-mark-square.svg", svg(1024, 1024, mark(radius=0)))
# 3. macOS tile: 824 rounded square on a transparent 1024 canvas.
write("landscape-logics-mac-tile.svg", svg(1024, 1024, mark(100, 100, 824, 232)))
# 4. Android adaptive foreground: glyph only, scaled into the 66% safe zone, transparent.
write("landscape-logics-foreground.svg",
      f'<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">'
      f'<g transform="translate(512 512) scale(0.95) translate(-546 -495)">{GLYPH}</g></svg>')
# 5. Wordmarks.
d, tw = text_path("Landscape Logics", 150)
H = 240; W = int(H + 48 + tw + 24)
for name, ink in [("landscape-logics-wordmark.svg", INK), ("landscape-logics-wordmark-light.svg", "#FFFFFF")]:
    write(name, svg(W, H, mark(0, 0, H, 232) + f'<path transform="translate({H + 48} 175)" d="{d}" fill="{ink}"/>'))

for f in os.listdir(OUT):
    if f.endswith(".svg"):
        cairosvg.svg2png(url=os.path.join(OUT, f), write_to=os.path.join(OUT, f[:-4] + "-preview.png"),
                         output_width=1024 if "wordmark" not in f else None)
print(W, H)
