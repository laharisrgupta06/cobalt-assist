# CobaltAssist in 35 minutes

Spend five minutes learning the pitch, ten tracing a request, ten running the numerical proof and ten answering these questions aloud. Open [Demo scenarios](DEMO_SCENARIOS.md) and [AI handover](AI_HANDOVER.md).

**Pitch.** The model proposes what to change. The parser locates it, the compiler builds it and the job runner measures what changed. A human-approved formula checks whether the amount is right. The developer reviews the evidence before accepting a working copy.

**Trace.** Follow routes/intelligence.ts → ai/sessions.ts → ai/grounding.ts → ai/assistant.ts → ai/drafts.ts → characterize/harness.ts → ai/criteria.ts → core/testing/assertions.ts. Look for the separate nested harness verdict and combined outer verdict.

**Numbers.** A marginal rate applies only to the excess. At 3,100,000, the extra 100,000 multiplied by five percentage points adds 5,000 before cess. Six points adds 6,000. A classifier that checks only which fields changed misses this 1,000 error.

## Twenty judging questions

1. **Why a custom parser?** We need physical origins and useful relationships for a specific COBOL subset. It can expose incomplete constructs. GnuCOBOL remains the syntax and compilation authority.
2. **Why graph retrieval?** A paragraph can read a field defined in an included copybook without sharing words with the question. Graph edges recover that relationship. MiniSearch handles wording and workspace aliases.
3. **What separates this from chat?** A response can point to a checked source range, become an anchored proposal and be tested against independent rules and measured outputs.
4. **How do copybooks work?** COPY expands shared declarations. The preprocessor retains where they came from. REPLACING support is limited to the implemented patterns.
5. **How is a PIC used?** A picture describes a field's shape, including implied decimal places. Layout information decodes supported DISPLAY records so comparison can identify individual fields.
6. **How are hallucinations detected?** Check cited lines against the supplied excerpts and source, flag unknown hyphenated identifiers and check adjacent backticked names. A valid range cannot prove an interpretation.
7. **How do follow-ups work?** Recent turns, prior graph IDs and a short summary feed the next retrieval and prompt. Memory has a workspace and revision boundary.
8. **What keeps a proposal current?** The server compares the baseline digest, checks the working copy, and verifies exact original lines. After a restart acceptance needs a fresh validation.
9. **What protects the original?** Edits first exist as data. Validation runs on copies. Confirming a passing run writes only to the workspace working copy.
10. **How are multiple files changed?** A reviewed scope lists allowed paths. All edits share a baseline. Invalid or overlapping anchors reject the proposal before execution.
11. **How does a refactor differ from a business change?** A refactor allows no observed output differences. A business change specifies baseline predicates, allowed fields and approved numerical checks.
12. **What if it fails to compile?** Diagnostics remain available. Request a minimal correction with /fix and validate the new draft. Never claim success from generated code alone.
13. **What if it compiles but changes unrelated records?** Classification flags unexpected changes, including added or removed records. Missing expected changes also matter.
14. **What if the wrong amount affects the right people?** The 36 percent mutation passes field classification and fails the independently computed annual tax delta.
15. **How is decimal accuracy handled?** Decimal strings become exact integer ratios. Round the final expectation at the reviewed scale, half away from zero. A tolerance creates an equality band.
16. **Where do tests come from?** The manifest supplies sample data and configured boundary generation. Both versions receive the same inputs. /test suggests additional cases. It does not install fixtures.
17. **Can repair weaken the test?** The repair output schema contains edits. Approved rules are held separately and copied into each revision. Duplicate proposals are rejected and the default repair limit is two.
18. **Can it work offline?** Search, graph analysis, impact and local compilation work independently of inference. Existing evidence can be reviewed. New model responses require a configured provider.
19. **Can we add FORTRAN?** Implement the parser and formatter adapter, source retrieval and execution support. The shipped end-to-end language is fixed-format COBOL.
20. **What is left to prove?** Live editing quality, multiple imported projects, secure isolation and UI integration. A passing run covers only the observed cases. Paragraph coverage does not prove all branches.

When asked what was real, distinguish the live explanation and one pending Groq refactor from scripted model responses in tests. The compiled tests actually ran COBOL and checked its outputs. Never describe the reference patch as model output.


## Phase 2 numbers to remember

- Offline passed 43/43 tasks. Twelve used scripted responses and 31 were deterministic.
- Fresh Groq passed 1/6 workflows immediately and 3/6 eventually across 12 requests. Only the accepted arithmetic edit reached the compiler. It passed the behaviour check.
- Eight of eight parsed citations were valid, but only two of four text attempts supplied verified citations.
- Both live repair attempts failed. No live assertion passed schema and field checks. Explain these failures honestly. The real compiler and approved offline oracle still caught the 36 percent mutation.
- Run `pnpm demo:ai` for a repeatable, labelled rehearsal. Do not claim these measurements prove broad model reliability.

## Phase 4 judge explanation

Field lineage follows where a value comes from and where it goes. In our payroll example a new tax band changes annual tax. A called program converts this to monthly withholding. Its caller uses that value twice, once for the payslip and once to subtract it from net pay. The model understood the percentage but missed those two effects. We trace the assignments and call arguments, show the source evidence, and ask a developer which changes are legitimate. A conditional rebate can be reachable without applying to these employees. The independent numerical check still rejects 36% when 35% was approved. The same traversal works on unfamiliar field names because it uses parsed statements, byte layouts and declared job bindings. Unsupported paths remain visible for review.

Demo commands and observed results are in [Phase 4](AI_PHASE4_REPORT.md).
