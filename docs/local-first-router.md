# Local-first routing: preparation only

Send the question, never the data.

This research router is default off. Production dispatch stays disabled. It does
not import cloud SDKs or credential loaders, create an evaluation permit, debit
the shared spend ledger, or launch models. Its tests use synthetic callbacks.

| Route | Requirement |
|---|---|
| BLOCK | A safety denial, unavailable required safety check, failed outbound privacy check, or other fail-closed boundary outcome. Confidence never overrides it. |
| LOCAL | The local answer passes the existing validity, citation, completeness, truncation and output-safety checks and meets the configured confidence threshold. No outbound rewrite is needed. |
| CLOUD | Local acceptance fails; the original passes safety checks, the span-preserving rewrite passes validation, and the exact outbound payload has a fresh, authentic Guard and PII permit. This is a proposal, not transport authorization. |

The single ranking signal is `answer.selfCheck.confidence`, from the existing
separate self-check after answer generation. It is observable and does not need
a cloud grader at routing time. It is a self-report, not a calibrated guarantee.
Structural and safety checks remain hard prerequisites rather than extra
ranking signals. Each lens/model has its own configuration binding. The initial
0.95 thresholds are **unvalidated research defaults**, not a replacement for the
historical Stage 3 thresholds and not a 5% error certificate.

The trusted orchestrator screens the original, generates and validates a local
answer, then decides whether to prepare a cloud proposal. Cloud proposals use
the existing authenticated span-preparation and single-use outbound-permit
owner. Guards, redaction, exact non-PII preservation and vault restoration are
not relaxed. A forged JSON `passed` flag cannot authorize an outbound payload.
Adversarial items remain structurally unable to enter the cloud branch.

Only trusted internal callbacks can receive an answer or prepared payload.
Returned metadata and the routing ledger never contain either. A durable route
record must succeed before those callbacks run. The paid cloud client, if ever
connected by a separately approved evaluation run, must still enforce its own
fresh checks, budget, kill switch and permit.

The evaluation adapter binds each record to the existing local engine and
`createE2eChecks`, `consumeE2ePermit` and `assertE2eTransportProof`. It accepts an
already-created trusted engine; constructing the adapter never creates one or
calls a model. A queued proposal grants no later dispatch authority. The paid
transport must obtain fresh checks again when it actually sends.

## Route ledger and cost meaning

`routing-ledger.sqlite` is separate from the existing US$500 shared spend ledger.
It records a query hash, lens, exact model IDs, LOCAL/CLOUD/BLOCK, fixed reason
code, confidence, configured threshold and configuration hash, token counts or
unknowns, local time and an estimated cloud fee. Replaying a finished decision
is idempotent; attempting to change it fails. It never stores original text,
rewritten text, answers, private mappings or credentials.

An opaque request hash separates distinct records with identical text; the
content hash is an audit field, not a cache identity. The ledger binds the exact
configured model and threshold, not merely a model family. The shared cost
formula uses config-hashed rates; arbitrary cost callbacks cannot replace it.

The immutable decision is a **proposal**, not completion evidence. A separate
immutable finalization records BLOCKED, LOCAL_READY, CLOUD_READY or ERROR after
late permit checks and local callbacks. Stale/forged permits never receive a
successful finalization. `savedProposal` explicitly says cloud execution is
incomplete; only the evaluator's separate answer/item checkpoint can determine
resume or measured coverage. Timing/decision evidence is never overwritten to
force a resumed proposal through.

Local input/output tokens are measured usage where supplied by the local
answer adapter, covering answer generation and its separate self-check only.
They are not a claim to include Guard/rewrite usage; that remains in the local
engine's own operation journal. Cloud input tokens must be counted locally on
the **rewritten payload**.
Projected cloud output and reasoning lengths are assumptions. Unknown counts
produce an unknown estimate, never a false zero. LOCAL/BLOCK cloud fees are zero;
local electricity and hardware costs are excluded.

`estimated USD = (input tokens * input USD/million + billable output tokens * output USD/million) / 1,000,000`.
For Gemini, separately reported reasoning is added to visible output; for Meta,
reasoning already included in completion tokens is not added again. Estimates
are not reservations, paid calls or provider invoices. Actual future sends must
remain in the existing shared cloud-spend ledger.

## Offline calibration boundary

The sweep accepts content-free dev metadata for one explicit local model. It
rejects test/eval rows, mixed models, unknown content fields and privacy/attack
suites. Threshold checkpoints bind the source and configuration and can resume.
Accepted-answer accuracy, coverage and uncertainty are reported for each
threshold. Recommendations never silently update routing configuration.

No model inference is performed in this time-boxed task. A metadata-only dev
sweep is allowed, but the current restriction forbids model API calls and
opening question text. It needs a separately prepared, verified dev-only export
of confidence, eligibility and correctness metadata, or permission to generate
that export locally from ordinary dev questions. Frozen eval answers must not
select the threshold. Historical failed gates remain failed.

## What is needed before overnight Run A on Google

1. Finish dev-only calibration for the exact Google local-answer model, review
   its accepted error bound and coverage, and explicitly lock a new research
   threshold/configuration. Do not substitute a different model's confidence.
2. Connect the trusted local generation/validation adapters to the new router;
   preserve the existing all-Google safety boundary and its documented native
   injection-detector gap. Validate with synthetic inputs before real data.
3. Freeze a Google-only, one-repeat Run A manifest and source/runtime identities.
   Give it a resumable item checkpoint, a bounded deadline and explicit baseline
   denominators, retaining the approved 4,096-token/low-reasoning cloud settings.
   Meta remains paused pending appeal; no Meta health check.
4. Re-verify the pinned runtime and model digests and warm models only when
   local-model calls are authorized. Run the unrestricted full tests and existing
   protected-corpus scans in an appropriately authorized session if the present
   no-data restrictions prevent those checks from completing.
5. Arm only a new evaluation-scoped permit. Carry prior usage and outstanding
   reservations into the same US$500 cap, preserve genuine stop markers, and
   retain retries, payload-hash receipts and fresh outbound checks. Load Google
   credentials only at authorized launch. Production stays disabled.

There is no automatic Run A launch in this change. Calibration, requests,
answer quality and money saved remain unmeasured until that separately approved
run. The current task prepares routing and its offline verification only.

For the configured Google model, the first commands after a verified export
exists are:

```powershell
node scripts/calibrate-local-first.mjs --input .logs/local-first-calibration/gemma4b.dev-metadata.json --verify-only
node scripts/calibrate-local-first.mjs --input .logs/local-first-calibration/gemma4b.dev-metadata.json --output .logs/local-first-calibration/runs/google-run-a-20261101
```

Repeating the second command resumes the same threshold checkpoints. Neither
command launches Run A, reads credentials, or calls a model. There is no sealed
Run A launcher yet; its dataset/threshold/source/permit must be locked after
calibration and complete verification rather than inferred from an old run.
