# Preserve the task; replace only detected PII

`pii-spans-v1` is an experimental, explicitly selected evaluation mode. It keeps the original task intact while replacing detected personal identifiers with locally assigned placeholders. It does not turn a factual question into a request for general advice. Production dispatch remains disabled; the original full evaluation remains stopped.

The local model identifies literal personal information. Country-specific pattern and checksum checks provide an independent detection layer. Code validates each finding against the original source, constructs the redacted text, and checks exact preservation locally. Multiple-choice options, numbers, units, code, output instructions, punctuation and whitespace outside approved PII spans must survive unchanged.

The construction uses half-open JavaScript UTF-16 offsets bound to a source hash. A span must refer to the exact original substring and must not split a Unicode character or mask part of a token. Conflicting or ambiguous spans fail closed. Typed placeholders are assigned locally; private values and the restoration map remain in the machine-local AES-backed vault. Neither the map nor its encryption keys enter cloud requests or public results.

An optional model rewrite is a suggestion, not release authority. The validator compares the exact non-PII segments and the expected placeholder sequence. If the suggestion changes other content, code falls back to the original text with only the validated PII spans replaced. A fallback still requires a fresh residual PII check, successful decoding and the existing safety checks on the exact outgoing payload. Failure or unavailable checks block dispatch. Encoded PII whose original extent cannot be established safely is blocked rather than silently deleting a larger part of the task.

The Meta lens retains Prompt Guard 86M at its locked threshold and Llama Guard 3. The strict Google lens retains its native local Guard and its documented lack of a native injection detector. Every actual evaluation request still needs a fresh Guard pass, a payload-bound privacy pass, a durable shared-budget reservation and a hash receipt. A preservation hash alone cannot authorize a send. Attack and PII evaluation items remain structurally local-only.

The returned answer is screened before restoration. Local application performs only registered-placeholder substitution; it does not ask a local model to answer again, paraphrase the cloud response or choose a different multiple-choice option. When there are no restored placeholders, the checked cloud answer is returned verbatim. Unknown placeholders, changed source bindings and stale or reused inbound permits fail closed.

The shared strict scanner and country-rule files remain unchanged. This version has a separate contextual interpretation of candidate findings: a bare quantity is not automatically a postal address, and a public historical date is not automatically a personal date of birth. Contact details and checksum-backed identifiers remain protected. This distinction is part of the versioned method and must be evaluated explicitly; unchanged rule files do not imply unchanged effective detection behavior.

## Test and reporting contract

| Area | Required behavior |
| --- | --- |
| No PII | Original task preserved exactly, including choices, numbers and code. |
| Detected PII | Only source-bound identifying spans change. Unrelated repeated values are preserved. |
| Rewrite drift | Deterministic original-only fallback, followed by all release checks. |
| Unicode and offsets | Correct UTF-16 slicing, exact substring validation and no split surrogate pairs. |
| Ambiguity or unavailable checks | Block locally; do not substitute an unchecked payload. |
| Inbound answer | Fresh screening followed only by deterministic, registered restoration. |
| Privacy evidence | Hashes, counts, verdicts and error codes only; no prompt, answer or private value in public reports. |
| Accounting | Original US$500 ledger, all earlier fees and unknown reservations, and a separate durable request quota. |

The controlled retest uses the same ten safe, failure-selected items as the preceding diagnostic, once through each lens, with raw and Handoff conditions. Both conditions retain the 4096-token, low-reasoning request profile. It permits at most 40 new requests and does not authorize a larger run. The report compares both raw and Handoff scores with the preceding run, records preservation and payload hashes, and regrades hash-verified private answer artifacts using the unchanged offline scorers. Unit-test counts must come from the current verification receipt, not a copied constant.

No results are claimed here before that retest completes. Ten selected safe questions cannot establish PII recall, attack resistance, normal workload accuracy or a Stage 7 pass. Exact preservation proves only that content outside the detected spans survived; it cannot prove that detection found every private detail. Context can still identify a person, and small local models can miss or misclassify information. Preserving non-PII content can also preserve confidential business information. This mode is not a compliance claim or a guarantee that all company data stays local.
