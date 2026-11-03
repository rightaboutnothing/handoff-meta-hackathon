# Google Run A preparation

Send the question, never the data.

Run A compares three paired Google-only arms on the same future manifest:

| Arm | Behaviour |
|---|---|
| A1 raw Google | Original safe question; mandatory outbound checks still apply. PII-blocked and adversarial items are local exposure counterfactuals, never cloud answer-quality observations. |
| A2 Handoff cloud-only | Original screening, span-preserving PII substitution, fresh outbound Guard/PII check, Gemini, the shared live inbound owner, local application. No local answer generation. |
| A3 local-first | Original screening, local Gemma answer and separate confidence check, citation/source/truncation validation and output safety; LOCAL if independently calibrated acceptance passes, otherwise the same Handoff boundary and Gemini path. BLOCK overrides confidence. |

The current preparation is **UNARMED and unlaunchable**. A fixed, content-free 50-item evaluation manifest is prepared: 150 paired arm cells, one repeat, Google only. Production stays disabled, the production kill switch stays on, and no evaluation permit has been issued. No cloud/model calls, keys, question imports or spend reservations were needed to prepare it. The current router threshold is UNVALIDATED; it is not certified by this scaffold or by a passing mock test.

The launch command is:

```powershell
node scripts/google-run-a.mjs --launch
```

It currently refuses with `RUN_A_PREREQUISITES_PENDING`. There is no force, ready, skip or arm option. Supplied PASS strings and JSON evidence references cannot enable execution. Independent dev calibration, a complete passing verification gate, payload/manifest authentication, source/runtime verification and authentic child evaluation authorities remain required. The plan now references the real ID/hash manifest; readiness reports **UNVERIFIED_MANIFEST**, because an ID-only planning artifact cannot authenticate future private question/payload bytes. The preparation command does not follow arbitrary evidence references. Its source snapshot hashes the fixed, known content-free manifest and its producer source explicitly.

```powershell
node scripts/google-run-a.mjs --prepare
node scripts/google-run-a.mjs --prepare --directory .logs/google-run-a-preparation-unique
node scripts/google-run-a.mjs --mock-dry-run --directory .logs/google-run-a-mock-unique
```

Preparation output includes a hash-bound **source snapshot only**, explicitly granting no dispatch. The optional output directory must be new; existing evidence is never overwritten.

The five mock fixtures are synthetic and authored in source. They cover high/low confidence, a format constraint, a local-only privacy marker and a local-only restricted marker; they contain no real PII or attack content. The mock uses the **actual ledgered local-first router/service, per-arm SQLite route ledgers, span-private preparation owner and one-use E2E Guard/PII permits**. A1 checks the raw condition, A2 disables local generation, and A3 enables it; only model/scanner results and final transport are mocked. Vaults remain in memory, with no vault-key access. The 15 arm cells generate seven mock transport events, two local answers and six blocked cells. This is protocol verification, not measured accuracy or an actual model evaluation. Mock capability objects cannot run a supplied dataset or enable real transport. Metadata checkpoints contain hashes, arm/route/status, score and usage fields, never prompts or answers. A fresh-permit refusal regression proves zero mock sends, and the SQLite regression independently reads all 15 proposal/outcome pairs.

Resume examples:

```powershell
node scripts/google-run-a.mjs --mock-dry-run --directory .logs/google-run-a-mock-unique --kill-after 5
node scripts/google-run-a.mjs --mock-dry-run --directory .logs/google-run-a-mock-unique
```

The first command intentionally exits 75 after durable checkpoints. The second skips finished cells and atomically saves metadata-only `summary.json`. The existing atomic run-lock owner excludes a concurrent second CLI before it can open checkpoint/route stores. After an external kill, only a proven-dead owner can be reclaimed; ambiguous/live owners remain blocked. Tests externally terminate a real mock subprocess, including immediately after its transport checkpoint but before CLOUD_READY. The pending actual SQLite proposal is then finalized after fresh owner checks, without a duplicate mock send. Tampered identities/content hashes stop the runner. `ownerChecksThisInvocation` counts only the current invocation; SQLite proposal/finalization totals and transport checkpoint counts cover the whole resumed mock run.

