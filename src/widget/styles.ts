// The Harbor palette (docs/VISION.md, Principles). Each colour is light-dark(light, dark): the host's theme picks one,
// through the color-scheme that useHostStyles sets. Text, surfaces and fonts come from the host's own variables.
export const css = `
:root {
  color-scheme: light dark;
  --accent: light-dark(#0F6E78, #138290);
  --tint: light-dark(#DDF0F1, #123437);
  --text: var(--color-text-primary, light-dark(#0d0d0d, #ececec));
  --muted: var(--color-text-secondary, light-dark(#5F6B6D, #a3adaf));
  --surface: var(--color-background-primary, light-dark(#ffffff, #212121));
  --line: var(--color-border-primary, light-dark(#e3e6e6, #3a4244));
}
body { margin: 0; font-family: var(--font-sans, system-ui, -apple-system, "Segoe UI", sans-serif); color: var(--text); }
.home-cards { padding: 4px 0; }
/* The Results Panel fills ChatGPT's side panel; its two-column grid of cards wraps to one column when narrow. */
.home-cards.panel { padding: 16px 20px; }
.grid {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); gap: 12px;
  margin: 0; padding: 0; list-style: none;
}
.count { margin: 0 0 8px; font-weight: 600; }
.updated { margin: 6px 0 0; font-size: 12px; color: var(--muted); }
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 8px; padding: 0; list-style: none; }
/* Must-haves are filled. In dark mode the text is the light tint, since the accent on #123437 is too hard to read. */
.chip {
  padding: 2px 9px; border-radius: 999px; font-size: 13px; font-weight: 600; border: 1px solid transparent;
  background: var(--tint); color: light-dark(#0F6E78, #DDF0F1);
}
/* Nice-to-haves are outlined, and Unchecked Requests dashed gray; their labels say so too, so color is never needed. */
.chip.nice { background: transparent; border-color: var(--accent); color: var(--text); }
.chip.unchecked { background: transparent; border: 1px dashed var(--muted); color: var(--muted); font-weight: 500; }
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
/* A Match's tag is outlined in teal, a Similar Home's in gray, so each card says which it is. The text takes the host
   text colour, as on the For rent tag, since teal text on a dark surface is below 4.5:1 contrast. */
.tag.match { background: var(--surface); color: var(--text); font-weight: 500; }
/* Small and gray, so it reads as a note on the card rather than a second Status. */
.tag.similar { background: var(--surface); color: var(--muted); border-color: var(--muted); font-weight: 500; }
.body { padding: 10px 12px 12px; }
.body p { margin: 0; }
.price { font-size: 18px; font-weight: 700; }
.body .facts { margin-top: 2px; font-size: 13px; }
.body .address { margin-top: 2px; font-size: 13px; color: var(--muted); }
/* One Criterion per line, so a long list wraps inside the 220px card instead of running off it. */
.reasons { display: grid; gap: 2px; margin: 6px 0 0; padding: 0; list-style: none; font-size: 13px; line-height: 1.35; }
.reasons .missed, .reasons .unknown { color: var(--muted); }
`;
