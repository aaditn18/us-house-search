// The Harbor palette (docs/VISION.md, Principles). Each colour is light-dark(light, dark): the host's theme picks one,
// through the color-scheme that useHostStyles sets. Text, surfaces and fonts come from the host's own variables.
export const css = `
:root {
  color-scheme: light dark;
  --accent: light-dark(#0F6E78, #138290);
  /* A Match and a Similar Home, on the Home Cards' tags and the Results Map's pins: 3:1 or better on the white pins and
     on both themes' surfaces. */
  --match: #15803D;
  --similar: #EA580C;
  --tint: light-dark(#DDF0F1, #123437);
  --text: var(--color-text-primary, light-dark(#0d0d0d, #ececec));
  --muted: var(--color-text-secondary, light-dark(#5F6B6D, #a3adaf));
  --surface: var(--color-background-primary, light-dark(#ffffff, #212121));
  --line: var(--color-border-primary, light-dark(#e3e6e6, #3a4244));
}
body { margin: 0; font-family: var(--font-sans, system-ui, -apple-system, "Segoe UI", sans-serif); color: var(--text); }
.home-cards { padding: 4px 0; }
/* The Results Panel fills ChatGPT's side panel, laid out as the vision's side panel mockup. */
.home-cards.panel { padding: 20px 24px; }
.heading { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; margin: 0 0 14px; }
.title { margin: 0; font-size: 24px; font-weight: 700; line-height: 1.25; }
.count { margin: 0; flex: none; font-size: 14px; color: var(--muted); }
/* As HiringCafe's grid: as many columns as fit cards at least 340px wide, each stretched to fill its row, at most three
   (#49's Plan Changes). It follows the grid's own width, so one, two or three columns as the side panel is resized:
   two from a 696px grid, three from 1052px. */
.grid {
  display: grid; gap: 16px; margin: 0; padding: 0; list-style: none;
  grid-template-columns: repeat(auto-fill, minmax(max(min(100%, 340px), calc((100% - 2 * 16px) / 3)), 1fr));
}
/* "Show more" sits centered under the grid, in the accent's outline; the end message takes its place past the last. */
.more {
  display: block; margin: 16px auto 0; padding: 8px 20px; border-radius: 999px; cursor: pointer;
  border: 1px solid var(--accent); background: transparent; color: light-dark(#0F6E78, #DDF0F1);
  font: inherit; font-size: 14px; font-weight: 600;
}
.more:hover { background: var(--tint); }
.more:focus-visible, .card:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.end { margin: 16px 0 0; text-align: center; font-size: 14px; color: var(--muted); }
.note { margin: 14px 0 0; font-size: 12px; line-height: 1.4; color: var(--muted); }
.summary { margin: 0 0 8px; font-weight: 600; }
.updated { margin: 6px 0 0; font-size: 12px; color: var(--muted); }
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 8px; padding: 0; list-style: none; }
.panel .chips { gap: 8px; margin-bottom: 16px; }
/* Must-haves are outlined in teal on the tint. In dark mode the text is the light tint, since the accent on #123437 is
   too hard to read. */
.chip {
  padding: 2px 9px; border-radius: 999px; font-size: 13px; font-weight: 600; border: 1px solid var(--accent);
  background: var(--tint); color: light-dark(#0F6E78, #DDF0F1);
}
.panel .chip { padding: 5px 12px; font-size: 14px; }
/* Nice-to-haves are outlined in gray, and Unchecked Requests dashed gray; their labels say so too, so color is never
   needed. */
.chip.nice { background: transparent; border-color: light-dark(#b9c1c2, #4d5658); color: var(--text); }
.chip.unchecked { background: transparent; border: 1px dashed var(--muted); color: var(--muted); font-weight: 500; }
/* A chip's ×, in its own color, with a target large enough to press; it fades while a refinement runs. */
.chip .remove {
  margin: -4px -6px -4px 4px; padding: 0 6px; min-width: 24px; min-height: 24px; border: 0; border-radius: 999px;
  background: transparent; color: inherit; font: inherit; font-size: 16px; line-height: 1; cursor: pointer;
}
.chip .remove:hover { background: light-dark(rgb(0 0 0 / 8%), rgb(255 255 255 / 12%)); }
.chip .remove:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.chip .remove[aria-disabled="true"] { cursor: default; opacity: 0.4; }
.chips:focus-visible { outline: 2px solid var(--accent); outline-offset: 4px; border-radius: 8px; }
/* A panel chip's label opens the editor at its row; "All filters", the first chip, opens it at the top. */
.chip .open { padding: 0; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
.chip .open:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; border-radius: 999px; }
/* The label's button covers the whole chip up to its ×, so a tap anywhere on the chip opens the editor. */
.panel .chip .open { margin: -5px -12px; padding: 5px 12px; border-radius: 999px; }
.panel .chip .open:has(+ .remove) { margin-right: 0; padding-right: 0; }
.panel .chip .remove { margin-right: -12px; padding: 0 12px 0 6px; }
.chip.all { background: var(--surface); color: var(--text); border-color: var(--line); }
/* The Criteria Editor ("All filters"), a modal dialog over the panel, one row per Criterion. */
.editor::backdrop { background: light-dark(rgb(0 0 0 / 35%), rgb(0 0 0 / 55%)); }
.editor {
  width: min(560px, calc(100% - 32px)); max-height: calc(100% - 48px); margin: 24px auto; overflow-y: auto;
  padding: 20px 24px; border: 1px solid var(--line);
  border-radius: var(--border-radius-lg, 12px); background: var(--surface); color: var(--text);
}
.editor h2 { margin: 0 0 12px; font-size: 20px; }
.editor fieldset {
  display: flex; flex-wrap: wrap; align-items: end; gap: 8px 12px; margin: 0; padding: 12px 0;
  border: 0; border-top: 1px solid var(--line);
}
.editor legend { float: left; width: 100%; margin-bottom: 4px; font-weight: 600; font-size: 14px; }
.editor label { display: grid; gap: 4px; font-size: 13px; color: var(--muted); }
.editor label.check { display: flex; align-items: center; gap: 6px; color: var(--text); }
.editor .types { display: flex; flex-wrap: wrap; gap: 8px 14px; width: 100%; }
.editor input[type="number"], .editor input[type="text"], .editor select {
  min-height: 32px; padding: 4px 8px; border: 1px solid var(--line); border-radius: 8px;
  background: var(--surface); color: var(--text); font: inherit; font-size: 14px;
}
.editor input[type="number"] { width: 120px; }
.editor .place { display: flex; flex-wrap: wrap; align-items: end; gap: 8px 12px; width: 100%; }
.editor .place label:first-child { width: 190px; }
.editor fieldset[aria-invalid="true"] input, .editor input[aria-invalid="true"] { border-color: light-dark(#a1281f, #ff8a80); }
.editor .commute { width: 100%; padding: 0 0 12px; border-top: 0; }
.editor .commute .address { flex: 1 1 220px; }
.editor .commute .hint { width: 100%; }
.editor .add {
  min-height: 32px; padding: 4px 12px; border: 1px solid var(--line); border-radius: 999px;
  background: var(--surface); color: var(--text); font: inherit; font-size: 14px; cursor: pointer;
}
.editor ul { display: flex; flex-wrap: wrap; gap: 8px; margin: 0; padding: 0; list-style: none; }
.editor ul li { display: flex; align-items: center; gap: 4px; font-size: 14px; }
.editor .remove {
  min-width: 24px; min-height: 24px; border: 0; border-radius: 999px; background: transparent; color: inherit;
  font-size: 16px; cursor: pointer;
}
.editor .problem { width: 100%; margin: 0; font-size: 13px; color: light-dark(#a1281f, #ff8a80); }
.editor .hint { margin: 0; font-size: 13px; color: var(--muted); }
.editor .actions { display: flex; justify-content: end; gap: 8px; padding-top: 16px; border-top: 1px solid var(--line); }
.editor .actions button {
  padding: 8px 18px; border-radius: 999px; border: 1px solid var(--line); background: transparent; color: var(--text);
  font: inherit; font-size: 14px; font-weight: 600; cursor: pointer;
}
.editor .actions .apply { border-color: var(--accent); background: var(--accent); color: #fff; }
.editor :is(input, select, button):focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
/* A new search's one line in the chat while it takes the side panel, quiet so nothing flashes. */
.opening { margin: 4px 0; font-size: 14px; color: var(--muted); }
.updating, .failed { margin: 0 0 12px; font-size: 14px; }
.updating { color: var(--muted); }
.failed { color: light-dark(#a1281f, #ff8a80); }
/* The search bar, as the mockup's: a wide field with a magnifier, and the accent's solid Search button at its right. */
.search { display: flex; gap: 10px; margin: 0 0 14px; }
.search input {
  flex: 1; min-width: 0; min-height: 44px; padding: 0 14px 0 40px; border: 1px solid var(--line); border-radius: 12px;
  color: var(--text); font: inherit; font-size: 15px;
  background: var(--surface) no-repeat 14px center / 16px
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%235F6B6D' stroke-width='2' stroke-linecap='round'%3E%3Ccircle cx='11' cy='11' r='7'/%3E%3Cpath d='m20 20-3.5-3.5'/%3E%3C/svg%3E");
}
.search button {
  flex: none; padding: 0 20px; border: 0; border-radius: 12px; background: var(--accent); color: #ffffff;
  font: inherit; font-size: 15px; font-weight: 600; cursor: pointer;
}
.search :is(input, button):focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.grid.dimmed { opacity: 0.45; transition: opacity 0.15s; }
.carousel {
  display: flex; gap: 12px; margin: 0; padding: 0 0 8px; list-style: none;
  overflow-x: auto; scroll-snap-type: x mandatory;
}
.card {
  flex: 0 0 220px; scroll-snap-align: start; overflow: hidden;
  background: var(--surface); border: 1px solid var(--line); border-radius: var(--border-radius-lg, 12px);
}
.tile {
  position: relative; display: grid; place-items: center; height: 112px; overflow: hidden; background: var(--tint);
}
.tile img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.pin {
  position: absolute; left: 50%; top: 50%; width: 14px; height: 14px; transform: translate(-50%, -50%);
  border-radius: 50%; background: var(--accent); border: 3px solid #ffffff; box-shadow: 0 1px 4px rgb(0 0 0 / 0.4);
}
.street { padding: 0 16px; text-align: center; font-weight: 600; color: var(--text); }
.tags { position: absolute; top: 8px; left: 8px; display: flex; gap: 4px; }
.tag {
  padding: 2px 8px; border-radius: var(--border-radius-sm, 6px);
  font-size: 12px; font-weight: 600; border: 1.5px solid var(--accent);
}
.tag.forSale { background: var(--accent); color: #ffffff; }
/* Outline in teal; the text takes the host text colour, since teal on a dark surface is below 4.5:1 contrast. */
.tag.forRent { background: var(--surface); color: var(--text); }
/* A Match's tag is outlined in green, a Similar Home's in orange, as on the Results Map, so each card says which it is.
   The text takes the host text colour, as on the For rent tag, since those colours are below 4.5:1 on a dark surface. */
.tag.match { background: var(--surface); color: var(--text); border-color: var(--match); font-weight: 500; }
.tag.similar { background: var(--surface); color: var(--text); border-color: var(--similar); font-weight: 500; }
.body { padding: 10px 12px 12px; }
.body p { margin: 0; }
.price { font-size: 18px; font-weight: 700; }
.body .facts { margin-top: 2px; font-size: 13px; }
.body .address { margin-top: 2px; font-size: 13px; color: var(--muted); }
/* In the panel a card is wide: its map on the left, its facts on the right. */
.grid .card { display: grid; grid-template-columns: 42% minmax(0, 1fr); }
.grid .tile { height: auto; min-height: 168px; }
/* The tile is narrow in two columns, so its Status and match tags stack instead of breaking mid-word. */
.grid .tags { flex-direction: column; align-items: flex-start; }
.tag { white-space: nowrap; }
.grid .body { padding: 14px 16px; }
.grid .price { font-size: 22px; }
.grid .body .facts, .grid .body .address { margin-top: 4px; font-size: 14px; }
/* One Criterion per line, so a long list wraps inside the 220px card instead of running off it. */
.reasons { display: grid; gap: 2px; margin: 6px 0 0; padding: 0; list-style: none; font-size: 13px; line-height: 1.35; }
.reasons .missed, .reasons .unknown { color: var(--muted); }
.reasons .met .mark { color: var(--accent); font-weight: 700; }
/* The card's one button, in the accent as the vision's buttons are. */
.handoff {
  display: block; width: 100%; margin-top: 10px; padding: 7px 12px; border: 0; border-radius: 999px; cursor: pointer;
  background: var(--accent); color: #ffffff; font: inherit; font-size: 13px; font-weight: 600;
}
.handoff:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
/* A Results Panel card opens the Quick Look from anywhere on it: its address button's click area covers the card, and
   the Handoff button sits above that area, so its click never also opens the Quick Look. */
.card.openable { position: relative; cursor: pointer; }
.card.openable:hover { border-color: var(--accent); }
.open-home {
  display: block; padding: 0; border: 0; background: none; color: var(--muted); font: inherit; text-align: left;
  cursor: pointer;
}
.open-home::after { content: ""; position: absolute; inset: 0; }
.open-home:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 4px; }
.card.openable .handoff { position: relative; z-index: 1; }
/* The Quick Look, as the owner's two vision images lay it out: the compact list on the left, the open Home on the
   right, and only the open Home below 720px. Its foot adds the bottom safe area ChatGPT reports, for its message box,
   which floats over the widget's bottom in full view (spike #69). */
.quick-look {
  display: grid; grid-template-columns: 260px minmax(0, 1fr); gap: 24px;
  padding-bottom: calc(24px + var(--safe-area-bottom, 0px));
}
.quick-look.narrow { grid-template-columns: minmax(0, 1fr); }
.compact {
  position: sticky; top: 0; display: grid; align-content: start; gap: 8px; max-height: 100vh; margin: 0; padding: 0;
  overflow-y: auto; list-style: none;
}
.compact button {
  display: grid; grid-template-columns: 76px minmax(0, 1fr); gap: 10px; width: 100%; padding: 8px;
  border: 1px solid var(--line); border-radius: var(--border-radius-lg, 12px); background: var(--surface);
  color: var(--text); font: inherit; text-align: left; cursor: pointer;
}
.compact button[aria-current="true"] { border-color: var(--accent); background: var(--tint); }
.compact button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.thumb { display: block; height: 56px; overflow: hidden; border-radius: 8px; background: var(--tint); }
.thumb img { display: block; width: 100%; height: 100%; object-fit: cover; }
.compact-body { display: grid; gap: 1px; min-width: 0; font-size: 13px; }
.compact-price { font-size: 16px; font-weight: 700; }
.compact-street { overflow: hidden; color: var(--muted); white-space: nowrap; text-overflow: ellipsis; }
.look-bar { display: flex; align-items: center; gap: 8px; margin: 0 0 14px; }
.look-bar .position { margin-left: auto; font-size: 14px; color: var(--muted); }
.look-bar button {
  min-height: 36px; padding: 0 14px; border: 1px solid var(--line); border-radius: 10px; background: transparent;
  color: var(--text); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer;
}
.look-bar .arrow { min-width: 36px; padding: 0; font-size: 18px; }
.look-bar .arrow[aria-disabled="true"] { cursor: default; opacity: 0.4; }
.look-bar button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
/* The picture keeps its map's own shape, 720 x 400, so it is drawn at its size rather than stretched. */
.quick-look article .tile { height: auto; aspect-ratio: 720 / 400; border-radius: var(--border-radius-lg, 12px); }
.quick-look article p { margin: 0; }
/* The Quick Look's larger map loads under the shown one, out of sight, until HomePicture swaps it in. */
.tile img.sharper { opacity: 0; pointer-events: none; }
.picture-switch { display: flex; gap: 4px; min-width: 0; margin: 0 0 8px; padding: 0; border: 0; }
.picture-switch button {
  min-height: 32px; padding: 0 12px; border: 1px solid var(--line); border-radius: 999px; background: transparent;
  color: var(--text); font: inherit; font-size: 13px; font-weight: 600; cursor: pointer;
}
.picture-switch button[aria-pressed="true"] { border-color: var(--accent); background: var(--tint); }
.picture-switch button:focus-visible, .gallery:focus-visible, .photo-step:focus-visible {
  outline: 2px solid var(--accent); outline-offset: 2px;
}
/* A horizontal drag is the gallery's swipe, so only vertical scrolling stays with the page. */
.gallery { position: relative; touch-action: pan-y; user-select: none; border-radius: var(--border-radius-lg, 12px); }
/* A listing photo is shown whole, as Zillow frames it, rather than cropped to the map's shape. */
.gallery .tile { background: #000000; }
.gallery .tile img { object-fit: contain; }
.photo-step {
  position: absolute; top: 50%; width: 36px; height: 36px; transform: translateY(-50%);
  border: none; border-radius: 50%; background: rgb(0 0 0 / 0.55); color: #ffffff; font-size: 20px; cursor: pointer;
}
.photo-step.previous { left: 8px; }
.photo-step.next { right: 8px; }
.counter {
  position: absolute; right: 8px; bottom: 8px; padding: 2px 8px; border-radius: var(--border-radius-sm, 6px);
  background: rgb(0 0 0 / 0.6); color: #ffffff; font-size: 12px; font-weight: 600;
}
.quick-look .listed { margin-top: 12px; font-size: 13px; color: var(--muted); }
.quick-look article .price { margin-top: 4px; font-size: 28px; font-weight: 700; }
.quick-look h3 { margin: 2px 0 0; font-size: 16px; font-weight: 500; }
.quick-look h3:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 4px; }
.quick-look article .facts { margin-top: 4px; font-weight: 600; }
.matched {
  margin-top: 14px; padding: 12px 14px; border: 1px solid var(--accent); border-radius: var(--border-radius-lg, 12px);
  background: var(--tint);
}
.matched h4, .history h4 { margin: 0 0 6px; font-size: 14px; font-weight: 700; }
.fact-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 12px 16px; margin: 16px 0 0; }
.fact-grid dt { font-size: 12px; color: var(--muted); }
.fact-grid dd { margin: 2px 0 0; font-weight: 600; overflow-wrap: anywhere; }
.history { margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--line); }
.history .status-line { display: grid; grid-template-columns: 110px minmax(0, 1fr) auto; gap: 8px; color: var(--text); }
.history p, .quick-look .loading { font-size: 14px; color: var(--muted); }
.from-zillow { margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--line); font-size: 14px; }
.from-zillow h4 { margin: 0 0 6px; font-size: 14px; font-weight: 700; }
.from-zillow .description { margin: 0; white-space: pre-line; }
.quick-look .loading { margin-top: 16px; }
.quick-look .handoff { margin-top: 18px; padding: 10px 14px; font-size: 15px; }
/* The questions as outlined pills under the Zillow button, as the owner's vision image shows them. */
.ask { margin-top: 18px; }
.ask h4 { margin: 0 0 8px; font-size: 14px; font-weight: 700; }
.questions { display: flex; flex-wrap: wrap; gap: 8px; }
.questions button {
  padding: 8px 14px; border: 1px solid var(--accent); border-radius: 999px; background: none; color: var(--accent);
  font: inherit; font-size: 14px; font-weight: 600; cursor: pointer;
}
.questions button:hover { background: var(--tint); }
.questions button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.ask .failed { margin: 8px 0 0; }
.quick-look .source { margin-top: 10px; font-size: 12px; color: var(--muted); }
/* The Results Map in the chat. The street picture is light in both themes, so its pins and background are too. */
.results-map { max-width: 700px; padding: 4px 0; }
.results-map .range { margin: 0 0 6px; font-size: 14px; font-weight: 600; }
.map-area {
  position: relative; overflow: hidden; aspect-ratio: 700 / 420; background: #eef1ee;
  border-radius: var(--border-radius-lg, 12px);
}
.map-area img { position: absolute; inset: 0; width: 100%; height: 100%; }
.results-map ul { margin: 0; padding: 0; list-style: none; }
/* A pin is a white bubble whose pointer's tip is on its Home. */
.map-pin {
  position: absolute; transform: translate(-50%, calc(-100% - 7px)); padding: 3px 8px; border-radius: 999px;
  border: 2px solid var(--kind); background: #ffffff; color: #0d0d0d; box-shadow: 0 1px 4px rgb(0 0 0 / 0.4);
  font-size: 13px; font-weight: 600; line-height: 18px; white-space: nowrap;
}
.map-pin::after {
  content: ""; position: absolute; left: 50%; top: 100%; transform: translateX(-50%);
  border: 6px solid transparent; border-bottom: 0; border-top: 8px solid var(--kind);
}
.map-pin.match { --kind: var(--match); }
.map-pin.similar { --kind: var(--similar); }
/* A group's button covers its whole pin, border and pointer included. */
.map-pin button { padding: 0; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
.map-pin button::after { content: ""; position: absolute; inset: -4px -4px -10px; }
.map-pin:has(button:focus-visible) { outline: 2px solid #0d0d0d; outline-offset: 2px; }
.map-pin button:focus-visible { outline: none; }
/* A group's prices, over the map and its pins. Unlike the pins, the list follows the host's theme, so its green and
   orange are darker on light and lighter on dark, for 4.5:1 or better. */
.results-map .group-list {
  position: absolute; z-index: 1; box-sizing: border-box; overflow-y: auto; padding: 8px 12px;
  border: 1px solid var(--line); border-radius: var(--border-radius-lg, 12px); background: var(--surface);
  box-shadow: 0 2px 10px rgb(0 0 0 / 0.3); font-size: 14px; font-weight: 600; line-height: 1.5;
}
.group-list .match { color: light-dark(#15803D, #4ADE80); }
.group-list .similar { color: light-dark(#B45309, #FB923C); }
.map-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 12px; margin-top: 8px; }
.map-foot p { margin: 0; font-size: 12px; color: var(--muted); }
.map-key { display: flex; gap: 6px; }
/* Read by screen readers, never seen. */
.unseen { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
`;
