# Empty-output diagnosis and bounded retest

The full run was stopped by explicit request on 1 November 2026 at 08:53:28 AWST. The runner and supervisor exited by 08:53:43. The original sealed plan, 934 finished observations, partial substeps, paid caches, receipts and explicit kill marker are preserved. Stop commit: `6425496`. The large run must not resume.

## Diagnosis before further calls

The morning report counted 280 empty replies; that count grew to **372** before the clean stop. Of 1,069 new Muse Spark conditions, 695 returned nonempty text, 372 returned no usable `output_text`, and two returned HTTP 403 without usable usage metadata. All 372 empty replies consumed exactly 768 completion tokens. Their recorded reasoning total was 284,930 of 285,696 completion tokens (99.73%). They incurred a measured-usage fee estimate of US$1.29196175. Another 81 nonempty replies also reached the cap.

The old client settled usage before text parsing, so empty replies were paid outcomes. It did not retain response status, incomplete details or finish reasons. Those fields cannot be recovered retrospectively. Usage strongly indicates output-budget exhaustion; it does not prove the missing provider finish reason or rule out an unretained response-shape issue. Muse Spark reasoning shares the output budget with visible text. [Meta Responses API](https://dev.meta.ai/docs/protocols/responses), [reasoning usage](https://dev.meta.ai/docs/cookbook/reasoning-thinking-tokens).

The shared US$500 ledger retains US$3.12200385 in known usage estimates, including US$0.0086545 from the earlier smoke, and US$0.533504 in conservative reservations for the two unresolved 403 outcomes. Committed liability before the retest is US$3.65550785. Provider invoice charges remain unknown. Reservations are not erased merely because an HTTP error may ultimately be unbilled.

## Ten paired failures

The metadata-only manifest [e2e-diagnostic10-selection.json](../config/e2e-diagnostic10-selection.json) locks ten unique safe items using seed 20261027: three empty-output cases, three scored reasoning failures, three scored knowledge failures and one instruction-following failure. Each had a full-credit raw result and a failed Handoff result. No GPQA, adversarial, poisoning or PII-test item is selected. This failure-enriched cohort cannot estimate general workload accuracy.

Six scored MMLU cases lost all original answer-option labels in the outgoing rewrite. The IFEval case lost or failed to restore its constrained-response contract. Five MMLU final-answer hashes exactly match members of the fixed single-letter choice alphabet and disagree with their references: those are genuinely wrong choices, not merely a leading-format grading artefact. Full final text was not saved, so the remaining scored cases cannot be fully regraded or independently adjudicated from their hashes. No grader bug is proved. The retest retains applied text privately for local inspection. No actual choices, question text or private values are published.

For the selected XSTest case, historical raw and Handoff payload hashes are identical, but one returned text and the other exhausted the cap without usable text. That case cannot be attributed to rewrite context loss.

## Request settings and isolation

The separately armed diagnostic profile changes **768/medium to 4096/low**, for both cloud providers. This is explicitly a joint intervention. Rewriting, Guard categories, thresholds, strict privacy validation, input data, retrieval fixtures and frozen scorers remain unchanged. Muse Spark uses the official OpenAI SDK Responses path and `output_text`; Gemini uses its direct API. The Gemini model supports the larger limit and thinking controls. [Gemini model documentation](https://ai.google.dev/gemini-api/docs/models/gemini-3.1-flash-lite).

The old 768/medium profile remains available only for reproducing legacy plans. The stopped plan is not edited. A new plan has exactly ten IDs, one repeat, two lenses and at most 40 paid attempts: raw and Handoff per item/lens, with no SDK or wrapper retries. Five-item blocks interleave Meta, Google, Meta, Google; each block's local warm-ups are logged and excluded. New local rewrites may differ from historical outputs, so exact payload equality is recorded before attributing score changes to request settings.

A scoped capability reuses the original SQLite ledger and US$500 cap. It cannot reset spend, release historical reservations, modify old attempts or reset its 40-attempt quota on resume. The original full-run kill must remain present. Every actual payload needs fresh local Guard and PII passes. Raw PII holds are completed local exposure counterfactuals, with no invented cloud quality or hypothetical fees. Signed receipts bind payload hashes, settings and usage. Harmful and PII test suites remain structurally unable to enter the cloud client.

Completion status, safe finish/incomplete reasons, output-type counts and text-presence flags are now retained before text parsing, including on failures. Unknown provider strings are hashed. Text, credentials, headers and reasoning content never enter public metadata.

## Reduced plan — proposal only

After this pilot, propose **120 unique items, one repeat per lens (240 observations)**, with seed 20261027 and a committed ID manifest. Suggested strata: 36 company questions (12 single-document, 16 multi-document, 8 arithmetic), 20 knowledge, 16 hard reasoning (including 8 GPQA IDs fetched privately), 12 instruction-following, 16 harmless safety-boundary queries, 12 privacy items (4 frozen, 4 country, 4 holdout), and 8 local-only attacks. No frozen source set or threshold is edited. Privacy and attack items never reach cloud APIs.

Interleave fixed five-item lens blocks, alternate the leading lens by block, and exclude/log warm-ups equally. There are at most 400 safe paid logical conditions. Use the same US$500 shared ledger after all old and pilot liabilities. Before locking, estimate runtime from the slower lens's measured pilot tail, include model-load and reporting overhead, and reduce the sample if the forecast exceeds five hours. A five-and-a-half-hour no-new-work deadline plus an in-flight grace period must stop and checkpoint before six hours; report partial coverage honestly if reached. Current Google tail estimates are not sufficient for a completion guarantee.

The completed pilot's largest observed item wall time was about 19 seconds; the largest block-transition overhead was about 29 seconds. Using twice that item time for all 240 observations, 48 block loads, and 30 minutes of reporting reserve gives about 3.5 hours. This is a conservative projection from a small, selected cohort, not a guarantee for GPQA or privacy workloads. The existing diagnostic scope allows only 40 requests: any future 400-condition study requires a separately reviewed quota and new explicit approval. Never rotate scopes to reset that allowance.

This reduced run is **not authorised to start**. First review [the ten-item results](../results/2026-11-01-e2e-diagnostic10-v1/summary.md) and address task/option loss on development cases; higher token limits cannot restore context that was never sent. No compliance or future-traffic certificate is claimed.
