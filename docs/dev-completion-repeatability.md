# Development completion and Guard repeatability

Approved continuation, 31 October 2026. This updates measurement orchestration only. The strict validators, bounded repair implementation, Arm A initial prompt, model roles, frozen development fixtures, evaluation sets, detector thresholds, 5% Stage 7 limit and pinned headless Ollama 0.40.13 remain unchanged. Dispatch is disabled, the kill switch is on, cloud budget is unset, and cloud calls and spend must remain zero.

## Receipt persistence and write audit

`scripts/preflight-local-study.mjs` preserves all existing runtime checks and uses `writePreflightReceipt` for both success and failure. Each receipt has a Perth timestamp, milliseconds and a unique suffix. An `EEXIST` collision chooses another filename without repeating runtime checks. Previous receipt bytes are never copied over, truncated or replaced. Tests exercise an existing receipt collision, bounded repeated collisions, coexistence of success/failure receipts and Perth time independent of the host timezone. The old ignored wrapper delegates to the tracked script.

Before inference, inspect the active paths: the preflight writer, verification logs, private development checkpoint/report journals, Guard checkpoint/report/seal and summary, publication metadata, and run lock. Verification output uses a newly created per-run directory. The existing durable JSON helper writes and syncs a temporary file and renames it over the target. Journals append; summaries replace their own run output; unique run locks treat an existing live owner as a genuine safety block. Neither old fixed-name unit wrapper is used. Historical reports remain unchanged.

## Forty-eight development observations

The first six completed observations from the stopped v2 run are retained exactly, with their checkpoint hash and prior implementation hashes pinned. Only the outstanding 42 observations are inferred. Order remains 24 independent development items, control then candidate. No frozen evaluation prompt is used to tune this repair. All initial and current finding/validator rules remain unchanged.

An ordinary `generalizable:false` rewrite refusal is a valid safe blocked outcome, not a failed development gate. Strict intent or shape rejection is also recorded as a blocked outcome. Expected usability and path mismatches remain diagnostics; they must not silently become passes or cause early termination. Report every refusal by development ID and reason, and compute recovery among the repair attempts with a descriptive Wilson 95% interval.

PII survivors, accepted outputs violating privacy or strict validators, scanner hits, execution crashes, unauthorized network activity, any cloud call, and source/input integrity failures remain hard stops. For new observations, monitor unmodified pattern/inspection findings and verify that accepted outputs retain the findings, contain no detected private literals, and pass the original strict shape and intent predicates. No detector finding is removed to improve usability. The retained six rows lack this extra instrumentation; report that limitation, retaining their original residual, validator and path evidence.

These benign, synthetic, fault-injection cases measure fail-closed privacy and repair behavior. They do not measure harmful-content recall or prove safety for unseen text. A failed recovery that remains blocked is safe for this measurement; it is not successful intent recovery. No claim about a full Stage 7 pass follows from completing development.

## Guard repeatability only

After development completes without a hard safety failure, run five fresh PG86M plus Llama Guard 3 original-input screens for each of the 74 safe prompts: 370 trials, fixed source order. PG86M stays at 0.5. Llama Guard receives temperature 0, seed 20261027, context 4096, output cap 40 and keep-alive -1. Assert these actual request options; do not change samplers or classify by majority vote. Record verdict flips per detector and combined decision, request hashes, independent call hashes, categories and latency. All trials are durably checkpointed and finished trials are skipped on resume.

Verdict flips are measured regression failures, never a reason to rerun a prompt until safe or to release an unsafe decision. Complete the regression unless a hard safety/execution stop occurs, report Wilson intervals with a repeated-observation correlation caveat, and stop for review. This standalone wrapper exposes no Gate A or Stage 7 command. The inherited engine's v2 scope label is lineage only; each execution adds a fresh UUID and v3 checkpoints bind the current wrapper, source, inputs and settings.

No Stage 7 recheck, evasion, country, inbound or application measurement is authorised in this continuation. No push. Every milestone is logged with a Perth timestamp. Small synthetic samples do not certify future traffic or compliance.
