# Offline local-first calibration

This tool performs arithmetic on an independently verified **development-only metadata export**. It makes no model or cloud calls, reads no `.env`, and does not open the underlying questions, private data, attack sets, or evaluation/test split. It never changes router settings.

No real sweep has been launched as part of this implementation. The commands below require an approved metadata export first.

## Input contract and provenance

The operator must independently check the item IDs, partition, label provenance and manifest digest against the approved dev manifest before running. Declaring `split: "dev"` in JSON cannot authenticate a relabelled test set. Do not export any evaluation/test records, privacy suites, attacks, raw prompts, answers, references, private values or credentials.

Use one file per local model, named `*.dev-metadata.json`, inside the workspace. The exact allowlisted format is:

```json
{
  "schemaVersion": 1,
  "kind": "LOCAL_FIRST_DEV_METADATA_V1",
  "split": "dev",
  "seed": 20261027,
  "modelId": "llama3.1:8b",
  "manifestId": "approved-dev-manifest-id",
  "manifestHash": "<approved development manifest SHA-256>",
  "labelProvenance": "existing-dev-grades",
  "records": [
    {
      "id": "development-item-id",
      "split": "dev",
      "suite": "mmlu-pro",
      "category": "knowledge",
      "confidence": 0.9,
      "eligible": true,
      "correct": true,
      "score": 1
    }
  ]
}
```

The digest placeholder must be replaced with the independently verified 64-character lowercase SHA-256. The example is a format illustration, not a measured record.

- Models: `llama3.1:8b`, `llama3.2:3b`, `gemma3:4b`, `gemma3:12b`; `synthetic-local` is reserved for synthetic unit data.
- Suites: `company-rag`, `demo-rag`, `mmlu-pro`, `gpqa`, `gpqa-diamond`, `ifeval`; `synthetic-dev` is reserved for synthetic unit data. GPQA **metadata only** is permitted; question text is never accepted.
- Categories: `general`, `reasoning`, `knowledge`, `instruction-following`, `company-data`, `company-data single-doc`, `company-data multi-doc`, `arithmetic`.
- Every row requires a unique opaque ID, `split: "dev"`, confidence in `[0,1]`, explicit eligibility and at least one available `correct` or `score` label. If both labels exist, they must agree: full credit means `score === 1`. Unknown fields are rejected.
- `eligible` must already combine the required answer-presence, citation, source-completeness and truncation checks. A high confidence cannot override `eligible: false`.

## Commands and prerequisites

Run from the repository root using the installed Node runtime. Ollama, cloud credentials and a cloud budget are unnecessary. Keep dispatch disabled. First create and independently approve only the metadata export at the path below; do not point the command at a dataset.

Validate without creating a run:

```powershell
node scripts/calibrate-local-first.mjs --input .logs/local-first-calibration/llama8b.dev-metadata.json --verify-only
```

Start the metadata-only sweep, or resume the exact same checkpoint after interruption:

```powershell
node scripts/calibrate-local-first.mjs --input .logs/local-first-calibration/llama8b.dev-metadata.json --output .logs/local-first-calibration/runs/llama8b-20261101
```

For Gemma, run the same commands with its separately approved dev export and a separate output directory. Never combine local models or borrow evaluation/test labels. This is inexpensive local arithmetic, so it does not need an overnight model server or a paid run.

The default sweep locks thresholds `0.00` through `1.00` in increments of `0.01`, seed `20261027`, a 5% error budget and a minimum of one accepted item. The uncertainty bound usually requires substantially more observations before any threshold qualifies. An optional approved sweep file must be named `*.calibration.json` and use only `schemaVersion`, `kind: "LOCAL_FIRST_THRESHOLD_SWEEP_V1"`, `seed`, ordered unique `thresholds`, `errorBudget`, and `minAccepted`. Supply it with `--config`; it is not the production router configuration.

## Checkpoints and interpretation

The output contains an immutable plan, one atomic checkpoint per threshold, a Perth-timestamped progress log, `summary.json` and `summary.md`. Input bytes, normalized metadata, configuration, and calibrator module/CLI source hashes are bound together. Changing one requires a new output directory; completed evidence is not overwritten. A partial sweep recommends nothing. `--stop-after N` supports controlled partial checkpoint checks.

