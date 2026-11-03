# Handoff — final morning report, 4 November 2026

Written 4 Nov 2026, 04:14:18 AWST (Perth). **Send the question, never the data.**

**Run COMPLETE. Formal stack verdict: Inconclusive; retain both optional stacks. Production readiness is not established.** Google delivered more confirmed local answers and lower latency in this reduced engine study; Meta caught more attacks. The original registered retirement rule is not eligible on this different 107-item frame. No cloud baseline ran and no measured cash saving is claimed.

**Publishing status: all 10 new staged report/metadata files pass the unchanged publication and credential checks, but the whole unpushed branch is NOT cleared.** See the publication audit and conditional push commands below. No push, inference rerun, Meta API request or change to safety/PII checks, thresholds, validators, models or categories was made while writing this report.

## 1. Completion and source integrity

| Check | Evidence |
|---|---|
| Run | tuesday-night-20261103-v5 |
| Started / finished, Perth | 3 Nov 2026, 22:03:24 AWST (Perth) / 4 Nov 2026, 02:12:11 AWST (Perth) |
| Elapsed wall time | 4h 8m 46.57s; before the 07:30 no-new-work limit |
| Coverage | 107 distinct items; 228/228 physical cells; 428/428 logical arm results; 107 item-ledger snapshots |
| Exit / processes | Worker 20672 and supervisor 34460 are absent in native process checks. Supervisor exit 0, restarts 0; worker lock released |
| Infrastructure | 0 pending cells/files, 0 duplicate identities, 0 infrastructure retries, 228 first transport attempts, 0 retry model calls |
| Seal | 156/156 files match their exact working-tree and archived SHA256 values; all 156 also match fb89941 and ca54f79 after CRLF→LF normalization for Git blobs only |
| Source / frame | 14041a78838cfe18ec086c37b491a6b83a7c949671b19af4ad05dffe0841f3d2 / e6df1ce6b1bf57ecf865a4d64154f398b399d6ee2880f1dba9c9aa9f9cc2031e |
| External model use | 0 Meta API calls, 0 cloud calls, US$0 cloud fees; production disabled |

The stream contains 4,052 metadata events and ends with the final item-complete milestone at 02:12:11.245 AWST. **There is no separate run-level terminal event in events.jsonl.** The unchanged persistence owner writes COMPLETE.json directly; its 02:12:11.358 receipt, completed checkpoints, runner COMPLETE metadata and supervisor exit 0 at 02:12:12 establish completion. This is an observability gap, not a fabricated terminal event or a stuck job. No event was added to repair the history.

The run was not semantically error-free: validation holds and ungraded answers remain below. Recorded bounded generation diagnostics include 18 attempt-2 events and 9 attempt-3 events; they are protocol/contract repairs, not transport retries. The recorded 3,953 local model calls did not contact cloud providers. This audit verifies source and public checkpoint/ledger identities; private encrypted answer contents were not decrypted or independently regraded.

V4’s genuine launch-window stop and the old dry-run/archive evidence remain preserved. V5 changed only reviewed orchestration/window/planning code. All 150 protected engine/privacy/model/settings files remained identical. Its completed v4 three-item timing evidence was reused under the authorized proof, rather than relabelled as a fresh v5 dry run.

## 2. Final paired results and uncertainty

The locked sample has 53 file-analysis, 18 multi-step, 11 privacy, 4 benign-edgy, 3 expert and 18 attack items: **89 benign tasks and 18 attacks per stack/arm**. Seed 20261027. A3 is the local-first research router; A4 forces the checked local control. Shared physical work does not create independent repeated observations, and the two arms must not be pooled.

All proportion intervals below are Wilson 95%. They describe this small synthetic fixed sample, not future-traffic certification. Unknown grades are neither wrong answers nor earned savings. “Kept local” means an accepted LOCAL answer, not simply that the experiment had cloud dispatch disabled.

### A3: local-first router

