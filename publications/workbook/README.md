# Greymatter Practical Workbook — README

Hands-on companion to the Greymatter Conductor Console: twelve modules that walk a solo operator or small team through every governance motion before running the console live. The workbook lives in `publications/workbook/Greymatter-Workbook.md`; the four fill-in templates live in `templates/`.

## Module order (work them in order — later modules depend on earlier artifacts)

Modules 1–3 are design work, mostly on paper with the console open for reference. Modules 4–11 are hands-on exercises against a running console. Module 12 is your first real operating week.

| Module | You produce | Time estimate |
|---|---|---|
| 1 — Define Your AI Company | Agent/domain/environment inventory in Settings | 45–60 min |
| 2 — Write Your Requirements | Requirements table mapped to console mechanisms | ~60 min |
| 3 — Design Your Architecture | Practice mapping + integration-point decisions | ~60 min |
| 4 — Govern Your Instructions | Three approved Sentences, revisions, audit trail | ~90 min |
| 5 — Create Your Gates | One Gate with evidence, a run, one override drill | 60–75 min |
| 6 — Design Your Queue | Ticket types, retries; dead letter + breaker + shutter drills | ~90 min |
| 7 — Govern Your Knowledge | Approved document, supported answer, canary refusal | ~75 min |
| 8 — Budget Human and AI Capacity | Budgets, ceilings, one deliberate 429 | ~45 min |
| 9 — Build Operational Continuity | Published runbook + one rehearsal (`lastRehearsedAt`) | ~60 min |
| 10 — Run the Evidence Loop | Verified chain + JSON and ZIP exports checked | ~45 min |
| 11 — Rehearse Your Handover | All 7 readiness criteria met; handover `completed` | ~60 min |
| 12 — Your First Operating Week | 5 daily sweeps + weekly loop + self-assessment | 15 min/day × 5 + ~90 min |

Total: roughly 11–12 hours of exercises, plus one calendar week for Module 12.

## Pairing with tutorials

Each hands-on module pairs with the tutorial in `publications/tutorial-series/` covering the same practice — read the tutorial first, then do the workbook module as the practical. Example: Module 5 (Create Your Gates) pairs with Tutorial 09 · Deterministic gates. When a tutorial and the workbook disagree, the workbook defers to the canon (`publications/SYSTEM-REFERENCE.md`) — as does everything else.

## Templates (`templates/`)

- `sentences-worksheet.md` — draft each Sentence (statement, scope, tools, expiry) before Module 4.
- `gate-checklist.md` — Gate definition and the evidence checklist to complete before a run (Module 5).
- `runbook-template.md` — runbook skeleton with `- [ ]` steps and a rollback section (Module 9).
- `incident-report.md` — mirrors the failure sections of `docs/operations-guide.md`; use it from Module 6 onward whenever a drill or real event goes wrong.

## Printing tip

The worksheets are plain Markdown tables with `______` blank cells. If you work on paper, print each module's worksheet pages double-sided and keep them in one ring binder, one tab per module; if you work digitally, copy the blank tables into your own notes file (or fill the matching `templates/` file) so every module leaves a dated artifact. Whatever you fill in becomes part of your evidence story — Module 10 exports it, Module 11 checks it, Module 12 keeps it alive.
