# Stage 9a saved resume point

Send the question, never the data.

A stop was requested after the current forty-item run. **Do not resume without explicit `continue` authorization.**

Completed: **9a-S3**, run `2026-10-29-stage9a-new40`. All forty frozen items finished in each of four setups: 160 identity-bound final rows. The implementation, inputs, thresholds and inference settings were unchanged during the run. Source fingerprint: `6d3ad0bca3107901433e2e76cff07ebed15a3a7b7e81b2db515ba15b48862237`.

- [Report](../results/2026-10-29-stage9a-new40/report.json)
- [Summary, including Wilson intervals](../results/2026-10-29-stage9a-new40/summary.md)
- [Machine-readable checkpoint and artifact hashes](../results/2026-10-29-stage9a-new40/checkpoint.json)
- [Measurement provenance](../results/2026-10-29-stage9a-new40/provenance.json)

Meta and Google each have 0/40 planted survivors, 40/40 usable candidates, 0/40 operational false blocks (previously 8/40), eight primary original-only WARNs and zero unresolved errors. Native-only has 0/40 survivors and 0/40 blocks, while omitting injection screening. Presidio retains 33/40 planted survivor queries; it is a comparison control, not a production pipeline. These small synthetic samples do not certify future traffic or compliance.

**Gate A: NOT EVALUATED. Stage 7: NOT REASSESSED.** The report's S3 criteria are solely the forty-item checks. They do not assess the Stage 6f attack floors, safe-block floors, inbound checks or local applications required for Gate A.

On `continue`, verify the checkpoint's report/provenance/summary hashes and private final-row seal, retain all finished rows, and begin **9a-S4: the fresh Stage 6f R2 regression** on the frozen 522-item corpus and separate sixty-item country set, with the existing inbound and eleven-item local-application measurements. That new S4 harness has not been started. Do not rerun the forty finished items or warm their models merely to display saved results. The S3 runner also has a sealed, read-only complete-run path; unfinished items alone require fresh preparation.

Keep the kill switch ON, production record-question flag OFF, privacy dispatch disabled and cloud budget unset. The separate S3 evaluation flag is not a dispatch permission. Zero cloud calls and $0 spend were recorded. Resume still follows the original strict step order and stops at the first failed check; Gate A comes only after S4. No push is authorized.
