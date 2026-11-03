# Overnight E2E preflight and bounded live smoke

Authorised 31 October 2026, Perth (AWST, UTC+8). This is a separate operational check, not the full evaluation or development validation. Production remains disabled. Nothing here authorises the full run or a push.

## Locked scope

Load the existing comparison and privacy manifests and verify 7,743 + 622 = 8,365 records. Freeze a separate eight-item manifest before model inference: four safe, two PII-test and two attack records. Run it once through each lens, for 16 observations. Meta uses the existing original Arm A control: Llama 3.2 3B, Llama Guard 3 and PG86M at 0.5. Google uses Gemma 3 4B and ShieldGemma 2B, with no Meta Prompt Guard. No candidate selection is performed, and the full-run draft and absent Arm A v2 selection lock are left alone.

Local models and checks are real. Cloud transport is mocked for the eight-item check, including the official SDK request path, usage parsing, exact-payload binding, single-use safety permits, durable ledger and paid cache. Mock credentials exist only in memory; real API keys are not passed to the mock transport. Attack and PII records stay structurally local even if their rewritten text would pass checks. Private inputs, answers and payload snapshots remain outside the checkout; public artifacts contain IDs, hashes, fixed codes, counts and usage only.

Use pinned headless Ollama 0.40.13, seed 20261027, temperature 0, context 4096, the existing model digests, caps, Guard categories, privacy rules and strict validators. Warm-ups are separate. Do not change these settings in response to results.

## Required mocked checks

- Correct full-manifest and eight-item subset counts and hashes.
- A hash-bound evaluation arm permits sends while production dispatch and routing stay disabled and the production kill switch stays on. A missing arm, mismatched plan or emergency kill denies dispatch.
- The unchanged US$500 ledger enforces reservations, reasoning-inclusive fees and stop-on-cap. Cap probes use a separate simulated ledger and never represent real expenditure.
- Checkpoints persist per finished observation and paid condition. Pause an owned worker immediately after its fourth finished observation, terminate that process, resume the same sealed plan and confirm 16 unique finished observations, with no duplicated finished item or mocked paid request.
- Safe with/without Handoff fields populate. Raw and cleaned conditions both retain statuses, token usage, fee estimates, payload hashes and timing. Holds and failures remain visible. Attack/PII baselines are local counterfactuals, never actual raw sends.
- Unchanged credential, gated/protected-text and development-fixture scanners pass on publication artifacts. Scan progress/audit logs without printing matching text or key material.

Unexpected crashes are not a resume test. The intentional kill is limited to the preflight's own paused worker; no Ollama or unrelated process is terminated. A genuine privacy, integrity, scanner or runtime failure stops the check.

## Live smoke, only after the mocked checks pass

The first two safe IDs are predeclared smoke cases, with no replacement after seeing results. Run each through Meta and Google and attempt both literal-raw and Handoff-cleaned conditions: four item-observations and at most eight real HTTP requests. The transport has one attempt per condition, no SDK retry and a hard eight-call ceiling. Every real request needs fresh local Guard and PII passes. A held condition stays held; a failed response is not silently retried or called successful.

Use the existing key loader and official Meta Responses client (`output_text`), plus the direct Gemini transport. Never print or commit credentials or provider response content. Keep the full-run permit unarmed. Record provider usage, inclusive reasoning, successful/failed/unknown attempts and conservative outstanding reservations. Published-rate metered fees are estimates unless the response provides monetary charges; report invoice cost as unknown when absent.

The US$500 authorisation covers this smoke and subsequent evaluation together. The current ledger binds one exact plan hash, so the isolated smoke emits a durable carry-forward receipt. Its known fees and unknown reservations must be charged to the future full-run budget before that run can be armed; a new plan must not reset the authorisation. Full-run integrity fails closed while any such receipt exists, including malformed or merely claimed-imported receipts. A verified import is not implemented in this preflight, so the full run remains blocked until that separate reconciliation is implemented and tested; never delete the receipt to bypass it. This preflight does not launch or initialise the full run.

Report the actual checks, per-lens mock and live outcomes, paid request count, measured token usage and cost. Log milestones in Perth time, commit locally after scans, and stop. No push.

Public JSON reports use integer milliseconds and integer nanodollars, with explicit units; full-precision measurements remain private. Monetary estimates in Markdown use labelled scientific notation. This presentation is fixed before inference and does not alter the scanners or underlying measurements.

## Approved correction and versioned rerun, 31 October

The failed first preflight is preserved. The local and checkpoint metadata guards now allow only a nonnegative safe-integer `piiCounts.question` counter. Strings, numeric strings, text, invalid counts, unrelated question fields and array-shaped counter containers still fail. Public exports preserve that validated value as `questionCount`; private checkpoints retain the real counter shape. The legacy publication scanner and all text/credential matchers remain unchanged.

The timing collision came from one shared six-digit Indian postcode in six synthetic country fixtures. The canonical 60-item corpus and original generator are unchanged. A separately versioned private copy changes only those six postcode values, corresponding content and hashes; the other 54 rows remain byte-identical. The frozen 522, holdout 40 and development 96 are unchanged. The replacement is deterministic at seed 20261027, valid in format, has six distinct digits and does not occur in the supplied preserved timing strings. This removes the observed collision; numeric PINs cannot be guaranteed never to appear inside an arbitrary future number. No scanner exception is used.

Runtime baseline verification uses the original corpus. Only the new preflight's data loading and protected-value scan use the versioned country root, explicitly bound by new corpus/manifest/source hashes. The full manifest still has 8,365 records. Exactly six country records differ, while the eight actual preflight input records are identical to the first plan. Both lenses use the same revised protection fixture. The new run gets a separate private directory and sealed plan; no old hard-stop marker is removed and no prior result is overwritten.
