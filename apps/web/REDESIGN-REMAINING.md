# Gate 6: remaining work

Everything else from the redesign and the finish review is done and recorded in `DESIGN.md`. Delete this file
once the items below are closed.

1. **Live Explain check (Gate 6 acceptance, demo step 0:45).** The Groq key is now in `.env`. Restart the API
   server so it reads it, then ask "How is monthly TDS computed?" in the Explain panel and confirm a streamed
   answer whose citation chips turn to confirmed.
2. **Approval.** Gate 6 is merged to `main` only after the team approves the Gate 6 report; Gate 7 starts after
   that.

Optional, non-blocking: a reversed "Status / Item / Location" header row above each impact table; amend the
direction contract's "heavy outline for seed" (the build fills seeds in navy).

Before recording the demo: the server needs `cobc` on its PATH (Gate 7's validation uses it).
