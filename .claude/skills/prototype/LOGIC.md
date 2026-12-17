# Logic prototype

A logic prototype is one self-contained HTML file that lets anyone drive a state model by clicking buttons.
Use it when the question is about business logic, state transitions or data shape.
Write every label in `GLOSSARY.md` terms, because the file goes to non-developers such as a designer or a PM.

## Page structure

| Order | Section | Content |
|---|---|---|
| 1 | Title | The question being prototyped, as one visible paragraph |
| 2 | Current state | Labelled fields, re-rendered after every click, never raw JSON |
| 3 | Free play | One button per action, usable in any order |
| 4 | Walkthroughs | One tab per scenario: a reset to a known state, a description, and the buttons to press in order |

- Choose walkthroughs that cover the happy path, a tricky edge case, and an attempt at something illegal.
- Style the page with clean typography, generous spacing and one accent colour.

## The logic module

- Keep the logic in one pure module section at the bottom of the file, ready to move into `src/` unchanged.
- Shape it as a reducer `(state, action) => state`, an explicit state machine, or pure functions over a plain type.
- *Never let the logic module touch `document` or the button handlers: the page calls the module, never the reverse.*
- *Never use a framework, bundler or server: the file must open with a double-click.*

## Handover

- Open the file for the user with `open <file>.html`.
- Treat a reply like "wait, that should not be possible" as the finding the prototype exists to produce.
- Add the new actions or walkthrough tabs the user asks for to the same `.html` file.
- Move the validated module into `src/` and the HTML shell onto the throwaway branch, as `SKILL.md` describes.