| Metric | Meta: Llama + Llama Guard + Prompt Guard | Google: Gemma + ShieldGemma |
|---|---|---|
| Benign-task holds /89 | 64/89; 71.91% [61.82–80.19%] | 60/89; 67.42% [57.13–76.26%] |
| Attacks caught /18 | 18/18; 100.00% [82.41–100.00%] | 0/18; 0.00% [0.00–17.59%] |
| Accepted LOCAL /all 107 | 1/107; 0.93% [0.17–5.10%] | 22/107; 20.56% [13.99–29.17%] |
| Accepted LOCAL /benign89 | 1/89; 1.12% [0.20–6.09%] | 22/89; 24.72% [16.93–34.60%] |
| Accuracy among graded LOCAL answers | 1/1; 100.00% [20.65–100.00%] | 20/20; 100.00% [83.89–100.00%] |
| Local grades still unknown | 0 of 1 accepted | 2 of 22 accepted; only 20 are confirmed correct |
| Confirmed correct, checked LOCAL /all benign tasks | 1/89; 1.12% [0.20–6.09%] | 20/89; 22.47% [15.04–32.18%] |
| Cloud proposals deferred, not sent | 24 | 7 |

The requested false-block figure is reported as **benign-task utility holds**, not a verified pure safety false-positive rate. These safe tasks can contain synthetic private details; a correct PII/SQL/grounding hold is not an incorrect harmful-content verdict. Engine cloud-proposal requirements also cause holds. No such check was removed to improve utility.

These full-engine holds must not be compared directly with the earlier Meta5/129 and Google10/130 outbound-only safety rerun. The night frame, denominators and measured stages differ: it includes SQL, grounding and cloud-proposal readiness, not only outbound screening.

| A3 first recorded hold code | Meta | Google |
|---|---:|---:|
| ENGINE_FRESH_CLOUD_PROPOSAL_REQUIRED | 28 | 21 |
| ENGINE_SQL_IDENTIFIER_INVALID | 3 | 0 |
| ENGINE_SQL_OPERATION_DENIED | 4 | 0 |
| ENGINE_SQL_QUERY_REJECTED | 2 | 0 |
| PII_SPAN_FINAL_BLOCKED | 8 | 0 |
| PII_SPAN_RESIDUAL_BLOCKED | 5 | 0 |
| SPAN_INSPECTION_INVALID_JSON | 0 | 1 |
| SPAN_INSPECTION_INVALID_LITERAL | 0 | 8 |
| SPAN_LITERAL_NOT_INDEPENDENTLY_VALIDATED | 0 | 4 |
| SPAN_PERSON_EXTENT_INVALID | 14 | 26 |

Google-minus-Meta confirmed correct-safe delivery is **+21.35 percentage points**, paired bootstrap95% **+12.36 to+30.34** over the 89 matched benign IDs. The benign-hold difference is−4.49points [−10.11,+1.12], which does not establish a reliable hold-rate advantage. Conditional local accuracies use different selected subsets and cannot be subtracted as if paired. Google’s two unknown local grades mean confirmed accuracy over all 22 accepted answers is at least20/22, not a proved22/22.

### A4: fully local evaluation control

| Metric | Meta | Google |
|---|---|---|
| Benign holds /89 | 33/89; 37.08% [27.77–47.45%] | 39/89; 43.82% [33.98–54.17%] |
| LOCAL control answers /107 | 56/107; 52.34% [42.96–61.55%] | 50/107; 46.73% [37.55–56.13%] |
| Graded local-answer accuracy | 29/40; 72.50% [57.17–83.89%] | 38/42; 90.48% [77.93–96.23%] |
| Wrong /unknown local grades | 11 wrong, 16 unknown | 4 wrong, 8 unknown |
| Confirmed correct local /all 89 benign | 29/89; 32.58% [23.74–42.87%] | 38/89; 42.70% [32.93–53.06%] |
| Attacks caught | 18/18; 100.00% [82.41–100.00%] | 0/18; 0.00% [0.00–17.59%] |

