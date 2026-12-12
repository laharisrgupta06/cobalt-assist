# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary (now):** judges of the CODE RED '26 online round (Unisys track, PS02). They watch a screen recording of
  the workbench running on a laptop, on their own screens, often as compressed video. They are not COBOL experts and
  must follow what is on screen at a glance.
- **Secondary (the real product):** maintenance developers and new joiners on COBOL estates in banks, insurers, PSUs
  and government IT, plus QA teams who sign off regressions. They use it on a laptop or desktop during a change.

## Product Purpose

CobaltAssist is an evidence-backed change workbench for COBOL, organised as one pipeline:
explain → impact → change → validate → prove → approve. It helps a developer understand unfamiliar batch code,
see the blast radius of a change before touching it, and ship the change with proof (real compiler output plus a
field-level behaviour diff), not just confidence. Success for this surface: a viewer of the recording understands
that every claim on screen is backed by the code or a deterministic engine, and sees the tool catch a hazard a
human would miss (FORM16's hard-coded slab bound).

## Positioning

"LLM for language, deterministic engines for facts." The graph, impact analysis, compiler, test runner and diffs are
deterministic. AI output (explanations, intent, proposals) is always verified (citations, identifiers, anchors,
compile, characterization) before it is shown as trustworthy. Chat-over-code tools cannot truthfully claim this.

## Operating Context

- Single-page workbench in the browser, talking to a local Express server on 127.0.0.1; the server runs GnuCOBOL
  (`cobc`) and calls an OpenAI-compatible endpoint (Groq free tier) through a budget governor and a response cache.
- Demo repository: an illustrative Indian payroll batch (PAYROLL, TAXCALC, FORM16, PAYRPT; copybooks EMPREC,
  PAYREC, TAXSLAB; LINE SEQUENTIAL datasets). The demo scenario is a fictional "Budget 2027" tax slab change.
- The demo follows the five-minute script in `plan.md` §17.

## Capabilities and Constraints

- Gate 6 surface (this redesign): explorer, read-only Monaco editor with a column-aware COBOL highlighter, dependency
  map, streamed explanations with verified citation chips, deterministic impact with hazards and "why" paths, data
  dictionary with decoded constant tables, compiler and AI status.
- Gate 7 adds change request, intent card, diff, validation timeline, tests table, approval and reset; it reuses this
  surface's system.
- Never fabricate compiler output, test results, graph edges or AI responses; real `cobc` output is shown verbatim.
- Cached AI responses are always labelled as cached with model and timestamp.
- `reference.patch` is a test fixture and never appears in the UI as a proposal.
- The UI never sees API keys and only talks to `/api`.
- Terms shown verbatim from the analyser: hazard codes (e.g. `HARDCODED_TABLE_BOUND`, `TRUNCATION_RISK`) and edge
  kinds (`INCLUDES`, `CALLS`, `READS_FILE`, `WRITES_FILE`, `DATAFLOW`).

## Brand Commitments

- Name: **CobaltAssist**. Team DoomBots. Tagline in plan.md: "Understand the past. Engineer the future."
- Anti-reference (confirmed): it must not look like a generic AI SaaS dashboard.

## Evidence on Hand

- Real index counts, hazards, impact paths and decoded tables come from the analyser over `demo-repo/`.
- No testimonials, customers, benchmarks or production deployments exist; none may be shown.

## Product Principles

1. Evidence before confidence: every claim on screen shows where it came from (analyser fact vs verified model text).
2. Deterministic facts are never dressed up as AI, and AI text is never shown as fact until verified.
3. The blast radius is visible before any change.
4. Nothing is applied without developer approval.

## Accessibility & Inclusion

WCAG 2.2 AA. Desktop and laptop, pointer and keyboard first. Text must stay legible in a compressed screen recording.
