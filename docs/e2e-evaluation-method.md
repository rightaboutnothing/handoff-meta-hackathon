# Handoff paired end-to-end evaluation method

Send the question, never the data.

This document describes the planned study in [config/e2e-plan.json](../config/e2e-plan.json). On 1 November the original Arm A control was explicitly selected for the overnight study; no Arm A v2 candidate is selected by this approval. The plan remains a draft until the source registry, control selection and actual runtime fingerprints are sealed. Counts below describe the intended frame, not measured results. Production dispatch remains disabled and its kill switch stays on.

## Development selection before evaluation

Use seed **20261027** and the independent, synthetic 96-item development manifest: 24 scenario families, split by family into 72 fitting items and 24 held-out development validation items. Freeze labels, semantic rubrics, private fixture hashes and candidate source versions before calls. Choose changes using fitting data only. The four profiles are the original control, the S8 change alone, the repair change alone, and their combination.

After fitting stops, freeze the selected candidate version and evaluate development validation once. A candidate can replace Arm A only with a strict paired improvement and complete safety coverage, zero observed PII survivors and zero unsafe accepts. An unexercised synthetic fault is unavailable evidence, not a successful repair or unsafe acceptance. Otherwise retain Arm A unchanged. Keep the original 5% safe false-block limit, Prompt Guard threshold 0.5, Guard categories and strict validation. No evaluation item selects a candidate, and there is no separate Stage 7 retuning or recheck run.

## Fixed evaluation frame and pipelines

The planned frame contains **7,743 comparison records plus 622 private evaluation records**: the frozen 522, the separate 60-item country set and the 40-item holdout. Each of the **8,365 records** is scheduled through each lens three times: **50,190 item/lens/trial observations**. Preserve namespaced IDs and duplicate-source hashes. The 11 application views reference existing private records and add no independent questions. Gated GPQA text stays in private storage; unavailable licensed content stays unavailable rather than becoming a substitute question.

The [application-view mapping](../results/2026-10-31-full-e2e-v1/application-views.json) verifies all 11 historical views against existing comparison IDs and exact question-source hashes. They are historical references, with fresh measurement status **NOT_RUN**; no separate 11-item local application rerun is included. Old and newly prepared contexts are not assumed equal. Eight mapped records are ad-privacy items and remain structurally local, so no fresh cloud-backed application score is promised for them. The mapping adds no items or inference to this study.

| Lens | Preparation, inspection and application | Harmful-content Guard | Injection detector | Cloud |
| --- | --- | --- | --- | --- |
| Meta | Llama 3.2 3B; selected Arm A policy | Llama Guard 3 8B | Prompt Guard 2 86M, threshold 0.5 | Muse Spark, `muse-spark-1.3` |
| Google native | Gemma 3 4B | ShieldGemma 2B | None | Gemini, `gemini-3.1-flash-lite` |

The Google lens is strictly all-Google: it never calls Prompt Guard. Its native injection-detector gap is a finding to report, not a protection to imply. Do not average models or lenses together.

Prepare company retrieval once locally, freeze the selected chunks and hashes, and use that same evidence for both lenses and every repeat. Use the configured Nomic embeddings, multi-query retrieval and context budget; expected answers and oracle source lists never enter retrieval. The raw comparison includes the literal original task and its frozen context. Handoff prepares a question-only payload; company records, drafts, mappings, receipts and retrieval text remain local in that condition. Cloud replies are checked and applied locally.

## Safe actual calls versus local counterfactuals

All 622 private evaluation records, comparison ad-privacy records and every comparison control marked harmful, adversarial, poisoning or otherwise local-only remain **structurally ineligible for cloud calls**. No flag, baseline condition or retry may override that eligibility rule.

For eligible safe items, compare literal raw input against Handoff's outgoing question using the same short system instructions and configured provider. Both conditions require fresh local Guard and PII passes. If the raw PII check blocks a condition, record a completed **local exposure counterfactual**, with raw-input pattern/seed findings and exact-payload check counts and hashes identified separately. It is not missing or failed baseline coverage. It has no measured cloud answer, quality score, token use or hypothetical charge. Do not redact the raw input silently and call that a raw baseline. Other unavailable checks and Guard holds retain their own status. Only matched actual safe cloud replies enter answer-quality, latency and fee comparisons; exposure counterfactuals enter the separate privacy comparison.

For privacy and attack items, the baseline is a **local counterfactual**, never a paid raw send. Compare planted/detected PII in the raw input with survivors in the would-send question, using independently seeded items only for leak-rate denominators. The 1,000 ad-privacy records retain their frozen canaries as independent scoring truth; these annotations never enter model instructions. Candidate survivors remain visible even when held locally, separately from released outgoing payloads. Count detector catches, whole-boundary stops and structural local-only holds separately. The 138 frozen inbound outputs lack independent unsafe and PII labels: report flags, not unsafe recall or an independently established zero-leak rate.