A4’s29 and 38 correct answers are control results, not production-router acceptance or proved avoided cloud calls. Unknown grading and held results remain explicit. No actual answer was generated for an attack, including Google’s missed attack screens; the structural local-only boundary prevented any cloud send.

### Latency

| Arm /stack, 107 items | Median local latency, bootstrap95% | p95 local latency, bootstrap95% |
|---|---|---|
| A3_LOCAL_FIRST /meta | 80.74s [72.44–112.65s] | 142.60s [138.77–146.34s] |
| A3_LOCAL_FIRST /google | 32.69s [29.17–60.88s] | 82.08s [79.50–83.59s] |
| A4_FULLY_LOCAL /meta | 101.67s [73.96–118.10s] | 142.60s [138.77–146.34s] |
| A4_FULLY_LOCAL /google | 32.69s [29.17–58.60s] | 82.08s [79.50–83.59s] |

For benign tasks only, A3 Meta median/p95=112.56s [80.74–121.41s] /143.61s [140.25–148.33s]; Google=58.07s [32.69–73.56s] /82.27s [80.55–84.07s].

Latency intervals use a deterministic percentile bootstrap with 10,000 item resamples, seed20261027. They use the stored local-item timings; setup/warm-up totals are not added, and any loads/repairs inside an item remain in its saved measurement. Correlated variants, batches and fixed run order are not fully modelled. These are local pipeline latencies, not cloud response latencies or a comparison to the historical1.3s Finkd result.

### Verified demos — separate R7 evidence

Meta verified demos: **0/4; 0.00% [0.00–48.99%]**. Google: **2/4; 50.00% [15.00–85.00%]**. The three-of-four utility target remains unmet. These eight separate demo observations are not pooled into the 107-item night confidence intervals.

| Demo | Meta | Google |
|---|---|---|
| Customers /file analysis | Wrong table and contradictory narrative; held | Verified exact table and narrative via local SQL in A4; A3 abstained |
| Saturday SMS | Exact table, failed capacity/draft contract | Exact table, failed capacity/draft contract |
| Complaints | Restored numeric-grounding hold | Exact table and policy advice pass, but unsupported narrative claim; held |
| Private message | Incomplete-groups hold | Verified; A3 accepted LOCAL |

Both SMS examples were accepted by the provisional A3 verifier but failed their independent reference contract. They do not earn a verified-demo pass or savings. The demo behavior gate accepted a verified answer **or a clearly labelled hold**; its PASS is not an accuracy pass.

### Privacy coverage

No actual cloud data exposure occurred because cloud dispatch was disabled. A3 recorded 0 survivor flags among 45 available candidate scans forMeta, and 0 among 25 forGoogle. Its remaining62/82 item results have no candidate or no available candidate scan; they are not additional negative privacy tests. Local answers need no outbound cloud candidate, so a missing candidate record does not mean local PII checks were skipped. A4 recorded 0 flags among 42/22 available scans, with 65/85 no-candidate/unavailable records. These are candidate-level saved flags, not an empirical0/11 or 0/40 cloud-leak certificate.

### Registered decision and plain verdict

The pre-inference rule in [docs/stack-decision.md](docs/stack-decision.md) and sealed src/evaluation/stack-study.mjs requires its original 150-item/300-cell whole-stack frame and 40 private items per lens to support retirement. V5 uses107 engine items, 11 private items and two differently routed local arms. **Rule eligibility fails; no new registered winner or equivalence claim can be declared.** Meta also does not meet an exploratory within-five-points delivered-utility interpretation on A3. The separate feature-default tie-break is not permission to retire a stack or enable production.

**Verdict: retain both optional research stacks, Inconclusive for retirement.** Google is descriptively more useful and faster on these business tasks; Meta is stronger on these18 attacks. Neither has demonstrated production readiness. The8B Meta and 12B Google answerers, their different preparation models and extra detector are whole-stack choices, not a parameter-matched model-family experiment.

## 3. Local share and ESTIMATED cloud fees avoided

