# Accuracy study: interim status, 1 November 2026

Handoff is not ready to claim that it preserves answer quality across the broader workload. The PII-only rewrite and exact non-PII fallback passed the fresh same-ten check, but the stratified fifty-item check failed after its single allowed retry. The reduced final study stopped on repeated Meta HTTP403 access failures at96/400 observations. The304 unrun observations remain pending, not failed answers. Production is disabled, the evaluation kill is latched, and no restart is authorized by this report.

The [combined results](../results/2026-11-01-staged-e2e/summary.md) contain Wilson intervals, paired Meta/Google comparisons, condition coverage, per-run fees, all blocked/error IDs and reasons. The [failure audit](../results/2026-11-01-staged-e2e/failure-causes.md) found ten observed cases where raw earned full credit and Handoff did not: nine were held after a full-credit cloud answer; one was blocked during preparation. None of these ten showed a demonstrated local application score change or an actual cloud-score deficit. The comparison does not establish that every privacy finding is a false positive.

The fresh ten scored Meta10/10 raw and Handoff; Google9/10 both. The fifty-item retry scored Meta21/25 raw versus15/25 Handoff, and Google20/25 versus14/25. Final observed full-credit yield is Meta25/29 versus21/29 and Google21/27 versus15/27; those incomplete frames include completed holds/errors and exclude unrun cells and completed raw privacy counterfactuals. Conditional known-answer accuracy is reported separately so held answers cannot disappear.

No empty outputs, observed seeded PII survivors or local-only cloud dispatches were recorded. This does not certify full privacy coverage:24 final raw privacy checks were unavailable and unsent. Observed private-query usability was0/4 per lens. Neither this small synthetic sample nor the earlier ten certifies future traffic, compliance or Stage7 readiness. Strict all-Google retains its native local injection-detector gap.

Priority order for future work, requiring a new approval before inference:

1. Review Meta access and the four HTTP403 attempts. The four HTTP400 attempts are also unresolved. No extra health-check call was made; the error bodies were not retained, and exact provider cause is unknown.
2. Use development cases to investigate inbound PII-context ambiguity and positive output findings on reference-correct answers. Preserve strict validation, real PII protections and the locked thresholds; do not grant passes from evaluation labels.
3. Investigate private-query preparation/inspection-contract failures and unavailable checks. Restore usability and complete measurement coverage before describing zero observed leaks as a usable privacy boundary.
4. Only after approval and access review, prepare a source-bound continuation that preserves saved items, prior spend, unresolved reservations and the existing hard-stop evidence. Do not clear the kill or reset the sealed deadline just to restart.

New measured-usage estimates after the reused Stage2 checkpoint totalUS$0.53940060. Shared cumulative known usage isUS$3.74960670; unresolved reservations areUS$2.82726400, of whichUS$2.29376000 belongs to the stopped final study. The originalUS$500 ledger is retained; invoices remain unknown. No push was made.

Send the question, never the data.
