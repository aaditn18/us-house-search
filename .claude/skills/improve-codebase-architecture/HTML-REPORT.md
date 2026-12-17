# Architecture report format

The report is one self-contained HTML file in the OS temp directory, styled with Tailwind and drawn with Mermaid, both from CDNs.
Start every report from the skeleton in [scaffold.html](scaffold.html).

## Header

- Put the repo name, the date and a compact legend in the `<header>`: solid box for a module, dashed line for a seam, red arrow for leakage, dark box for a deep module.
- Go straight from the header into the candidates, with no introduction paragraph.

## Candidate card

Render each candidate as one `<article>` with these parts:

| Part | Content |
|---|---|
| Title | Names the deepening, such as "Collapse the listing intake pipeline" |
| Badges | `Strong` (emerald), `Worth exploring` (amber) or `Speculative` (slate), plus the dependency category |
| Files | A monospaced list in `font-mono text-sm` |
| Before / After | Two diagrams side by side: the centrepiece of the card |
| Problem | One sentence on what hurts |
| Solution | One sentence on what changes |
| Wins | Bullets of at most six words, in `codebase-design` terms |
| ADR callout | One line in an amber box, only when an ADR in `docs/adr/` conflicts |

- Redraw a diagram that needs a paragraph to be understood, instead of writing the paragraph.

## Diagram patterns

| Pattern | Fits when |
|---|---|
| Mermaid `flowchart` | Call flow and dependencies, with a `classDef` colouring leakage edges red |
| Mermaid sequence diagram | "Six round-trips before, one after" |
| Hand-built boxes and SVG arrows | The after view needs one thick deep module with faded internals |
| Cross-section bands (`h-12 border-l-4`) | Thin layers a call passes through, collapsing into one band |
| Mass diagram | Interface height against implementation height, before and after |
| Call-graph collapse | A tree of calls folding into one box |

- Vary the patterns across candidates, so the report does not look generic.

## Style

- Keep the look editorial: generous whitespace, optional `font-serif` headings, one accent colour plus red for leakage and amber for warnings.
- Keep each diagram about 320px tall, so before and after sit side by side without scrolling.
- Label modules inside diagrams with `text-xs uppercase tracking-wider`.
- *Never add scripts beyond the Tailwind CDN and the Mermaid import in `scaffold.html`.*

## Top recommendation

- End with one larger card naming the candidate to tackle first, one sentence on why, and an anchor link to its card.

## Tone

- Write in plain, concise English that uses the `codebase-design` terms: module, interface, implementation, depth, seam, adapter, leverage, locality.
- Write wins as gains in those terms, such as "locality: bugs concentrate in one module".
- *Never substitute component, service, API, boundary, layer or wrapper for the `codebase-design` terms.*
- *Never write vague wins such as "easier to maintain" or "cleaner code".*
