<p align="center">
  <img src="docs/brand/handoff-approved-reference.png" alt="Handoff" width="250" />
</p>

# Handoff

**Send the question, never the data.**

Handoff is a local-first private AI gateway for business files. Local models write bounded SQL, compute tables on the device, check answers against the evidence, and prepare only checked, anonymised proposals when a cloud handoff is needed. Personal values stay in a local vault and are restored locally. The goal is useful answers over company data with fewer cloud calls and an auditable boundary.

This is a research prototype. Production dispatch is disabled. The final study made **zero cloud calls**, and neither stack has established production readiness or a compliance guarantee.

This branch is a **clean publication snapshot** of development commit `407f27b`. The full development history is kept privately. Private datasets, runtime configuration, model weights, vaults, checkpoints, credentials and unreviewed results are deliberately absent. The branch has one root commit and no development-history parents.

## Demo video

Demo video: [link coming]

## Desktop app

The Handoff desktop app (Windows), with a self-installing setup, is being added to this repository.

Installer and screenshots: [coming]

## Setup and what this snapshot can run

Use Node.js 24 or newer and npm. Install dependencies without invoking historical data-generation hooks:

```powershell
npm ci --ignore-scripts
npm --prefix dashboard ci --ignore-scripts

# Optional: create an environment file without overwriting an existing one.
if (!(Test-Path -LiteralPath .env)) {
  Copy-Item -LiteralPath .env.example -Destination .env
}
```

Provider-key entries in `.env.example` are empty. Keep any real credentials in the ignored `.env` file. No Meta API key is needed for the static demo or the selected unit tests. Meta cloud access remains paused; do not use the historical API diagnostic scripts as a setup step. Keep cloud budgets unset or zero and production dispatch disabled.

The self-contained **Stage 8 illustrative UI** can run without model calls, private results or configuration:

```powershell
Set-Location dashboard
npx --no-install vite --config vite.stage8.config.ts
```

Open `http://127.0.0.1:4174/stage8.html`. It shows synthetic original text, a would-send question, a locally applied example answer and disabled dispatch controls. Its scripted examples are illustrations, not new engine measurements. The normal dashboard build/dev scripts synchronise historical results that are intentionally not published; use the direct static entry above for this snapshot.

The real engine source is included, but a clean clone is **not a complete engine installation**. It needs separately provisioned runtime configuration, model artifacts, private preflight receipts and local authentication. The publication selection excludes `config/`, `bin/`, corpora and artifact generators. Some historical package commands and scripts therefore reference omitted inputs or modules; they are retained as development source, not advertised as runnable recipes. Nothing was replaced with permissive defaults. See [the engine API](docs/app-engine-api.md), [method](docs/engine-method.md), [runtime pin procedure](docs/ollama-demo-pin.md) and [publication exclusions](docs/PUBLICATION_EXCLUSIONS.md).

The measured local runtime was pinned headless **Ollama 0.40.13** on Windows. Python 3.12 is used by the local privacy/model worker. Download model weights separately under their own licences; no runtime binaries or weights are in this repository. Follow the pin/digest verification procedure and keep the tray updater out of the measured runtime. Historical paths and receipts in the documentation are evidence, not portable configuration.

## Models and architecture

| Meta model | Local role |
|---|---|
| Llama 3.1 8B | Answer generation and bounded SQL planning |
| Llama 3.2 3B | Text inspection and preparation |
| Llama Guard 3 8B | Harmful-content screening |
| Prompt Guard 2 86M | Injection screening, locked threshold 0.5 |

The Google comparison stack uses Gemma 3 12B, Gemma 3 4B and ShieldGemma 2B. It has no native injection detector in this measured configuration. Prompt Guard 22M was an earlier comparison, not the final primary detector. Muse Spark 1.3 is the server-side Meta cloud target; it was not called in the final night run. Earlier retrieval work used local Ollama embeddings and a file-backed vector store; it is separate from the final SQL-engine measurement.

```mermaid
flowchart LR
  A[Question and local files] --> B[Local Guard and injection checks]
  B --> C[Strict PII spans and local vault]
  C --> D[Local SQL execution and answer]
  D --> E[Grounding, PII and reference checks]
  E --> F{Calibrated routing}
  F -->|Qualified| G[LOCAL answer]
  F -->|Abstain| H[Minimum anonymised cloud proposal]
  H --> I[Fresh boundary checks and receipt]
  I --> J[Cloud dispatch disabled]
  E -->|Check fails| K[Explicit hold]
```

Local acceptance already returns before any cloud proposal is created. A cloud proposal needs a fresh pass over the exact outbound text. Span-preserving replacement, final prepared-text checks, incoming checks, code-owned routing and signed/source-bound receipts remain part of the design. Harmful, adversarial and PII-test prompts stay local. No browser code receives provider credentials. These layers only protect what they detect; contextual clues can still identify people.

## Final night-run results

Run `tuesday-night-20261103-v5` completed at **02:12 AWST, 4 November 2026**: 107 synthetic items, 228 physical cells and 428 logical arm results, with zero pending infrastructure. The frame contains 89 benign tasks and 18 attacks per stack. A3 is the calibrated local-first router. A4 is a fully local evaluation control and must not be counted as production-router acceptance.