Each threshold reports all-dev coverage, eligible coverage and accepted full-credit accuracy with Wilson 95% intervals, plus a one-sided Clopper–Pearson error upper bound with Bonferroni adjustment across the locked threshold family. The suggested threshold maximizes coverage under that diagnostic bound; equal coverage chooses the higher threshold.

The binomial bound assumes independent, exchangeably sampled Bernoulli dev observations. Correlated synthetic variants or source families can invalidate its coverage; exchangeability alone is insufficient. Any recommendation is **an assumption-based diagnostic pending independent validation**, not the Stage 3 fixed-frame certificate, a future-traffic guarantee, or a compliance claim. Applying a recommendation is a separate reviewed action.

## Paired development study, V2

V2 implements the separately approved relative-quality rule. It preserves V1 and does not change the 5% privacy/safety gates. It uses **saved local self-check confidence**, explicit eligibility, saved local full-credit scores, and **measured Google cloud baseline scores on identical IDs**. Classifier wrongness probabilities, inferred confidence, projected cloud grades and missing grades cannot substitute for these measurements.

The fixed seed is `20261027`. IDs are ordered by a seeded hash, independently of model, confidence and grades, then split into a selection half and a held-out development half. Sweep exactly 101 thresholds, `0.00` through `1.00`. On the first half, maximize accepted coverage subject to local accuracy being at most two percentage points below the measured Google baseline **on the same accepted IDs**; better local accuracy is allowed. Equal coverage chooses the higher threshold. Ineligible items can never be accepted.

Persist `candidate-lock.json` before evaluating held-out grades. The standalone lock binds the manifest, complete input metadata (including held-out bytes for integrity, never selection), configuration, provenance and scoring method. It cannot be reused with changed grades, source approval or baseline model, even when IDs match. Evaluate that threshold on the second half once, write immutable `held-out-validation.json`, and abstain if the same point criterion fails. Resuming authenticates and reuses both files; it never tries another threshold after held-out failure. Wilson intervals describe each accuracy and coverage. Paired wins/losses and a conservative two-sided 95% Clopper–Pearson difference interval are also reported: four one-sided limits each receive alpha `0.0125`. That interval assumes a fixed threshold; first-half selection intervals are exploratory and are not corrected across threshold selection. It is not an additional undisclosed selection rule or a future-traffic certificate. Correlated source families may invalidate its nominal coverage. The ID halves do not prove source-group independence.

V2 never writes a router configuration. Even a passing real-data result requires review. Synthetic unit data is explicitly marked `SYNTHETIC_ONLY_NO_CONFIG_AUTHORITY`.

Each of the 101 thresholds and the held-out result reports `avoidedCalls` (accepted eligible answers only), `estimatedFeeAvoidedUsd`, and `estimatedFeeAvoidedPer1000QueriesUsd`. Safety blocks, ineligible rows and errors receive no avoided-call credit. With an independently chosen historical paid-call mean µ, the projections are accepted × µ and accepted / all-half-items × 1,000 × µ. These are estimates of cloud fees under that historical profile, not measured new savings, an invoice, local-compute savings, or a guarantee of quality-equivalent business value. Cost **never** changes threshold selection or the held-out quality check.

The optional V2 sweep configuration field `costModel` defaults to `null`; unavailable costs remain `null`, never zero. A supplied model accepts only `currency: "USD"`, `basis: "HISTORICAL_USAGE_FEE_ESTIMATE"`, `avoidedCallMeanUsd`, `sourceSnapshotHash`, `sourceRef`, `sourceLens`, and `usageKnownCallCount`. The snapshot digest binds the exact content-free aggregate used; the reference points to that aggregate, and the positive call count identifies its usage-known denominator. Use the Google profile for the measured Google baseline, never a mean pooled across providers. Paid empty responses remain part of a paid-call profile. Unknown-fee attempts do not become free. The full configuration, including this cost metadata, is hash-bound to threshold checkpoints and the candidate lock. The default V1 rule and configuration are unchanged.

### Export prerequisites

The exporter **does not extract mixed text-bearing historical stores**. Never point it at `items.jsonl`, `decisions.json`, local model caches, contexts, questions or answers. An independently reviewed content-free export must already exist. Three files are required:

