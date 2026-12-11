# demo-repo — illustrative Indian payroll batch (COBOL)

The legacy system that CobaltAssist analyses in the demo. Fixed-format COBOL, GnuCOBOL 3.2,
LINE SEQUENTIAL files, DISPLAY numerics. **Tax rules are simplified and illustrative** (new-regime slabs,
₹75,000 standard deduction, full 87A rebate up to ₹12,00,000 taxable without marginal relief, 4% cess,
no HRA exemption, no surcharge). The "Budget 2027" scenario is **hypothetical**. Names and PANs are fictional.

## Contents
| File | Role |
|---|---|
| `copybooks/EMPREC.cpy` | Employee master record (monthly basic, HRA, special allowance) |
| `copybooks/PAYREC.cpy` | Monthly payslip record (PAYROLL → PAYRPT) |
| `copybooks/TAXSLAB.cpy` | Slab table: VALUE FILLERs **REDEFINED** as `TAX-SLAB OCCURS 7`, plus `TAX-SLAB-COUNT`, deduction, rebate, cess |
| `src/PAYROLL.cbl` | Monthly batch: gross pay → `CALL "TAXCALC"` → payslip |
| `src/TAXCALC.cbl` | Tax subprogram; slab loop bounded by `TAX-SLAB-COUNT` |
| `src/FORM16.cbl` | Year-end statement; **recomputes tax with a hard-coded `7`** (two places): the trap |
| `src/PAYRPT.cbl` | Department summary report (edited PICs `Z,ZZZ,ZZ9.99` hold 7 integer digits, from 9-digit totals: a latent truncation risk) |
| `data/EMPLOYEES.dat` | 20 employees across every slab, incl. ₹12L rebate edge (E10005), ₹30L edge (E10015), three earners above ₹30L (E10016–18) |
| `cobalt.json` | Manifest: copybook dirs, executables, datasets and layouts, job chain (PAYROLL → PAYRPT, FORM16) |
| `expected/` | Golden outputs from a **real** GnuCOBOL run (`pnpm demo:golden`) |
| `scenarios/budget-2027/` | Change request, the developer's draft (`naive.patch`), and the correct change (`reference.patch`, **test fixture only**) |

## Regenerate golden outputs
```bash
pnpm demo:golden          # compiles with cobc, runs the job chain, writes demo-repo/expected/
pnpm test                 # checks every output field against an independent TypeScript tax implementation
```

## Worked examples (verify by hand)
Slabs (annual taxable): 0–4L 0% · 4–8L 5% · 8–12L 10% · 12–16L 15% · 16–20L 20% · 20–24L 25% · above 24L 30%.

| Employee | Monthly gross | Annual gross | Taxable (− ₹75,000) | Tax on income | 87A rebate | Cess 4% | Monthly TDS | Net monthly |
|---|---|---|---|---|---|---|---|---|
| E10005 | 1,06,250.00 | 12,75,000.00 | 12,00,000.00 | 60,000.00 (20,000 + 40,000) | 60,000.00 | 0.00 | 0.00 | 1,06,250.00 |
| E10006 | 1,10,000.00 | 13,20,000.00 | 12,45,000.00 | 66,750.00 (20,000 + 40,000 + 15% × 45,000) | 0.00 | 2,670.00 | 5,785.00 | 1,04,215.00 |
| E10015 | 2,56,250.00 | 30,75,000.00 | 30,00,000.00 | 4,80,000.00 (3,00,000 up to 24L + 30% × 6L) | 0.00 | 19,200.00 | 41,600.00 | 2,14,650.00 |
| E10018 | 6,50,000.00 | 78,00,000.00 | 77,25,000.00 | 18,97,500.00 (3,00,000 + 30% × 53,25,000) | 0.00 | 75,900.00 | 1,64,450.00 | 4,85,550.00 |

Monthly TDS = (tax after rebate + cess) / 12, rounded half-up to paise.

## Scenario: Budget 2027 (hypothetical)
*"Introduce a new 35% slab for taxable income above ₹30,00,000. Slabs below are unchanged."*

| Patch | Files | PAYSLIPS | FORM16OUT | DEPTRPT |
|---|---|---|---|---|
| `naive.patch` (developer's draft) | `TAXSLAB.cpy` only | E10016–18 change ✔ | **unchanged ✘** (hard-coded 7 ignores slab 8) | FIN, ENG, ALL change |
| `reference.patch` (correct) | `TAXSLAB.cpy` + `FORM16.cbl` | E10016–18 change ✔ | E10016–18 change ✔ | FIN, ENG, ALL change |

Both patches compile cleanly. Only characterization testing reveals that the naive draft leaves Form 16 wrong.
For example, E10016's annual tax under the new rule should be ₹6,90,300, but the naive FORM16 still reports ₹6,63,000.
