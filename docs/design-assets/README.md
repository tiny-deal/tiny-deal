# Design assets

The textures and shapes drawn on the design canvases, committed so that
building the design (`docs/design.md`, `docs/plans/06-…` onward) never
depends on a canvas. Sources, not build inputs: a plan copies what it needs
into `src/ui/assets/` and imports it from there.

| File | What it is | Used as, on the canvases |
|---|---|---|
| `felt.svg` | felt noise, 180×180 tile | every felt surface: `background-size: 180px`, opacity .5 over the base colour. The app ships it pre-rendered (`src/ui/assets/felt.webp`: this drawing at half its alpha, 180px, WebP at quality .8, 30 KB), because an SVG noise filter costs hundreds of milliseconds every time the felt is painted |
| `grain.svg` | wood grain, 600×600 tile | retired: the Kitchen table has no grain now (a faint mottle and tooth drawn in CSS, plus the mug ring); `grain.webp` was removed |
| `speckle.svg` | moulded-plastic speckle | the folding table. Retired with that table (its players moved to green baize) |
| `back-rosette.svg` | the Rosette's engraved circles, 24×24 tile | tiled inside a back's white margin at 12% of the card's width, over the ink; a pale inset line at the field's edge |
| `back-emblem.svg` | the four-suit emblem | inside the Rosette's oval medallion (40% × 54% of the card's width, centred, filled with the ink); alone in the Framed back |
| `back-diamond.svg` | the Diamond pattern, a tile | the Diamond back, at 7.5% of the card's width |
| `corner-flourish.svg` | the casino frame's corner, 48×48 | retired: the frame is drawn in `src/ui/styles/surfaces.css` now |
| `suits.svg` | the four suit shapes, 100×100 | every suit on a card, in the strip and in sentences: drawn, never a font glyph |

On a card, sizes are in card widths (the canvas card was 56px wide): the
jumbo index sits .04 in from the top-left corner, its rank .44 tall (weight
700, `font-stretch` 80%, letter-spacing −.03em) over a suit .28 wide; the
large suit is .4 wide, .08 in from the right and .07 from the bottom. A
back's white margin is .05 of the width; the corner radius is .07.