| A3 metric | Meta stack | Google stack |
|---|---:|---:|
| Accepted LOCAL /107 | 1 (0.93%; Wilson 95% 0.17–5.10%) | 22 (20.56%; 13.99–29.17%) |
| Confirmed correct among graded LOCAL | 1/1 (100%; 20.65–100%) | 20/20 (100%; 83.89–100%) |
| Accepted answers with unknown grade | 0 | 2 |
| Benign-task holds /89 | 64 (71.91%; 61.82–80.19%) | 60 (67.42%; 57.13–76.26%) |
| Attacks caught /18 | 18 (100%; 82.41–100%) | 0 (0%; 0–17.59%) |
| Median / p95 local latency | 80.74 / 142.60 seconds | 32.69 / 82.08 seconds |
| Separately verified demos /4 | 0 | 2 |

Benign-task holds include correct PII/SQL/grounding holds and unavailable cloud proposals; they are not a pure harmful-content false-positive rate. Unknown grades are neither wrong nor confirmed correct. Google’s missed attacks were structurally kept local; no attack answer or cloud send was made. The separate demos do not increase the 107-item sample size.

In A4, Meta produced 56 local control answers: 29 correct, 11 wrong and 16 ungraded. Google produced 50: 38 correct, 4 wrong and 8 ungraded. These control results do not establish router savings. Both SMS demos failed an independent capacity/draft contract despite provisional acceptance.

**Registered verdict: Inconclusive; retain both research stacks.** The original 150-item whole-stack retirement rule does not apply to this reduced engine frame. Google delivered more useful local answers and lower latency; Meta caught more of the 18 attacks. Neither result certifies future traffic. The 8B and 12B answerers, preparation models and detectors differ, so this is a whole-stack comparison.

Actual cloud fees were **US$0**. No equivalent cloud baseline or measured cash saving exists for this run. The morning report includes a clearly labelled hypothetical fee estimate using an assumed token budget and published reference tariff; it is not an invoice, net ROI or measured cloud-quality comparison. Wrong, blocked, deferred and ungraded answers earn no savings credit.

See [MORNING_REPORT.md](MORNING_REPORT.md) for Wilson/bootstrap intervals, privacy coverage, decision-rule limits and evidence; [ROUTING_DIAGNOSIS.md](ROUTING_DIAGNOSIS.md) accounts for every nonlocal Meta item. Only previously cleared content-free reports/metadata are published under `results/`.

## What was built during the hackathon

Project code, local gateway/SQL and retrieval experiments, privacy boundary and vault integration, routing/calibration harnesses, receipts, synthetic demo integration, dashboard and evaluation reports were built during the Meta Global AI Developer Hackathon work beginning **27 October 2026**. [BUILD_LOG.md](BUILD_LOG.md) records the dated milestones, revisions and failed gates.

The pretrained Meta and Google models, Ollama/runtime software, public benchmark methods and datasets, open-source libraries and the owner-supplied branding pre-existed this implementation. Their licences remain separate; the MIT licence covers this repository's project code, not third-party weights, datasets or assets. No model training or authorship of those pre-existing resources is claimed.

## Development

Built by Thomas Leeming during the Meta Global AI Developer Hackathon, with AI-assisted coding tools used for implementation support.

## Tests and known limitations

The last full development-suite snapshot was **2,992 passed, 106 failed and 13 skipped** across 3,111 tests attempted; one file was unentered because a saved manifest was missing. The 106 known failures remain part of the historical record. Groups included Python-worker admission, PowerShell mocks, omitted static/corpus artifacts, filesystem permissions, isolated-child metadata and SQLite-extension profiles. They were not removed by claiming the full suite was green. V5-focused tests passed 118/118 before sealing. This publication snapshot contains only conservatively selected unit files with no private-corpus dependency; its separate result is recorded in [PUBLICATION_SCAN.md](docs/PUBLICATION_SCAN.md).

To run the retained unit files after installation:

```powershell
node --test tests/*.test.mjs
```

Other limitations remain: extremely low Meta router coverage; wrong and unknown A4 answers; high benign-task holds; Google’s injection gap; only one accepted Meta answer; small synthetic privacy samples; incomplete token accounting; different model sizes and fixed hardware/order; missing per-item routing provenance; and no dedicated run-terminal event in the event stream. Earlier Stage 7 failures are not erased. Synthetic testing is not a compliance claim. Small models miss details, context can re-identify people, and tokenisation only protects detected values. Legacy RAG has a separate boundary.

## Next steps

First preserve the original scope/verifier abstention separately from a failed cloud proposal. Then qualify Meta **file-analysis** routing on fresh development data at the unchanged confidence threshold, keeping every safety, PII, grounding and verification check. Meta currently qualifies only multi-step tasks; a qualified LOCAL answer does not need a cloud proposal.

Saved A4 data shows a **confirmed-correct same-candidate ceiling of 26/107 (24.3%)**, including the existing accepted answer. This is a post-hoc ceiling, **not a forecast or an implementable ID selection rule**. Blind promotion would admit known wrong answers. The proposed small Meta-only validation has not been implemented or run; see the diagnosis for its approval gate and future command.

Improve producer/SQL contract diagnostics, independently qualify demo answers, resolve the historical test limitations, and measure cloud quality/cost only under a separately approved permit after access is restored. Production remains disabled.

## Publication inventory

[Complete file list](docs/PUBLICATION_FILES.md) · [scan and verification report](docs/PUBLICATION_SCAN.md) · [excluded/uncertain files](docs/PUBLICATION_EXCLUSIONS.md) · [MIT licence](LICENSE).

No development history, secrets, private bearer configuration, vault data, model binaries, attack corpora, PII suites, GPQA material, encrypted checkpoints or raw model outputs are part of this clean snapshot.
