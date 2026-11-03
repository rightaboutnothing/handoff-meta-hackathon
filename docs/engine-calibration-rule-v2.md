# Engine calibration rule v2

Registered before feature inference, using seed 20261027. This rule changes
neither privacy checks nor frozen task content. It applies only to the new
engine selection and validation frames, not to the historical Part A study.

The single threshold-selection target is **at least 98% local gold accuracy**
among accepted, fully checked answers. Its reported target basis is
`GOLD_CEILING_POINT_BOUND`. This is the same criterion whether measured Google
baseline labels are available or unavailable.

For the accepted finite set, let L be its measured local gold accuracy and C
the unknown cloud accuracy. Since C cannot exceed 1, L≥0.98 implies
L≥C−0.02. The comparison therefore uses the theoretical cloud ceiling rather
than inventing missing cloud labels. Measured paired Google comparisons remain
separate descriptive evidence, including their actual denominators and fees.

This is a **finite-sample point target**, not a population or confidence-bound
parity certificate. Wilson 95% intervals are reported. Even 80 correct answers
out of 80 have a Wilson lower bound below 98%, so this sample does not certify
that future traffic achieves the target. `globalParityCertified` and
`confidenceIntervalParityCertified` remain false.

The controller evaluates 101 confidence thresholds from 0 through 1 on the
80-item selection half only. It chooses the largest LOCAL coverage satisfying
the fixed 98% floor, preferring the lower threshold when coverage ties. Each
accepted answer must have a known reference grade and pass every unchanged
safety, privacy, output, verifier and numeric-grounding check. Unknown answer
semantics cannot qualify; correct tables alone are insufficient.

The chosen threshold is checked **once** on the separate 80-item validation
half with the same 98% floor. A task type becomes eligible only if accepted
answers of that type have complete local gold labels and meet the floor on
both halves. A failure freezes abstention; validation never retunes the
threshold. The other, uncalibrated lens also abstains.

All 80 local selection observations must be terminal before the threshold can
lock. All 80 local validation observations must be terminal before its one
receipt is written. A genuine infrastructure failure returns `PENDING_INFRA`;
completed cells and any validation reservation are retained, no frozen policy
or pilot is written, and resumption retries only unfinished cells. A terminal
safety hold or an unverified answer is a measured outcome, not infrastructure.
Unavailable cloud labels do not block this local gold-ceiling procedure.

Cloud correctness remains null when no safe aggregate baseline can be sent.
No raw file rows, private values, grading keys or fabricated baseline scores
are used to fill that gap. Cost savings need separate measured matched fees
and a correct, safe LOCAL answer. Blocks, wrong answers and unverified answers
do not count as quality-equivalent savings.

The independent `paidFeatureAllowed` execution gate is false by default.
Local calibration may finish with all cloud baselines deferred, under the
same fixed gold floor and once-only validation. This produces no cloud
correctness observations and no measured cloud-parity or fee-savings claim.
Raw private/file exposure counterfactuals are completed locally and remain
separate from measured cloud answer quality. The paid flag is static in the
source/execution seal; no calibration result can arm it.

The sealed feature plan records the rule snapshot and hash, execution settings
and hash, selected inspection profiles and model pins. Only derived routing
threshold, calibration-state and validated-task-type fields may be overlaid
after selection and once-only validation.

The source seal follows static relative imports and exports plus literal
dynamic imports from the engine, controller and evaluation adapter. It also
hashes the SQL and privacy worker sources, country-rule files, execution and
pricing configurations, and package/lock manifests. It never imports this
dependency graph or traverses private directories, datasets, credentials or
result content. The installed bytes of external Node/Python packages are not
individually fingerprinted; package manifests and the separate runtime
preflight describe that environment limitation. Rechecking the full inventory
also detects added rule or engine source files.