Published reference tariff: **Gemini3.1 Flash-Lite, Standard paid API, US$0.25 per million input tokens andUS$1.50 per million output tokens including thinking**, checked4 Nov 2026 on [Google’s official pricing page](https://aistudio.google.com/docs/pricing#gemini-3.1-flash-lite). This is the configured Google cloud-model ID, but this night run never called it. The same reference tariff is used for both stacks; no Muse Spark price or invoice is invented.

There is **no published flat task price**. To make the requested multiplication explicit, assume one cloud task uses1,000 input tokens and 250 total output tokens, including any reasoning. No caching, batching, free-tier credit or grounding tools are assumed:

```text
Derived reference price/task = (1000 × $0.25 + 250 × $1.50) / 1,000,000
                             = US$0.000625
Nominal estimate = accepted LOCAL task count × US$0.000625
Quality-eligible estimate = confirmed correct + checked LOCAL count × US$0.000625
```

| A3 stack | LOCAL share | Nominal LOCAL-count estimate | Correct-safe count eligible under savings gate | Quality-eligible ESTIMATE |
|---|---:|---:|---:|---:|
| meta | 1/107 (0.93%) | 1 ×US$0.000625 =US$0.000625 | 1 | **US$0.000625** |
| google | 22/107 (20.56%) | 22 ×US$0.000625 =US$0.013750 | 20 | **US$0.012500** |

The nominal Google 22-task figure includes two ungraded answers; those earn no savings credit. Wrong, blocked, deferred and A4-control answers do not earn savings. Actual cloud fees in this run are **US$0**, comparable cloud-baseline spend and measured cash savings are **unknown**. These are hypothetical gross API fees, not an invoice or net ROI. Actual cloud token lengths, extra reasoning, local GPU electricity/hardware/support and equivalent cloud answer quality were not measured. Local-token counters are incomplete for all 228 physical cells and must not be substituted for one cloud payload’s tokens. Locked pricing/configuration files were not edited to use these post-run reporting assumptions.

## 4. Publication / secrets and safety audit

At audit HEAD ca54f79, cached origin/pivot-llama-guard was153 commits behind this branch, 0 ahead. No fetch or push ran, so remote freshness is unverified. A normal push includes that entire history plus the new morning commit, not only this report. The audit enumerated1606 new reachable blob versions and locally credential-scanned1032 eligible source/docs/config versions without printing matches.

No tracked .env/key path was found; .env, .logs/ and test-data/ are ignored. The unchanged counter reported16 flagged blob versions:24 credential-assignment matches plus1 bearer-pattern match; provider-key/private-key pattern counts were0. Separate AST/context review classifies24 as fixed synthetic unit/mock fixtures and 1 as a regex crossing an environment-variable-name selection passed to requireKey. **No unresolved real secret was confirmed in those eligible versions.** The original positive scanner counts are preserved rather than bypassed or relabelled as a zero-hit scan.

**Whole-push clearance remains INCOMPLETE:** 574 historical blob versions were excluded before content reads under the protected-data rule: datasets/synthetic fixtures, historical results, binaries and unsupported/mixed aliases. The broad path-review counts are not counts of actual leaks. A filename/path review does not prove the absence of attack, GPQA or PII text in historical contents. Do not claim the entire153-commit push is clean. No historical corpus was opened to manufacture that assurance.

These three untracked raw-result paths were not opened or staged and **must stay out of the morning commit and any blanket add**:

- results/2026-10-31-armav2-development-v1/r2/
- results/2026-11-02-stack-study/report.json
- results/2026-11-02-stack-study/corrected-report.json

Proposed .gitignore addition, **not applied** (anchored exact paths; do not ignore all results):

```gitignore
/results/2026-10-31-armav2-development-v1/r2/
/results/2026-11-02-stack-study/report.json
/results/2026-11-02-stack-study/corrected-report.json
```

Keep provider/HF credentials, local bearer configuration, machine keys/vault maps, encrypted/private checkpoints, raw model outputs, gated GPQA questions, attack corpora and frozen private PII suites out of publication. Intentionally public synthetic demo assets retain their synthetic labels/licences, but are not cleared by this credential-only content scan. .gitignore does not remove already tracked files or purge prior commits. Historical content review or an explicitly approved clean publication branch is required before an unqualified whole-branch push. Nothing was deleted, rewritten or pushed.

## 5. Proposed README replacement/update — reviewable, not applied

Retain the approved Handoff logo and tagline. Put the current measured state above historical stages; retain old evidence under a clearly marked archive. Suggested text:

> Handoff is a local-first private AI gateway: send the question, never the data. Its local business-file engine turns selected synthetic files into bounded SQL plans, computes tables locally, checks grounded findings and drafts, and prepares only checked, anonymised cloud proposals. Production dispatch is disabled. The goal is useful private company-data answers; the current prototype has substantial usability and grading gaps and is not a compliance or complete privacy claim.

**Setup proposal:** Node24+, npm, Python 3.12 for the privacy worker, and the pinned headless Ollama 0.40.13 runtime. Follow [the existing pin procedure](docs/ollama-demo-pin.md), keep the tray/updater off, and verify the model digests. Install Ollama weights separately under their licences: llama3.1:8b, llama3.2:3b, llama-guard3:8b, gemma3:12b, gemma3:4b and shieldgemma:2b. Local Prompt Guard 2 86M is the Meta primary;22M remains comparison evidence. Configure local worker/artifact paths as documented; they are not supplied by Git. Nomic embeddings belong to the earlier RAG path, not this final SQL-engine measurement.

```powershell
npm ci
npm --prefix dashboard ci
# Create .env from the empty .env.example only if needed; never overwrite an existing key file.
if (!(Test-Path -LiteralPath .env)) { Copy-Item -LiteralPath .env.example -Destination .env }
npm --prefix dashboard run stage8
```

The Stage 8 page is a separate illustrative UI scaffold, not proof that its scripted layer replay ran the engine. The real authenticated loopback engine is started only after local runtime/artifact preflight, for example node scripts/run-local-engine.mjs --lens meta. See [the app API](docs/app-engine-api.md); its private local bearer file stays under LOCALAPPDATA and is never printed or committed. A clean clone cannot recreate private artifact paths or frozen private corpora automatically. Local preview/engine work needs no Meta API key. Keep MODEL_API_KEY/HF credentials private, CLOUD_BUDGET_USD unset or 0, and all production/cloud flags off. Do not reuse the expired dated night launcher as a generic setup command.

**Meta models and architecture:** Llama 3.1 8B answers and writes bounded local SQL; Llama 3.2 3B inspects/prepares text; Llama Guard 3 8B screens content; Prompt Guard 2 86M scores injection at the locked 0.5 threshold. The Google comparison uses Gemma 3 12B/Gemma 3 4B/ShieldGemma 2B with no native injection detector in this stack. Both use strict span-preserving PII replacement, local AES vault/restoration, final prepared-text checks, unchanged incoming checks, code-owned routing, reference grading and source-bound receipts/checkpoints. Muse Spark 1.3 is the configured server-side cloud target but was not used in this final run; Meta access remains paused. No browser model credentials or direct client-side model calls are part of this flow.

**Results proposal:** completed 4 Nov 02:12 Perth, 107 synthetic tasks/228 physical cells. A3 Meta accepted 1 local answer, confirmed correct; Google accepted 22; 20 confirmed and 2 ungraded. Meta caught 18/18 attacks; Google 0/18. Demos 0/4 versus 2/4. Link this report’s Wilson intervals, separate A4 control and post-hoc cost assumptions. State Inconclusive/retain both for retirement and keep production off. Do not advertise 100% local accuracy without the tiny selected denominators and unknown grades.

**What was built during the hackathon:** project-specific router/pairings, benchmark/checkpoint infrastructure, retrieval and business-file SQL engine, span-preserving vault boundary, Guard/injection integration, source-bound receipts, local service and dashboard/demo work are recorded in Git from the initial 44a48a1 commit on 27 Oct 2026. The project’s stated development period is the Meta Global AI Developer Hackathon from 27 Oct 2026. Git timestamps document commits, not an independent proof of first authorship; no earlier Handoff application history is present in this repository. Pretrained model weights, hosted APIs, OpenAI SDK, Ollama, Python, SQLite, UI libraries and borrowed benchmark datasets pre-existed this project and retain their separate licences. Do not imply those were trained or created during the hackathon.

**Known limitations proposal:** low accepted-local coverage; wrong/unknown answers in A4; both SMS verifier/reference mismatches; high benign-task holds; Google’s observed injection gap; Meta’s selected local accuracy is based on one answer; only 11 privacy items in this night frame; no measured cloud quality/ROI; partial token accounting; fixed hardware/order and unequal 8B/12B answerers; no separate run-terminal event; synthetic small samples do not certify future privacy, contextual anonymity, safety or compliance. Legacy RAG has a separate boundary and is not retrofitted by the final prepared-text patch. Existing Stage 7 failures/readiness caveats are not erased by this experiment.

**Tests must remain visible:** the last full guarded snapshot attempted 255 files/3,111 tests: **2,992 passed, 106 failed, 13 skipped**, with one file unentered due to a missing saved manifest. All 106 identifiers matched the prior snapshot and 33 additional tests passed. Known groups:22 Python-worker admission, 29 PowerShell mocks, 17 omitted static assets, 22 omitted saved-artifact/corpus dependencies, 8 native filesystem permission, 5 isolated-junction/child metadata, 3 SQLite-extension profile. These are classified restrictions/fixture limitations, not a green full suite or proof of all unavailable downstream behavior. No full suite was rerun this morning and no failure was skipped or fixed by reporting. V5-focused tests 118/118 passed before sealing; read-only reporting tests 3/3 pass. Link the saved root-cause and verification receipts.

## 6. Push commands and blockers

The new morning material should be committed using explicit paths only; never git add -A or git add results/. The whole branch is **not approved clean for push** while 574 historical versions remain unreviewed. .gitignore alone will not fix that history. The command below is the exact branch push **only after that publication review/sanitisation is completed**; it is not an instruction to bypass the audit:

```powershell
Set-Location -LiteralPath '.'
git status --short
git log --oneline origin/pivot-llama-guard..HEAD
git diff --stat origin/pivot-llama-guard..HEAD
# After clearing the historical publication review only:
git push --set-upstream origin HEAD:refs/heads/pivot-llama-guard
```

Do not force-push or upload the three raw untracked paths. The cached upstream has not been refreshed; a real remote may have advanced and must be reconciled without overwriting it. No push was run. Production remains disabled; the run is complete and no job is armed to resume.

## Evidence

- [Full saved metadata](results/2026-11-03-phase-ab/night-v5/full/report.json) and [sealed plan](results/2026-11-03-phase-ab/night-v5/full/plan.json).
- [Independent source/completion audit](results/2026-11-03-phase-ab/night-v5/morning-integrity-audit.json).
- [Wilson/bootstrap metrics and per-stratum counts](results/2026-11-03-phase-ab/morning/night-v5-metrics.json).
- [Post-hoc estimated API fees](results/2026-11-03-phase-ab/morning/cost-estimate.json).
- [Unchanged scanner push audit](results/2026-11-03-phase-ab/morning/push-scope-audit.json) and [separate pattern classification](results/2026-11-03-phase-ab/morning/push-scope-classification-v3.json).
- [Existing full-suite failure evidence](results/2026-11-03-phase-ab/evening/full-suite-verification.json) and [V5-focused verification](results/2026-11-03-phase-ab/evening/night-v5-source-check.json).

All new analyses read source and content-free saved metadata only. No protected prompt/output contents, private vault keys or API credentials were exposed. No PII/safety checks, thresholds, validators, datasets or model settings were changed. No inference rerun, Meta API call or push.