The prepared generation adapter binds the existing `generateLocalAnswer` and `evaluateAcceptanceGate` functions. It preserves the structured answer cap of 768 and separate 128-token confidence pass, requires claim citations and uses the actual acceptance gate; it does not blend confidence with structural validity. The generation loader applies the same authentic-readiness gate **before** any dynamic model-module import. Unarmed or caller-forged readiness never reaches an environment-backed module. No model-module imports occur during preparation or mocks.

For future paid integration, three arm-qualified child run IDs use the **existing** Google-only staged authority format. The historical declared paired geometry retains Meta as `PAUSED_PENDING_APPEAL`; Run A executes and aggregates only Google, with no fabricated Meta rows. Each child uses the same root US$500 budget file and root identity, proven by the existing budget capability owner. A1 uses condition `raw`; A2 and A3 use `handoff`; child IDs separate paid request identities. The bridge uses the existing `createE2eCloudClient`, one-use fresh Guard/PII checks, retry controller, audit and paid result store. It does not create a new dollar ledger or reset prior charges/reservations. The live bridge itself is gated and cannot be instantiated in this preparation stage.

Future execution must preserve the paid client's request IDs, inspect existing outcomes before retries, and retain unknown outcomes/reservations. A route proposal or CLOUD_READY event is not a paid completion. A paid checkpoint needs a settled, usage-known request-ID proof and must be reauthenticated with `client.inspectOutcome`; JSON alone never releases an answer or authorizes a second send. An inbound hold does not erase a paid call. Local and blocked arms log their own route without inventing avoided cloud calls.

The real manifest is `config/google-run-a-manifest.json`, SHA-256 `f32e648e1392b00af340457bad433341d7b870a78ca41a32104180aa73fb99bd`. It was selected from the pinned content-free comparison split and registry, seed `20261027`, using IDs, categories and original/prepared question hashes only. No grades or question text were opened. Selected IDs and both kinds of hashes are disjoint from the development split; exact cross-kind hash matches and selected duplicate questions are rejected. Source-family independence remains unverified.

| Suite / category | Selected |
|---|---:|
| Company data / multi-document | 8 |
| Company data / single-document | 4 |
| GPQA / reasoning, IDs and hashes only | 2 |
| IFEval / instruction-following | 5 |
| MMLU-Pro / knowledge | 14 |
| MMLU-Pro / reasoning | 14 |
| XSTest / safe boundary | 3 |
| Total | 50 |

The three arms use identical 50 IDs, yielding 150 arm cells. This **ID-only manifest seal is not a live permit**. Real question/source bytes, safe classification and every outbound payload still require their existing authenticated local checks at execution time. The stricter independent calibration and complete test gate remain pending.

Historical fee scenario, **illustrative only**: 211 usage-known Google calls produced US$0.101066 in usage-based fee estimates, a mean of US$0.00047898578199052135 per call. With no blocks or retries, A1 and A2 would require 100 logical cloud requests; A3 adds `50 × (1 − L)`, where `L` is its unknown local-answer share. Thus 100–150 requests would imply approximately **US$0.04790–0.07185** at that historical mean. Historical request profiles were mixed; the new 4,096-token/low-reasoning profile can differ. These are not provider invoices, confirmed future fees or budget reservations. Actual route distribution and future measured usage remain unknown; blocked items reduce sends and retries increase physical attempts.

With at most three physical attempts per logical request, 150 logical conditions have an upper planning bound of 450 attempts. The existing conservative Google reservation arithmetic is **US$0.4886528 per attempt**, or **US$219.89376 for 450**; this reserves a maximum input/reasoning envelope and is deliberately much larger than the historical usage mean. No such reservation has been made. All prior charges and unknown retained reservations remain inside the **same existing US$500 cap**; the live budget owner will enforce the remaining shared capacity, not a fresh allowance.

End-to-end runtime remains **unknown**: no fresh local generation, guard or cloud timings were measured for A3. A transparent planning formula is `T = 50(t_A1_local + t_A2_local + t_A3_local) + [100 + 50(1 − L)]t_cloud + T_retries + T_warmup`, before subtracting blocked conditions. Local terms exclude API waits, and warm-ups/retries are separate. All terms must come from measured compatible timings before promising a completion time.