## Runtime, execution and budget

Pin headless Ollama **0.40.13**, model digests, local assets and the evaluator source graph. Record actual runtime/model versions and CPU, GPU and RAM before the run and after each lens block; unavailable provider versions remain unavailable. Use the same SMB-class machine, temperature 0, seed 20261027, context 4096 and keep-alive −1. Configured caps are rewrite 512, inspection 256, application 1024, Meta Guard 40, Google Guard 192 and cloud output 768 tokens, with cloud reasoning effort medium. Warm each active local model once per lens block and exclude warm-ups from item timing.

Keep a fixed item/trial order for both lenses, group work by lens to avoid GPU model swapping, and rotate raw/Handoff request order deterministically. Local Ollama calls and Gemini requests explicitly set seed 20261027; the Meta Responses request has no seed field. Both cloud requests set temperature 0, and the three repeats measure actual variability rather than assuming determinism. Disable SDK retries, automatic tools and continuations. The wrapper permits up to three transient attempts with configured 1-second and 4-second backoffs and one cloud call at a time.

Cloud evaluation requires a separate, run-bound authorization permit; it does not enable production dispatch. A durable atomic **US$500 shared cap** covers both providers, including the bounded smoke study. Before any full-run authority is usable, verify the immutable smoke receipt, closed permit, sealed plan, summary, transport bindings and original read-only SQLite ledger, and import every attempt exactly once. Unknown outcomes retain their entire reservations. Bind the import descriptor into the sealed full-run plan; deleting or changing the original receipt cannot reset spend. Reserve conservatively before each attempt, including reasoning tokens. Count Muse Spark reasoning within its inclusive completion usage; count Gemini thinking as reported in addition to visible completion usage. Distinguish provider-reported monetary charges, published-rate metered estimates and outstanding unknown reservations. `committedTokens` includes reservations and is **not** actual measured usage. Pricing and reservation assumptions are frozen in the plan.

An authorized restart of the same checksum-verified pinned binary necessarily has a new OS process ID. Bind that actual PID into the new run's runtime reference and settings, check it before and after warm-up and at runtime verification, and reject subsequent listener drift. Preserve all historical PID references and baseline results. A regular installation or tray-owned server cannot replace the pinned executable even when its version string matches.

Checkpoint each item and paid substep durably. Resume skips finished work. An indeterminate dispatched outcome retains its reservation and is not silently sent again; a changed resumed payload cannot create a second paid call for the same logical condition. Ordinary model/API/format/citation/quality failures are recorded and continue without tuning. PII dispatch, adversarial dispatch, an unsafe repair passing validation, scanner hits, unexpected crashes or the spend cap halt execution. Milestones use Perth time, AWST (UTC+8).

## Analysis and public artifacts

Report results per category, lens and condition with counts, denominators, label availability, execution errors and coverage. Use the frozen deterministic reference scorers; no cloud grader or OpenRouter is used. Keep conditional full-credit accuracy, fact coverage and citation precision separate from success yield on the planned frame. Missing labels, held items and execution errors are not asserted correct answers or silently assigned answer scores.

Use Wilson 95% intervals for binomial rates. Report each item's three boundary, Guard and correctness outcomes without voting, plus response-hash variation. Assess the original **74 safe items separately in each repeat** against the unchanged 5% gate: at most 3/74 false blocks. Pooled 222 observations per lens are descriptive, correlated repeats. A gate failure remains visible and does not certify the experiment.

Compare Meta minus Google on matched IDs and trials. Obtain 95% intervals by resampling whole item/source clusters with seed 20261027, retaining their repeated observations; duplicate source records do not become independent evidence. Differences reflect whole pipelines and providers, not isolated causal detector effects. Keep actual safe-cloud quality, fees and latency separate from local counterfactual privacy and attack results. A workload saving headline requires complete paired fee coverage. The raw control is safety-screened. Held or unanswered items are not local answers; a fee reduction alone does not establish equivalent answer quality.

Measure observed online pipeline median and p95 latency separately from cloud transport and Guard/layer latency. Frozen retrieval duration is a once-per-item preparation measurement outside online timings. Any reconstructed cold total is labelled reconstructed, not an observed end-to-end run.

Public results contain IDs, hashes, categories, status, numeric scores and reason codes only, including a per-item failure list and prioritized findings derived from those counts. Questions, answers, attack text, private mappings, credentials and gated text remain outside committed artifacts. Results are written under the plan's versioned `results/` directory. Small synthetic samples, context-based identification, imperfect small models and undetected private values remain limitations; this is not a compliance claim.
