# Web redesign: remaining work

Status of the Gate 6 frontend redesign ("Coach chart" direction) on `feat/g6-web`, written when work paused
on 2026-12-12. Delete this file once everything below is done.

## Where it stands

- The redesign itself is built: tokens and dual theme (`src/theme/`), primitives (`src/ui/`), every surface
  rebuilt (explorer, editor with column ruler, map, Explain, Impact, Data dictionary, status bar).
- VectorLab audit fixes are in: Ask and Explain selection are always clickable with an inline note; the
  question draft persists (`cobalt.explainDraft`); duration-based loaders (`Pending`, `useDelayed`);
  empty-state CTAs; file-open errors use `ErrorNote`; narrow overlays (below 1280px) trap and restore focus
  (`useOverlayFocus`); 24px link targets; 4/8 spacing grid.
- Checks at the time of writing: `pnpm typecheck` clean, `pnpm test` 254 passed / 12 skipped (cobc and live
  AI suites), `pnpm build:web` OK, Prettier clean.

## Finish review: fixes already applied (not yet re-captured or re-reviewed)

The `impeccable-finish-reviewer` returned "fix" with eight items. Applied so far:

- **3. Ground:** light palette back to the contract's paper: paper `#f7f6f1`, sunken `#efede5`, rule
  `#c9c6bb`, pending tint `#ecebe4` (`src/theme/palette.ts`). Contrast tests still pass. impeccable `detect`
  will warn about a cream palette again; record that as a contract-sanctioned exception in DESIGN.md.
- **5. Hover card:** decoded table moved above "Defined at" with an analyser provenance line
  (`src/symbols.ts`); Monaco hover height cap removed and table header styled as reversed ink cells
  (`src/index.css`). **Not checked in the browser yet**: confirm all 7 TAX-SLAB rows show.
- **6. Ruler:** zones now read `1–6 / 7 / 8–11 / 12–72 · AREA B / 73–80`, column 7 always labelled, zone
  names in `title` (`src/components/ColumnRuler.tsx`).
- **7. Square corners:** every `rounded-sm` removed and `--radius-sm: 0`.

## Finish review: fixes still to do

1. **Fixed columns on the impact chart.** Hazard rows (`src/components/impact/HazardRow.tsx`) and affected
   rows (`Group` in `src/components/ImpactPanel.tsx`) should share one grid,
   `grid-cols-[6.5rem_minmax(0,1fr)_auto]`: status · item (title + code) · location (mono, right-aligned,
   never wrapping under the title). Add a reversed ink header row "Status / Item / Location" (`label-caps`)
   at the top of each table. A small `impact/ChartTable.tsx` holding the frame, header row and shared grid
   class would serve both. Moving `Group` to `impact/AffectedGroup.tsx` keeps ImpactPanel under 300 lines.
2. **Affected programs in the first view.** Clamp each hazard message to one line (`line-clamp-1`); the item
   cell is a button with `aria-expanded` that expands it. Show high hazards as "High (2)" and fold the rest
   into a closed `<details>` "Risks (9)". At 1440×900 the panel should show both FORM16 hazards and the start
   of the Programs group.
3. **Consistent hazard count.** Chart header field should read `11 · 2 high` (not `2 high`) so it agrees
   with the list below it.
4. **Affected list agrees with the map.** When an affected program row's program has a hazard
   (`result.hazards[].program`), its status cell uses the hatched `hazard` kind. Otherwise use `edge` with
   the first non-SEED hop's kind (not the last hop, which reads as "TAXSLAB contains PAYRPT").

Optional (reviewer, non-blocking): the contract says "heavy outline for seed" while the build fills seeds
in navy. Either amend the contract text or switch to a 2px outline.

## Verification still to do

1. Re-run `pnpm typecheck`, `pnpm test`, `pnpm build:web`, Prettier.
2. Re-capture full-size PNGs into `apps/web/.impeccable/review/` (git-ignored): desktop 1440×900,
   1280×800, 375×812, impact light, impact light scrolled to affected, impact dark, dictionary (SLAB-RATE),
   hover (TAX-SLAB). The previous run drove headless Chrome over the DevTools protocol
   (`--remote-debugging-port`) with a throwaway profile; any equivalent works.
3. Send the captures to the finish reviewer for its final verdict.
4. Run the `impeccable-documenter` subagent to write `apps/web/DESIGN.md` and
   `apps/web/.impeccable/design.json` from the shipped build.
5. VectorLab ux-audit report (10-point hard gate, domain-skill table, 375 and 1280 screenshots, 60-30-10
   estimate). Already verified live: no page overflow at 375/1024/1280/1440, overlay focus trap and restore,
   Ask/Explain notes, draft persistence, tabs keyboard, focus ring, tooltips on focus.
6. Gate 6 report, then wait for approval before merging to `main` or starting Gate 7.

## Before recording the demo

The server that was running during this work had no `cobc` on its PATH and no Groq key in `.env`, so the
header showed "cobc not found" and "AI not configured". The recorded demo needs both.
