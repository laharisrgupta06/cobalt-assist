# CobaltAssist design system ("Coach chart")

Recorded from the shipped Gate 6 build. Gate 7 panels (change request, intent card, diff, validation timeline,
tests table, approval) follow this file. Sources of truth in code: `src/theme/palette.ts` (colours),
`src/index.css` (fonts, label style, hatch, Monaco and React Flow overrides), `src/ui/` (primitives).

## Idea

Every deterministic result is issued as a prepared chart, like the reservation chart pasted on an Indian train
coach: a header block saying what was prepared, from what, by whom and when, then rows in fixed columns with a
status cell. Analyser facts and model text are always told apart.

## Colour

Colours exist only as palette tokens, written to CSS variables (`--c-*`) and mapped to Tailwind colours. No raw
hex in components. Contrast is unit-tested (`test/theme.test.ts`): text pairs ≥ 4.5:1, boundaries ≥ 3:1.

| Role                                    | Light                             | Dark                              |
| --------------------------------------- | --------------------------------- | --------------------------------- |
| paper (ground)                          | `#f7f6f1`                         | `#0e1524`                         |
| surface (lists, editor)                 | `#ffffff`                         | `#141d30`                         |
| sunken (tab strip, bars)                | `#efede5`                         | `#0a101c`                         |
| ink / ink-2 / ink-3                     | `#1b1d22` / `#41444c` / `#5c5e66` | `#ece9df` / `#c9c6bc` / `#a3a198` |
| rule / rule-strong                      | `#c9c6bb` / `#6e7684`             | `#26314a` / `#64708c`             |
| accent (railway navy)                   | `#1f3a6b`                         | `#9db9ee` (fill `#2c4f8f`)        |
| app bar                                 | `#1f3a6b`                         | `#16274a`                         |
| hazard (maroon)                         | `#8c2a2a`                         | `#f19489`                         |
| warn                                    | `#7a5000`                         | `#e9bd66`                         |
| ok (signal green)                       | `#2b6a3c`                         | `#86d39f`                         |
| map kinds: program / copybook / dataset | `#1f3a6b` / `#7a5418` / `#1f5f5b` | `#9db9ee` / `#ddb06a` / `#79c9bf` |

Light is the default (records better in compressed video). Distribution is roughly 60 paper and surface, 30 ink
and rules, 10 navy and status colour.

Exception: `impeccable detect` warns about a cream palette. The paper `#f7f6f1` is the direction contract's own
chart paper, so the warning is accepted.

## Type

- **Labels:** Barlow Semi Condensed, 600, capitals, 0.06em tracking (`.label-caps`). Source strings stay sentence
  case; CSS renders the capitals.
- **Prose and UI:** Atkinson Hyperlegible Next (variable). Body 16px, secondary 14px, meta 12px; nothing below 12px.
- **Code, identifiers, figures:** JetBrains Mono, tabular numerals.
- Weights 400 / 600 only. "Large text" mode sets the root to 112.5% and Monaco to 16px.
- All fonts self-hosted through `@fontsource`; no CDN.

## Material

- Square corners everywhere (`--radius-sm: 0`). 1px hairline rules; borders before shadows; no shadows on
  content.
- Reversed ink cells for chart headers and table header rows.
- Hazards are hatched (`.hatch-hazard`, 135° stripes of hazard-hatch and hazard-tint), never colour alone.
- Seeds are reversed (navy fill). Affected map nodes get a 2px ink border; unaffected ones are dimmed.
- Icons: Lucide, stroke 1.75, 16px in UI, 18px in empty states.

## Signature components (`src/ui/Chart.tsx`)

- **ChartHeader:** reversed title row (title, subject in mono, provenance mark, 24-hour time) and a fields grid
  (label above value, mono figures; hazard values in hazard colour).
- **StatusCell:** 24px tall, condensed capitals, kinds `hazard` (hatch), `warn`, `seed` (reversed), `edge`
  (outline), `ok`, `miss`, `pending`.
- **Provenance:** filled square = analyser fact, outlined square = model text checked against the code. The
  status bar carries the legend.
- **Chart rows:** one grid for every chart table, `6.5rem | minmax(0,1fr) | auto` = status · item · location
  (mono `file:line`, right-aligned). Long messages clamp to one line and expand on click.

## Layout

- Page pattern: split pane. App bar 48px; explorer 248px (200–420); editor with the COBOL column ruler
  (`1–6 / 7 / 8–11 / 12–72 · AREA B / 73–80`) and the dependency map docked below (300px, 200–600); side panel
  452px (360–760); status bar 32px. Splitters work by pointer and arrow keys; sizes persist in localStorage.
- Below 1280px the explorer and side panel become overlays that trap focus, close on Escape and return focus.
- No page overflow at 375, 1280 or 1440px.
- Spacing: 8pt grid for layout, 4pt for micro spacing. Prose max 68ch.

## Behaviour

- Motion: none, apart from 150ms chevron rotation. No animated map edges. Reduced motion is honoured.
- Loaders by wait time: nothing under 100ms, inline spinner to 1s, skeleton lines after 1s (`Pending`).
- Empty states: label-caps heading, one value sentence, a primary action.
- Errors (`ErrorNote`): what happened, a recovery step, an action, and "Copy error details". No raw errors in the
  primary UI.
- Buttons stay clickable; a missing input gets an inline note and focus instead of a disabled button.
- Icon buttons are square, ≥ 24px, with a real tooltip on hover and focus and an `aria-label`.
- Focus ring: 2px solid accent, 2px offset.
