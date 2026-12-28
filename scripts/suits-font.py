# SPDX-License-Identifier: AGPL-3.0-or-later
"""
Builds src/ui/assets/suits.woff2: a four-glyph font holding the suit shapes
drawn for the design (docs/design-assets/suits.svg) at ♠ ♥ ♦ ♣.

It sits first in the font stack with a unicode-range of just those four
characters, so every suit the app writes, on a card, in the strip or inside
a sentence, is our drawn shape on every device instead of whatever the
device's own font has (docs/design.md → Cards). Run by hand when the shapes
change; the output is committed:

    python3 -m venv /tmp/fontenv && /tmp/fontenv/bin/pip install fonttools brotli
    /tmp/fontenv/bin/python scripts/suits-font.py
"""

import pathlib
import re

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.pens.transformPen import TransformPen
from fontTools.svgLib.path import parse_path

ROOT = pathlib.Path(__file__).resolve().parent.parent
SVG = (ROOT / 'docs/design-assets/suits.svg').read_text()
OUT = ROOT / 'src/ui/assets/suits.woff2'

UPM = 1000
ADVANCE = 720      # a suit is a little narrower than it is tall, like a text glyph
SCALE = 6.6        # the 100-unit drawing becomes 660 units
LEFT = (ADVANCE - 100 * SCALE) / 2
BASE = -30         # the drawing's bottom sits just under the baseline

CODEPOINTS = {'S': 0x2660, 'H': 0x2665, 'D': 0x2666, 'C': 0x2663}
NAMES = {'S': 'spade', 'H': 'heart', 'D': 'diamond', 'C': 'club'}

paths = dict(re.findall(r'<symbol id="([SHDC])"[^>]*><path d="([^"]+)"', SVG))
assert set(paths) == set(CODEPOINTS), paths.keys()

fb = FontBuilder(UPM, isTTF=False)
order = ['.notdef'] + [NAMES[s] for s in 'SHDC']
fb.setupGlyphOrder(order)
fb.setupCharacterMap({CODEPOINTS[s]: NAMES[s] for s in 'SHDC'})

charstrings = {}
empty = T2CharStringPen(ADVANCE, None)
charstrings['.notdef'] = empty.getCharString()
for s in 'SHDC':
    pen = T2CharStringPen(ADVANCE, None)
    # SVG's y runs down; a font's runs up.
    parse_path(paths[s], TransformPen(pen, (SCALE, 0, 0, -SCALE, LEFT, BASE + 100 * SCALE)))
    charstrings[NAMES[s]] = pen.getCharString()

fb.setupCFF('WhimsySuits', {'FullName': 'Whimsy Suits'}, charstrings, {})
fb.setupHorizontalMetrics({name: (ADVANCE, 0) for name in order})
fb.setupHorizontalHeader(ascent=800, descent=-200)
fb.setupNameTable({'familyName': 'Whimsy Suits', 'styleName': 'Regular'})
fb.setupOS2(sTypoAscender=800, sTypoDescender=-200, usWinAscent=800, usWinDescent=200)
fb.setupPost()
fb.font.flavor = 'woff2'
OUT.parent.mkdir(parents=True, exist_ok=True)
fb.save(str(OUT))
print(OUT, OUT.stat().st_size, 'bytes')
