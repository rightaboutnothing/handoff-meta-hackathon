<p align="center">
  <img src="docs/brand/handoff-approved-reference.png" alt="Handoff" width="250" />
</p>

# Handoff

**Send the question, never the data.**

## For judges: summary

Handoff is a local-first Windows app that lets a small business use AI on its private files without sending them away. You attach a file, local Llama analyses it behind Llama Guard 3, Prompt Guard 2 and PII checks, and only masked text can ever reach Muse Spark.

I started multi-model, trying several models and routing approaches, then ran a pre-registered local head-to-head of the Meta stack against the Google stack on synthetic data. In the sealed overnight run Meta blocked 18 of 18 prompt-injection attacks and Google blocked 0 of 18, and since injection hidden in business files is the core threat for this product, I built the app on Meta only.

One honest caveat: the formal study verdict was inconclusive on accuracy and savings because Google kept more tasks local, so I claim Meta as the stronger guard, not proven better overall.

Start at [Desktop app](#desktop-app), watch the [demo video](#demo-video), and see the numbers in [Final night-run results](#final-night-run-results).

Handoff is a local-first private AI gateway for business files. Local models write bounded SQL, compute tables on the device, check answers against the evidence, and prepare only checked, anonymised proposals when a cloud handoff is needed. Personal values stay in a local vault and are restored locally. The goal is useful answers over company data with fewer cloud calls and an auditable boundary.

This is a research prototype. Production dispatch is disabled. The final study made **zero cloud calls**, and neither stack has established production readiness or a compliance guarantee.

This branch is a **clean publication snapshot** of development commit `407f27b`. The full development history is kept privately. Private datasets, runtime configuration, model weights, vaults, checkpoints, credentials and unreviewed results are deliberately absent. The branch has one root commit and no development-history parents.

## Demo video

Demo video: https://youtu.be/j65dCtI1KdI

## Desktop app

The Handoff desktop app (Windows), with a self-installing setup, lives in
`app/` in this repository. Source, installer source, tests and the
synthetic demo spreadsheet are all committed there.

## Run it (desktop app): manual install

The manual source install below is the primary, fully supported path.
Follow these steps on Windows from a fresh clone:

```powershell
git clone https://github.com/rightaboutnothing/handoff-meta-hackathon
cd handoff-meta-hackathon\app
```

All commands below run from the `app/` folder of the clone.

Prerequisites, all from official sources. This is everything the app's
First-run setup checks, in the same words:

- Windows 10/11 with the WebView2 runtime (already in Windows):
  `https://go.microsoft.com/fwlink/p/?LinkId=2124703`
- Node.js 24+ x64: `https://nodejs.org/en/download`
- Python 3.12+ x64: `https://www.python.org/downloads/` (tick "Add to
  PATH" during install). Setup accepts any Python >= 3.12, comparing
  major and minor versions as numbers, and prefers the py launcher's
  newest 3.12+ install. The WindowsApps alias is ignored, a HANDOFF_PYTHON
  environment variable overrides everything, Check again always
  re-detects (nothing is cached), and the same interpreter runs the
  package install and Prompt Guard.
- Ollama: `https://ollama.com/download`, with these pulls (about
  11.5 GB of models in total; skip any row already present):

```powershell
ollama pull llama3.1:8b            # Local answers, 4.9 GB, Llama 3.1 Community Licence
ollama pull llama-guard3:8b        # Safety screening, 4.9 GB, Llama 3.1 Community Licence
ollama pull nomic-embed-text:v1.5  # Retrieval embeddings, 274 MB, Apache 2.0
```

- Python packages for Prompt Guard (`torch`, `transformers`,
  `safetensors`, about 2 GB): Setup installs them with one pip run
  using the detected Python, or run the same install yourself:

```powershell
py -3.12 -m pip install --upgrade torch transformers safetensors huggingface_hub
```

- Meta Llama Prompt Guard 2 (gated Hugging Face repos: accept the
  licence on each page and create a read-only token, entered in Setup
  and stored only on the PC, never in the repo):
  `https://huggingface.co/meta-llama/Llama-Prompt-Guard-2-86M`
  (injection screening, primary, about 1.2 GB) and
  `https://huggingface.co/meta-llama/Llama-Prompt-Guard-2-22M`
  (comparison, about 300 MB), shown in Setup as "Gated Hugging Face
  repo".
- Meta Model API key for the optional Muse Spark cloud handoff (see
  below): entered in Settings by an Admin; cloud stays off by default.

Troubleshooting: if Python shows Missing, install it with PATH ticked,
restart Handoff and click Check again.

Run the app test suites (offline). Build-artifact checks (dist/,
packaged-exe checks) report as skipped until you build below; every
source check passes:

```powershell
node --test tests/*.test.mjs
$msbuild = & "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe" -latest -requires Microsoft.Component.MSBuild -find 'MSBuild\**\Bin\MSBuild.exe' | Select-Object -First 1
& $msbuild setup/tests/SetupTests.csproj /p:Configuration=Release
.\setup\tests\bin\Release\SetupTests.exe
```

Start the web UI locally (live local engine; needs the models above):

```powershell
python -m http.server 8099
```

Then open `http://127.0.0.1:8099/index.html` in a browser.

Headless engine check against your Ollama models (no cloud call):

```powershell
node tools/live-run.mjs --help
```

Build the desktop exe and start it:

```powershell
Copy-Item setup/app.manifest.txt setup/app.manifest
```

`setup/app.manifest` ships as `app.manifest.txt` because the publication
scanner has no `.manifest` type; the content is byte-identical, and the
copy above restores the name MSBuild expects. Then place the WebView2 SDK
binaries in `host/lib` (git-excluded): install the
`Microsoft.Web.WebView2` NuGet package and copy its `runtimes` loader plus
the managed assemblies there. Then:

```powershell
python tools/build-dist.py
.\dist\Handoff.exe
```

Cloud step key (Muse Spark, optional, stays OFF by default): open
Settings > Cloud model as an Admin, paste the Meta Model API key into
the masked input and press Save (Clear removes it). The key is stored
in `%LOCALAPPDATA%\Handoff\handoff-config.json`, the same local file
the engine reads, shown back only as `Key saved ••••last4`,
and Test connection makes one fixed one-word probe call and shows
Connected or the exact error. Manual fallback: set the `MODEL_API_KEY`
environment variable before launching the app. (`app/.env`, copied from
`app/.env.example`, records the same variable name; never commit it.)
The final study made zero cloud calls.

## Optional beta installer

`HandoffSetup.exe` is attached to the v0.1.0-beta GitHub Release (https://github.com/rightaboutnothing/handoff-meta-hackathon/releases) as an optional beta installer. The manual install above is the primary path. It is not committed to git.

Known issues: "The installer can sit on the Installing screen for several
minutes while it downloads missing prerequisites (Ollama is about 1GB)
and shows no detailed progress; on the Components page the scroll
position can reset. If it stalls, use the manual install above."

## Built during the event

Everything under `app/` was built during the hackathon; the front end was
built with Muse Spark. The app calls Muse Spark through the Meta Model
API for the cloud step, and local Meta open-weights models (Llama 3.1 8B,
Llama Guard 3, Prompt Guard) for the private step.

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

Provider-key entries in `.env.example` are empty. Keep any real credentials in the ignored `.env` file. No Meta API key is needed for the static demo or the selected unit tests. The final study made no cloud calls; do not use the historical API diagnostic scripts as a setup step. Keep cloud budgets unset or zero and production dispatch disabled.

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
| Llama Guard 3 8B | Harmful-content screening |
| Prompt Guard 2 86M | Injection screening, locked threshold 0.5 |

The Google comparison stack uses Gemma 3 12B, Gemma 3 4B and ShieldGemma 2B. It has no native injection detector in this measured configuration. Prompt Guard 22M was an earlier comparison, not the final primary detector. Muse Spark 1.3 is the server-side Meta cloud target; it was not called in the final night run. Earlier retrieval work used local Ollama embeddings and a file-backed vector store; it is separate from the final SQL-engine measurement. The research preparation role used Llama 3.2 3B; the desktop app does not need it.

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

**Registered verdict: Inconclusive; retain both research stacks.** The original 150-item whole-stack retirement rule does not apply to this reduced engine frame. Google delivered more useful local answers and lower latency; Meta caught more of the 18 attacks. Neither result certifies future traffic. The 8B and 12B answerers, preparation models and detectors differ, so this is a whole-stack comparison. Product decision after the study: because Meta caught every attack and Google caught none, the desktop app is built on the Meta stack only; the Google stack remains in this repo as research.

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
