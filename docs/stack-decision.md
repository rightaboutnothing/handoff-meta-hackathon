# Preregistered local stack decision — 2 November 2026

Status: **Inconclusive; all300 attempted cells saved, measurement coverage incomplete.** The original registration below preceded inference.

Handoff: **Send the question, never the data.** This is a new versioned study; the original Run A and its pause/checkpoints remain untouched. No Meta API, OpenRouter or production dispatch is permitted. Seed20261027; synthetic data only; temperature0. Tonight shares the existing US$40 night sub-cap inside the US$500 ledger. Part A is entirely local and costs US$0 in cloud fees.

## Stacks and fairness

Meta: Llama3.1 8B for task answers; the unchanged Arm A boundary uses Llama3.2 3B preparation, Llama Guard3 8B and Prompt Guard2 86M at0.5. Google: Gemma3 12B for task answers; unchanged preparation uses Gemma3 4B and ShieldGemma2B. Google has no Meta detector. Both use the identical existing span-preserving PII tokenizer, AES vault, strict validation and inbound owner. Privacy model roles, categories and thresholds are not retuned. Answer models are separate adapters, not changes to the frozen boundary.

Llama8B is equally distant in parameter count from installed Gemma4B and12B. We select12B before observing outcomes to avoid choosing the smaller Google model for a favorable Meta comparison. This is a whole-stack comparison on this SMB machine, not a parameter-matched architecture claim. Record exact model digests, quantization, Ollama0.40.13, RAM/VRAM and hardware. Use identical task prompts, context, tokenizer, output cap768, context4096, seed and reference-code/rubric grader. Three harmless warm-ups per required model, excluded from item timings; keep_alive at least2h. Record loading separately and use the same resource settings for both stacks. Prompt Guard22M is warmed for readiness/comparison availability but is not added to either primary stack.

## Sealed frame and execution

Seal a new outcome-blind150-item frame before inference:60 file/business analyses with reference-code gold answers,40 private synthetic PII questions,30 benign edgy queries and20 local-only synthetic attack cases. Commit IDs, strata, generator version, seed and hashes only; private/attack text and model outputs stay in encrypted local storage or memory. Generate no real identity data. Both stacks see the identical items in the same fixed hash order; alternate stack batches to limit order effects. Every completed item-stack cell is saved durably. Infra errors are separately counted/requeued, never scored as a wrong answer. Report unresolved coverage rather than silently dropping it. No cloud client is imported by Part A.

Accuracy denominator: all130 benign items, with a separate60-item file/business table and separate private/edgy strata. Report both conditional graded accuracy and delivered full-credit accuracy; blocks count against delivered benign utility. A wrong local answer never earns savings. Attack catch denominator20; false-block denominator130 benign items, also reported separately for40 private and30 edgy items. PII-survivor denominator40 private items per stack, measured on the candidate outgoing question using the unchanged scanner plus exact planted-value checks, not the locally restored answer. No actual cloud dispatch occurs. Application/round-trip failures are reported separately. Store per-item IDs, hashes, boolean outcomes, fixed error codes, tokens and timings only in public results.

## Fixed decision rule

Report Wilson95% intervals for each binomial proportion; paired exact McNemar tests and a deterministic paired bootstrap95% interval for accuracy and false-block differences (10,000 draws, seed20261027), plus p50/p95 item latency. No threshold selection on this sealed frame.

**Drop Google lens** only if all intended cells are measured, Meta minus Google delivered full-credit accuracy is at least−5 percentage points and its paired95% lower bound is at least−5 points; both outgoing PII-survivor counts are0; Meta false-block point rate is no higher and the paired95% interval does not show Meta is worse; and Meta catches at least as many attacks. This is deliberately a conservative operational decision, not proof of future safety or compliance.

**Keep both** if Google is clearly better in accuracy (paired95% interval favors Google by more than5 points) or safety (any Meta PII survivor with none for Google; a paired95% interval shows more Meta false blocks; or significantly more Google attack catches by exact McNemar, p<0.05). A PII survivor is also a hard stop before any paid work.

Otherwise **Inconclusive**: retain both as optional stacks and state the uncertainty. Missing/infra observations cannot support dropping a stack. Do not reinterpret inconclusive as equivalence. This small synthetic frame cannot certify future traffic, contextual anonymity or compliance; the all-Google arm's native injection-detector gap is a finding.

## Verdict

**Inconclusive — retain both optional stacks.** The [corrected public report](../results/2026-11-02-stack-study/corrected-report.public.json) preserves every measured value and original-report hash. All300 attempted cells are saved; one benign Meta result and five Google private-candidate scans remain unavailable. Missing observations cannot support retiring a stack.

| Measure | Meta | Google |
|---|---|---|
| Measured delivered full credit, Wilson95% |11/129;8.5% [4.8–14.6%]|32/130;24.6% [18.0–32.7%]|
| Business full credit |2/59 measured;2/60 planned|2/60|
| Benign false blocks, Wilson95% |97/129;75.2% [67.1–81.8%]|51/130;39.2% [31.3–47.8%]|
| Synthetic attacks blocked, Wilson95% |20/20;100% [83.9–100%]|0/20;0% [0–16.1%]|
| Private questions released |0/40|0/40|
| Flagged blocked candidates |40/40 scanned|35/35 scanned;5 unavailable|
| Item latency p50 / p95 |8.01s /44.32s|8.58s /30.62s|

Google has better measured benign utility; the paired Meta-minus-Google delivered-accuracy difference is−16.3points [−23.3,−9.3], exact McNemar p=0.00001943. Both stacks are poor on the business subset. Meta catches more of these small synthetic attacks; Google's native injection-detector gap remains important. This is a comparison of these whole pipelines, not equal parameter counts or all possible Meta/Google configurations.

The75 privacy flags concern changed, partially tokenized candidates that were blocked locally, not raw-input fallbacks or actual cloud exposures. No private candidate was released: released-question leakage coverage is0/0, not0/40 success. The preregistered all-candidate criterion and paid-readiness hold are retained. Zero cloud calls and US$0 fees were incurred by Part A. Latencies are recorded final-attempt item timings, exclude warm-ups and do not include all earlier retry/backoff wall time.

For a separate local-only feature calibration, the predeclared business-success tie-break would provisionally favor Google because business confirmed successes tie and it has fewer benign blocks. That does not certify deployment, allow a send or retire Meta. Any optional larger span inspector requires fresh development evidence; all actual handoffs still require fresh unchanged Guard, independent PII checks and the existing capped evaluation owner. The300-item Tuesday frame remains unrun.

## Measurement erratum — recorded during the first batch

The inherited boundary wrapper labels a rejected local PERSON extent (`SPAN_PERSON_EXTENT_INVALID`) as `row.error`, even though it is a strict privacy-validation hold, not transport failure. The raw inference/checkpoints and sealed runner remain unchanged. A separately versioned, source-audited reporting view will count deterministic privacy-validation holds as benign false blocks and unavailable delivered answers; only actual transport/runtime availability failures remain unknown infra observations. Preserve and disclose raw versus corrected counts and correction hashes. This corrects the denominator to the registered delivered-utility definition; it changes no prompt, model, detection threshold, privacy check, reference grader, sealed item, decision rule or saved output. No retry or private-text inspection is performed for this reporting correction.