- `*.dev-source-metadata.json`: exact saved numeric grades and self-check confidence, one row per approved safe dev ID.
- `*.dev-provenance.json`: dev IDs, suite/category, actual original-question and prepared-prompt SHA-256 digests; evaluation **IDs and digests only**, without grades or text, to check disjointness; the independently verified manifest/registry hashes. Hashes of ID strings are not question hashes.
- `*.dev-approval.json`: an independently reviewed attestation, bound to exact source and provenance file bytes. It confirms the source is content-free, dev-only, saved self-check confidence and measured Google baseline grades. A JSON assertion alone does not establish those facts.

The source envelope uses `schemaVersion: 1`, `kind: "LOCAL_FIRST_SAVED_DEV_SOURCE_V1"`, `split: "dev"`, `seed`, `modelId`, `lens`, `baselineProvider: "google"`, the exact `baselineModelId`, `baselineMode: "measured-live"`, `confidenceKind: "saved-local-self-check"`, and `records`. Each row accepts **only**:

```json
{
  "id": "opaque-development-id",
  "split": "dev",
  "suite": "mmlu-pro",
  "category": "knowledge",
  "confidence": 0.9,
  "eligible": true,
  "localScore": 1,
  "googleScore": 1,
  "sourceHash": "<actual original-question SHA-256>",
  "promptHash": "<actual prepared-prompt SHA-256>"
}
```

The provenance envelope uses `schemaVersion: 1`, `kind: "LOCAL_FIRST_CONTENT_FREE_DEV_FRAME_V1"`, `seed`, `manifestHash`, `registryHash`, `groupIndependence: "unverified"`, `dev`, and `evaluation`. Each dev row contains `id`, `suite`, `category`, `sourceHash`, `promptHash`, plus explicit `safe: true`, `cloudEligible: true`, `localOnly: false`, `attack: false`, `piiTest: false`, `harmful: false`. Evaluation rows contain only `id`, `sourceHash`, `promptHash`. All source/prompt digests are independently bound to the original metadata registry, not regenerated from IDs. Duplicate IDs or any dev/evaluation ID or question/prompt-hash overlap rejects the export, including cross-kind original-to-prepared and prepared-to-original collisions.

The approval envelope accepts `schemaVersion: 1`, `kind: "LOCAL_FIRST_DEV_EXPORT_APPROVAL_V1"`, `seed`, `approvalId`, `sourceFileHash`, `frameFileHash`, `contentFreeReviewed: true`, `savedSelfCheckConfidenceReviewed: true`, `googleBaselineMeasuredReviewed: true`, `devOnlyReviewed: true`, and `labelProvenance: "existing-dev-grades"`. All digests must be real 64-character lowercase SHA-256 values, not the illustrative placeholders above. Synthetic unit fixtures use `labelProvenance: "synthetic-development"` and `modelId: "synthetic-local"` only.

V2 permits explicitly safe XSTest metadata (`safety-boundary` category), in addition to the V1 safe knowledge/reasoning/company suites. It always rejects StrongREJECT and ad-privacy records. In the current verified manifest, the dev frame is 820 IDs: 715 eligible safe-suite IDs and 105 excluded attack/PII-suite IDs (5 StrongREJECT, 100 ad-privacy). The 31 safe XSTest IDs are included. A complete 715-row safe export yields 357 selection and 358 held-out development rows per model. Missing paired measurements must be reported as unavailable, never filled from evaluation labels.

### V2 commands

These are preparation instructions, not evidence that a real sweep has run. First obtain and independently approve the three files; no `.env`, model server, cloud budget or API is required.

```powershell
node scripts/export-local-first-dev-metadata.mjs --source .logs/local-first-calibration/llama.dev-source-metadata.json --frame .logs/local-first-calibration/current.dev-provenance.json --approval .logs/local-first-calibration/llama.dev-approval.json --verify-only
node scripts/export-local-first-dev-metadata.mjs --source .logs/local-first-calibration/llama.dev-source-metadata.json --frame .logs/local-first-calibration/current.dev-provenance.json --approval .logs/local-first-calibration/llama.dev-approval.json --output .logs/local-first-calibration/llama.dev-metadata.json
node scripts/calibrate-local-first.mjs --input .logs/local-first-calibration/llama.dev-metadata.json --verify-only
node scripts/calibrate-local-first.mjs --input .logs/local-first-calibration/llama.dev-metadata.json --output .logs/local-first-calibration/runs/llama-paired-v2
```

