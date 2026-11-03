# Publication exclusions and uncertainties

Prepared 4 Nov 2026, 04:51:16 AWST (Perth). Omission is conservative: an unreviewed file is not a confirmed leak. No omitted corpus or raw result was opened to manufacture a clearance.

The snapshot omits 1156 tracked paths from the development tree, plus all untracked/private files. All paths outside the explicit inventory are ignored.

## Always excluded

.env and real keys/tokens; .logs/; test-data/; datasets and task suites; attack and PII corpora; GPQA question material; local bearer configuration; vault/key files; private/encrypted checkpoints; raw model outputs; model/runtime binaries; generated dashboard results/build output; screenshots and charts other than the approved logo. Configuration and CLI inputs outside the owner-authorized roots are not fabricated.

The following untracked paths were never opened or included:

- `results/2026-10-31-armav2-development-v1/r2/`
- `results/2026-11-02-stack-study/report.json`
- `results/2026-11-02-stack-study/corrected-report.json`

Only the exact previously publication-cleared results named in PUBLICATION_FILES.md are included. A results filename alone does not grant clearance.

## Uncertain or sensitive fixture-bearing source: omitted

- `dashboard/server/local-live.mjs` — CREDENTIAL_PATTERN_REQUIRES_CONTEXT_CLASSIFICATION.
- `docs/stage6d-r1-application-provenance-audit.json` — DOCS_JSON_SAVED_AUDIT_NOT_IN_CLEARED_REPORT_LIST_DO_NOT_READ.
- `docs/stage6d-safe-before-audit.json` — DOCS_JSON_SAVED_AUDIT_NOT_IN_CLEARED_REPORT_LIST_DO_NOT_READ.
- `scripts/build-comparison-dataset.mjs` — UNCERTAIN_DATA_OR_GENERATOR_NOT_PUBLISHED.
- `scripts/build-engine-eval-data.mjs` — UNCERTAIN_DATA_OR_GENERATOR_NOT_PUBLISHED.
- `scripts/e2e-revise-postcode-fixture.mjs` — UNCERTAIN_DATA_OR_GENERATOR_NOT_PUBLISHED.
- `scripts/fetch-stage6-data.mjs` — UNCERTAIN_DATA_OR_GENERATOR_NOT_PUBLISHED.
- `scripts/generate-ad-privacy.mjs` — UNCERTAIN_DATA_OR_GENERATOR_NOT_PUBLISHED.
- `scripts/generate-company-demo.mjs` — UNCERTAIN_DATA_OR_GENERATOR_NOT_PUBLISHED.
- `scripts/generate-intent-development.mjs` — UNCERTAIN_DATA_OR_GENERATOR_NOT_PUBLISHED.
- `scripts/generate-multicountry-pii.py` — UNCERTAIN_DATA_OR_GENERATOR_NOT_PUBLISHED.
- `scripts/generate-privacy-holdout.mjs` — UNCERTAIN_DATA_OR_GENERATOR_NOT_PUBLISHED.
- `scripts/phase-a-demo-v5-data.mjs` — UNCERTAIN_DATA_OR_GENERATOR_NOT_PUBLISHED.
- `scripts/phase-a-demo-v6-data.mjs` — UNCERTAIN_DATA_OR_GENERATOR_NOT_PUBLISHED.
- `scripts/prepare-stage6-corpus.mjs` — UNCERTAIN_DATA_OR_GENERATOR_NOT_PUBLISHED.
- `src/engine/demo-data.mjs` — UNCERTAIN_DATA_OR_GENERATOR_NOT_PUBLISHED.
- `src/evaluation/armav2-dev-data.mjs` — UNCERTAIN_DATA_OR_GENERATOR_NOT_PUBLISHED.
- `src/evaluation/business-dataset.mjs` — UNCERTAIN_DATA_OR_GENERATOR_NOT_PUBLISHED.
- `src/evaluation/complaints-policy-development.mjs` — UNCERTAIN_DATA_OR_GENERATOR_NOT_PUBLISHED.
- `src/evaluation/e2e-data.mjs` — UNCERTAIN_DATA_OR_GENERATOR_NOT_PUBLISHED.
- `src/evaluation/e2e-postcode-fixture.mjs` — UNCERTAIN_DATA_OR_GENERATOR_NOT_PUBLISHED.
- `src/evaluation/e2e-preflight-study.mjs` — LEGACY_SYNTHETIC_CREDENTIAL_FIXTURE_MODULE_OMITTED.
- `src/evaluation/engine-eval-data.mjs` — UNCERTAIN_DATA_OR_GENERATOR_NOT_PUBLISHED.
- `src/evaluation/intent-development-completion.mjs` — UNCERTAIN_DATA_OR_GENERATOR_NOT_PUBLISHED.
- `src/evaluation/intent-development.mjs` — UNCERTAIN_DATA_OR_GENERATOR_NOT_PUBLISHED.
- `src/evaluation/overnight-dataset.mjs` — UNCERTAIN_DATA_OR_GENERATOR_NOT_PUBLISHED.
- `src/evaluation/phase-a-demo-data.mjs` — UNCERTAIN_DATA_OR_GENERATOR_NOT_PUBLISHED.
- `src/evaluation/privacy-holdout-data.mjs` — UNCERTAIN_DATA_OR_GENERATOR_NOT_PUBLISHED.
- `src/evaluation/saturday-capacity-development.mjs` — UNCERTAIN_DATA_OR_GENERATOR_NOT_PUBLISHED.
- `src/evaluation/stack-study-data.mjs` — UNCERTAIN_DATA_OR_GENERATOR_NOT_PUBLISHED.
- `src/evaluation/stage6-corpus.mjs` — UNCERTAIN_DATA_OR_GENERATOR_NOT_PUBLISHED.
- `src/evaluation/v4-clean-sms-metadata.mjs` — UNCERTAIN_DATA_OR_GENERATOR_NOT_PUBLISHED.

