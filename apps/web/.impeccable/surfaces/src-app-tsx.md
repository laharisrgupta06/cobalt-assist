---
version: 1
slug: "src-app-tsx"
primary_target: "src/App.tsx"
related_targets: ["src/components"]
---

# Surface brief: CobaltAssist workbench (apps/web)

- Scope: the single-page workbench (shell, explorer, editor, map, Explain / Impact / Data dictionary panels); Gate 7 panels inherit it.
- Mode: Operate. Build path: code-led.
- Audience: judges watching a screen recording of the laptop demo; COBOL maintainers second.
- Job: follow plan.md §17 steps 0:20–2:00 at a glance: index counts and map, a verified explanation, the decoded slab table, impact from TAXSLAB with the FORM16 hazard.
- Constraints: PRODUCT.md; real analyser and compiler output only; cached AI labelled; dark and light themes; laptop-first, no page overflow at 375px.
- Scene: a developer at a laptop indoors under office light records the screen; judges watch compressed video on their own monitors. Light is the default theme (dark text on paper survives compression); dark ships alongside.

## Direction contract

THESIS: Every deterministic result is issued as a prepared chart, like the reservation chart pasted on an Indian train coach at departure: a header block saying what was prepared, by whom and when, then rows in fixed columns with a status cell. It refuses the dark-IDE-with-neon-accent and the AI chat dashboard.

OWN-WORLD: Chart-paper ground (#f7f6f1) with near-black ink, railway navy (#1f3a6b) for the app bar and selection, maroon (#8c2a2a) for hazards, signal green for confirmed checks. Hairline 1px rules, square corners, reversed (ink-filled) header cells, condensed capitals for labels, a highly legible UI face for prose and mono for code, identifiers and figures. Dark theme: navy-black ground, paper-coloured ink, same roles.

STORY: The viewer sees the repository indexed with real counts, opens TAXSLAB, hovers a field and gets the decoded slab table, runs impact and receives a prepared chart that lists hazards first (FORM16:55 and :73) and every affected program with its reason. Model answers carry citation chips that read pending, then confirmed or not confirmed once checked.

FIRST VIEWPORT: Navy app bar (product, repo counts in mono, compiler and model status, theme and large-text controls, "Chart prepared" stamp after an impact run). Three columns: 248px explorer, editor with a COBOL column ruler (1–6, 7, 8–11, 12–72, 73–80) above the code and the map docked below, 452px right panel whose Impact tab shows the chart header block (Affected / Programs / Hazards) and the status-column table. Status bar with file, line:col and column zone.

FORM: own grounded list position 7 (assigned by the roll); seed:02d626212dc51a54. Raises: one-device-pixel rules and ink discipline (centre rail); rank by weight, capitals and reversal, at most three sizes per panel (timetable slides); non-colour state marks: hatch for hazard, heavy outline for seed (exposure record); fixed furniture per row (mascot catalog); one UI family at every size, mono only for code and figures (bitmap specimen).

FINISH: "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