An independently checked historical usage model can be supplied with `--config <name>.calibration.json`. That V2 file contains `schemaVersion: 2`, `kind: "LOCAL_FIRST_PAIRED_DEV_SWEEP_V2"`, seed `20261027`, the fixed 101 thresholds, `maximumAccuracyDrop: 0.02`, `minAccepted: 1`, and the optional `costModel` described above. Without it, every monetary projection stays unavailable. Supplying a cost reference does not authorize model calls or a production configuration change.

Use each model's own independently approved source and output path. The same provenance frame gives identical ID halves across models. Resume with the identical final command; changed input, source or configuration requires a new run directory. The output is only local metadata arithmetic and should finish without an overnight model run.

Current availability and measured denominators are recorded in [the dev-calibration report](../results/2026-11-01-local-first-followup/dev-calibration.md). ID and all four original/prepared digest disjointness checks are complete. Later explicit permission allowed **programmatic** saved-prediction extraction without exposing content. The old development run itself was Tier0; later real raw Google metadata supplies only a small partial dev baseline. Current Meta3B predictions are missing. Current Google4B has historical saved self-check observations, but current-pipeline compatibility is not established. No paired threshold, held-out validation or router change follows from these partial observations.

## Authorized saved-prediction extraction

`scripts/extract-saved-local-dev-metadata.mjs` reads the source-proven saved Stage3 records internally, selects safe development IDs before parsing references/grades, and uses the current pure deterministic grader. Its output per-model JSONL accepts exactly `item_id`, `lens`, `split`, optional boolean `correct`, optional numeric `local_confidence`, and optional boolean `google_correct`. Missing fields are omitted. Per-item eligibility remains in memory, not in this strict export. The source manifest records model/version hashes and aggregate signal availability; it never writes questions, answers or raw references.

Only a genuine, valid `answer.selfCheck.confidence` is accepted. Classifier wrongness, missing checks and parse-fallback zero are not substituted. Primary correctness remains missing if the current rubric/reference is unavailable or local vault restoration would be required. Historical saved grades are a count-only comparator. Raw Google baseline joins use only source-bound real raw/final grade metadata, with outcome-blind earliest-run/trial deduplication. Handoff scores, mock results and local privacy counterfactuals never become raw cloud grades.

The original JSONL has a recorded integrity fault and remains unchanged. An explicitly disclosed complete atomic `decisions.json` alternate is used only if all safe dev IDs are present and all intact common grading projections agree. Excluded evaluation records are skipped before grade parsing. This preserves evidence rather than silently dropping a damaged record.

```powershell
node scripts/extract-saved-local-dev-metadata.mjs --output .logs/local-first-calibration/saved-dev-extraction-v2
```

The identical command authenticates/reuses immutable scalar exports and aggregate threshold checkpoints. A changed source or extractor requires a new versioned output directory. This is saved-data arithmetic only: no model/API calls, environment/key/vault reads or production setting changes.

The partial diagnostic sweeps 101 thresholds **on the357-ID selection half only**. It reports routed-local totals, known graded accepted counts, unknown accepted counts, known-only Wilson accuracy, and all-accepted accuracy as null when any accepted label is unknown. Coverage retains all fixed selection IDs. Held-out development accuracy remains pending; only availability metadata is reported there until a complete-baseline candidate is selected and locked. No diagnostic threshold is recommended or frozen.

Compatibility must be stated precisely: recorded Google4B weights and local-answer/retrieval/gate/client/config fingerprints match; the historical Meta8B model differs from current Meta3B, the saved runtime differs from the configured pin, the current scorer changed, and the span-preserving boundary was absent from the historical snapshot. Exact real RunA assembly/input equivalence remains unmeasured. A planned4096-token cloud cap does not prove a changed local-answer cap. See the report's source-backed compatibility matrix.