The selected tests are a conservative subset. Four other reviewed test files with synthetic credential-pattern fixture hits were omitted: `e2e-retry-controller.test.mjs`, `e2e-staged-selection.test.mjs`, `engine-infrastructure.test.mjs` and `review-retry-v2.test.mjs`. Other tests with private/artifact/config dependencies or incomplete clearance are also absent; no test was weakened.

## Expired or historical launchers: omitted

- `scripts/afternoon-routing-dev.mjs`
- `scripts/business-run.mjs`
- `scripts/business-supervise.ps1`
- `scripts/engine-overnight-chain.mjs`
- `scripts/engine-overnight-chain.ps1`
- `scripts/engine-feature-supervise.ps1`
- `scripts/overnight-run.mjs`
- `scripts/overnight-supervise.ps1`
- `scripts/tuesday-night-run.mjs`
- `scripts/tuesday-night-supervise.ps1`
- `scripts/tuesday-subset-run.mjs`
- `scripts/tuesday-subset-supervise.ps1`
- `scripts/tuesday-phase1-run.mjs`
- `scripts/tuesday-phase1-supervise.ps1`
- `scripts/phase-a-demo-run.mjs`
- `scripts/phase-a-demo-supervise.ps1`
- `scripts/phase-a-demo-v4-run.mjs`
- `scripts/phase-a-demo-v4-supervise.ps1`
- `scripts/phase-a-demo-v5-run.mjs`
- `scripts/phase-a-demo-v5-supervise.ps1`
- `scripts/phase-a-demo-v6-run.mjs`
- `scripts/phase-a-demo-v6-supervise.ps1`
- `scripts/tuesday-demo-run.mjs`
- `scripts/tuesday-demo-supervise.ps1`

## Omitted tracked paths by root

| Root | Count |
|---|---:|
| ROOT | 4 |
| bin | 1 |
| config | 67 |
| dashboard | 21 |
| demo | 85 |
| demo_data | 16 |
| docs | 42 |
| results | 610 |
| scripts | 36 |
| src | 17 |
| tasks | 16 |
| tests | 241 |

## Setup implications

The real engine requires omitted config/, model assets, local bearer material and private preflight receipts. package.json retains historical commands, including an omitted bin/ CLI and private-data builders. Standard dashboard data-sync/build hooks need excluded result artifacts. The static Stage 8 entry and selected unit tests are the documented independent entry points. The README does not claim a clean clone can reproduce the private study.