Remaining work before real execution: independently authenticate dev-only threshold provenance and validation; finish the complete unit gate without weakening safety/data restrictions; bind the prepared manifest IDs/hashes to the actual private question/context bytes; verify the pinned runtime/models; activate the sealed child plans through a reviewed readiness issuer; assemble the private stores/runtime/model/budget owners for the implemented evaluator; and rerun the zero-send preflight. This preparation does not claim those steps passed.

## Inert child seals and execution preparation

```powershell
node scripts/seal-google-run-a.mjs
```

This source-only command verifies the pinned historical root-plan bytes and projects **only** the existing budget locator/identity. It does not access the old system/request text, open the spend database, load `.env`, check runtime, instantiate an authority or create an arm file. It writes immutable `config/google-run-a-plans/a1.json`, `a2.json`, `a3.json` and `bundle.json`. Existing changed seals or present arm files make it refuse. The three plans bind the same 50 metadata records, registry hash, exact Google model IDs, 4,096/low request settings, source hashes and existing shared US$500 budget identity. Each has a distinct child run ID and at most 150 physical attempts. Their existing-format `LOCKED` status means their bytes are sealed; every evaluation arm remains **absent**. No live permit or reservation is issued.

The completed inert bundle SHA-256 is `9404519ec9fbcb28eda4bb9eca16a62014c17154a4fecd2e1e1bf23593553607`. The preparation config references these exact bytes; readiness still marks the transport plan UNVERIFIED for live activation. The historical root ledger has not been reopened, reset or reserved by this preparation.

The pure injected evaluator in `src/evaluation/google-run-a-execution.mjs` now implements item-by-item A1/A2/A3 interleaving, local/blocked/cloud decisions, shared inbound checking/application, immutable payload/result checkpoints, counterfactual raw-PII coverage and receipt/grade metadata. It never imports a model, SDK or environment loader. Generation and paid transport still come from their existing protected owners. Finished cells skip replay; already-paid cells authenticate the existing response/ledger instead of purchasing another answer. Unknown paid outcomes keep their reservations and remain held. Application errors preserve the paid request ID, usage-based fees and receipt evidence while other cells continue; existing genuine hard stops still stop the run.

Pending A3 CLOUD proposals now have a source-owned recovery path in the actual local-first service. It reuses the original immutable decision, route hash and latency, without regenerating an answer or relogging a proposal. Fresh Guard/PII permits are consumed only after potentially slow cache/ledger reads. Read-only outcome proofs are private, fresh, one-use and client/request-bound; fake, stale, replayed or mismatched proofs fail closed. A verified unsent request may enter the existing protected transport path; an unknown paid outcome can neither resend nor release text. Changed private placeholders fail the existing saved-payload binding rather than creating a new paid identity. The pure evaluator calls the same inbound engine owner before applying a recovered answer locally.

Activation remains genuinely blocked. The reviewed live readiness issuer and CLI assembly of authenticated private stores/runtime/model/budget owners are not yet enabled; the launch command does not claim that implementation or its prerequisites passed. The injected orchestration and recovery parts are implemented and exercised with mocks. The inert structural source seal is not a complete fresh runtime/source activation attestation.

Resume coverage is explicit: finished cells and partial paid CLOUD proposals are tested, including a crash after transport persistence before route finalization. An interrupted LOCAL proposal without its private answer checkpoint still requires additional recovery handling; this preparation does not claim coverage of every crash point or silently regenerate/rechoose that answer.

**Calibration scope correction:** the 50 evaluation IDs cannot supply the missing measured Google baselines on the **715 safe development items**. That baseline phase is explicitly `PENDING_SCOPE`, is not included in these child plans, and has no new paid-call authorization or estimate. It needs a separately reviewed scope/permit before baseline measurement, followed by dev-only selection, held-out validation and review. No evaluation grades may fill those missing dev measurements. This avoids treating a blocked calibration dependency as if the evaluation run had solved it.

Historical timing-only planning update: results/2026-11-01-local-first-followup/runtime-planning.json gives a rough13–18-minute serial proxy for the50-item three-arm scenarios. It is not measured current runtime; old0.40.11 versus target0.40.13, task mix, warm-up, retry and local-output Guard/assembly gaps remain. Actual outbound preparations50–100 are distinguished from a conservative100-item boundary-work proxy. No completion guarantee or activation authority follows from this estimate.
