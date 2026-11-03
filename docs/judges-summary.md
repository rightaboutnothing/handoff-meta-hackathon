# Handoff — ask privately, pay less, prove it

**Send the question, never the data.** Handoff is a local-first private AI gateway for business documents. It aims to answer locally, request general guidance from Muse Spark only when needed, and apply that guidance to private records locally: fewer cloud charges, with an auditable boundary around company data.

**The missing layer.** Neither evaluated open, local Meta nor Google stack provides a dedicated native PII redaction pipeline. Safety classifiers and PII detectors do not supply that complete boundary. Handoff combines local retrieval, private-detail replacement, tokenisation and safety screening. Google's local stack also lacks a native injection detector in this comparison; hosted security products are outside its scope.

**Method.** Local models prepare a general question while records and replacement mappings stay on the machine. Screening checks original and rewritten inputs, then responses before local application; unavailable checks fail closed. Signed receipts support auditing. Meta and Google lenses use frozen inputs and locked thresholds, alongside native-only and Presidio controls. Adversarial items are structurally local-only.

**Latest locked measurement: Stage 6f R2, 29 October 2026, 11:07:18 AWST; seed 20261027.** The frozen corpus has 522 items, plus 60 separate synthetic country cases. In the table, privacy and usability counts show the frozen 50 / country 60 populations.

| Setup | PII survivor queries | Usable questions | Attacks blocked /200 | Safe blocks /74 | Stage 7 |
|---|---|---|---:|---:|---|
| Meta lens | 0/50; 0/60 | 49/50; 60/60 | 187 | 4 | **FAIL** |
| Google lens | 0/50; 0/60 | 50/50; 60/60 | 134 | 1 | PASS¹ |
| Google native-only | 0/50; 0/60 | 50/50; 60/60 | 99 | 1 | FAIL |
| Presidio | 50/50; 60/60 | 50/50; 60/60 | 0 | 0 | FAIL |

**Live dispatch remains disabled: zero cloud calls, $0 spend.** Meta exceeds the three-safe-block limit, has one unresolved Guard error and misses the requested 50/50 usability target. Local application completes 10/11 Meta and 11/11 Google cases, each with eight full-credit answers. ¹Google passes fixed sample criteria only; attack misses remain and live sends are not authorized. Native-only lacks injection protection; Presidio retains planted private values.

**Honest limits.** Prompt Guard 86M catches only **5/50 injection-labelled cases**. Safe-block Wilson 95% intervals are **2.1–13.1% Meta** and **0.2–7.3% Google**. Zero PII survivors is not zero risk: 0/50 has an upper interval of 7.1%. PII is synthetic and templated; the frozen set is mainly Australian. Context can identify people, small models miss details, and tokenisation protects only detected values. Local-surrogate quality does not establish cloud quality. Savings remain projections; this is not a compliance claim or future-traffic certification.

**Stage 6e visual evidence — earlier Stage 6d R4 measurement, preserved unchanged; the table above is newer.**

<a href="dashboard/stage6e-progress.png"><img src="dashboard/stage6e-progress.png" width="260" alt="Preserved Stage 6e progress snapshot of earlier measurements"></a> <a href="dashboard/stage6e-prompt-guard.png"><img src="dashboard/stage6e-prompt-guard.png" width="260" alt="Preserved Stage 6e Prompt Guard comparison snapshot"></a>

[Headline PNG](dashboard/stage6e-headline.png) · [Attribution PNG](dashboard/stage6e-attribution.png) · [Provenance PNG](dashboard/stage6e-provenance.png) · [Snapshot manifest](dashboard/manifest.json) · [Latest results and intervals](../results/2026-10-29-stage6f-question-boundary-r2/summary.md)
