/* -------------------------------------------------------------------------
   tiny-deal · __Label__'s own pieces. The table is the kit's __SEATS_WORD__ seats
   (src/ui/styles/kit.css); what only __Label__ has lives here, every class
   beginning `__key__-` (CLAUDE.md, rule 8). Loaded with the game's own chunk.
   ------------------------------------------------------------------------- */

/* Legibility floor for the __HAND__-card fan (rule 6): each card's sliver clears its index. */
.__key__-hand {
  min-width: calc(var(--card-w) * 5 + 40px);
}
.__key__-hand .card {
  margin-left: calc(min(var(--hand-step), (100% - var(--card-w)) / __HAND_GAPS__) - var(--card-w));
}
.__key__-hand .card:first-child {
  margin-left: 0;
}
//#seats 2
/* Trump: on the left of the middle, where a stock would lie. */
.kit .__key__-trump {
  left: 50%;
}
/* Each pile lies to one side of its place; its count lies on it. */
.__key__-table .kit__place--you .kit-tallies {
  left: calc(50% - var(--card-w) * 1.1);
}
.__key__-table .kit__place--across .kit-tallies {
  left: calc(50% + var(--card-w) * 1.1);
}
//#end
//#seats 4
/* A side seat's name is part of the HUD: over its hand and over anything that flies. */
.stage .kit--4.__key__-table .__key__-label {
  z-index: var(--z-hud);
}
/* Trump: the middle's bottom-left corner, level with your pile and clear of every name. */
.kit .__key__-trump {
  left: 0;
  top: calc(var(--card-w) * 4.94);
  translate: 0 -50%;
}
//#end
//#seats 3
/*
 * The middle's places, in card widths from its top-left corner: each seat's tricks on the line from its hand to the
 * trick, whose centre is about (2.41, 1.82).
 */
.kit--3 .__key__-side--left {
  grid-area: left;
}
.kit--3 .__key__-side--right {
  grid-area: right;
}
.__key__-place {
  --per-row: 1;
  position: absolute;
  width: var(--pile-w);
  height: var(--pile-h);
  /* Centred on its place by margins, not a translate, which would make it a layer and hold its tally under flights. */
  margin: calc(var(--pile-h) / -2) 0 0 calc(var(--pile-w) / -2);
}
.__key__-place--left {
  left: calc(var(--card-w) * 0.7);
  top: calc(var(--card-w) * 1.48);
}
.__key__-place--right {
  left: calc(var(--card-w) * 3.98);
  top: calc(var(--card-w) * 1.48);
}
.__key__-place--bottom {
  left: calc(var(--card-w) * 2.34);
  top: calc(var(--card-w) * 4.08);
}
.__key__-place .kit-pack {
  width: var(--pin-w);
  height: var(--pin-h);
  --edge-step: calc(var(--pin-w) * 0.021);
}
/* Trump: above the trick, clear of every pile. */
.kit .__key__-trump {
  left: 50%;
  top: 4px;
}
/* A side seat's name keeps to its half of the table: a room's longest ends in an ellipsis. */
.__key__-table .kit3__name {
  max-width: 50%;
}
.__key__-table .kit3__name .kit-name,
.__key__-table .kit3__name .kit-name__text {
  min-width: 0;
  max-width: 100%;
}
.__key__-table .kit3__name .kit-name {
  grid-template-columns: minmax(0, 1fr) auto;
}
.__key__-table .kit3__name .kit-name__text {
  overflow: hidden;
  text-overflow: ellipsis;
}
.__key__-table .kit3__name .kit-name__label > span {
  overflow: hidden;
  text-overflow: ellipsis;
}
.__key__-trick {
  position: absolute;
  inset: 0;
}
.__key__-slot {
  position: absolute;
  width: var(--card-w);
  height: var(--card-h);
  translate: -50% -50%;
  display: grid;
  place-items: center;
}
.__key__-slot--bottom {
  left: calc(var(--card-w) * 2.34);
  top: calc(var(--card-w) * 2.71);
  rotate: -1deg;
}
.__key__-slot--left {
  left: calc(var(--card-w) * 2.02);
  top: calc(var(--card-w) * 1.29);
  rotate: -5deg;
}
.__key__-slot--right {
  left: calc(var(--card-w) * 2.87);
  top: calc(var(--card-w) * 1.46);
  rotate: 4deg;
}
//#end
