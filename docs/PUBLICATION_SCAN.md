# Clean snapshot scan and verification

Prepared 4 Nov 2026, 04:51:16 AWST (Perth); development source 407f27bf9f2ea1c2da62008112254d06f5981bde.

Publication inventory: **529 files**, including one exact approved PNG logo. Each selected file receives path/type/mode checks, UTF-8 checks for text, unchanged credential-pattern counts, and a final index-byte/hash verification before commit. The stock publication path checker is retained; the explicitly requested ROUTING_DIAGNOSIS.md is checked under the same content rules without editing its older root-name allowlist.

**Unresolved findings among included files: 0. Excluded paths in the publication tree: 0.**

One raw credential-assignment regex match remains visible in `src/server/comparison-models.mjs`. Its exact blob matches the prior cleared AST/context review: it selects an environment-variable name, reads the credential from the environment, and contains no hardcoded credential. This is one classified false positive, not a suppressed match or an actual token. Provider-key, bearer and private-key matches are zero. No scanner, privacy/safety check, threshold, validator, model or source module was changed.

Only previously cleared content-free results/metadata are included; their bytes must match the earlier clearance receipts and pass the existing strict metadata assertions again. Excluded datasets are not opened for fixture matching. The logo retains its approved SHA256 `ce80ca7f2a6a7b79f3b23cb3fed92705d9e7ec3926fcfcbde399ec37be76c964`; it is the sole authorized binary exception. All other images, generated outputs and uncertain files remain out.

## Selected unit tests

**230/230 passed; 0 failed; 0 skipped**, across 22 conservatively selected files. HTTP/HTTPS/fetch/socket transports were blocked during this check; zero model/API calls were made.

The first sandbox-temp attempt had 228 pass / 2 EPERM rename failures in comparison-context unit fixtures. The same unchanged tests passed 230/230 with TEMP/TMP pointing to an ignored writable repository directory. No test was skipped, deleted or weakened to obtain the pass. The synthetic temporary vault remains outside the publication tree.

This is not a rerun of the complete historical development suite. The last full development result remains 2,992 passed / 106 failed / 13 skipped, with one missing-manifest file unentered. See MORNING_REPORT.md for those limitations.

## Scope and immutable source

All included pre-existing source/scripts/tests/dashboard files are copied byte-for-byte from commit 407f27b. Only README, .gitignore and these publication inventory/scan/exclusion documents are new, plus a dated publication entry prepended to BUILD_LOG.md. The source branch, its index and the completed sealed run are preserved. The public branch receives one parentless commit, no history rewrite and no push.

The public inventory is in PUBLICATION_FILES.md; uncertain/omitted paths are listed in PUBLICATION_EXCLUSIONS.md. The private local verification receipt also records per-file hashes, raw pattern counts, the exact approved classification and index/tree checks. No keys, tokens, question/attack text or raw PII are stored in that receipt.

## Remote publishing constraint

Read-only GitHub repository/branch metadata confirms that the public repository already has a `main` branch. The new snapshot has no parent, so `git push https://github.com/rightaboutnothing/handoff-meta-hackathon public-submission:main` is not a fast-forward and should be rejected. It must not be represented as a ready non-destructive replacement of existing main. No force-push, deletion, remote ref update or history replacement is authorized or performed. Publishing the clean snapshot under its own remote branch is a separate non-destructive option; replacing existing main requires a new explicit decision. The original local development branch and all private evidence remain intact.

## Publication wording cleanup

Recorded 4 Nov 2026, 04:59:18 AWST (Perth). Narrative approval and coordination wording is neutralized; the README includes the required Development attribution, and the repository-location example is relative. Original numbers, timestamps, measurement metadata, failures and caveats remain intact. Real dependency/model names, machine identifiers, protocol roles, executable logic and licences are preserved.

The only source edit is a comment in src/comparison/stage3.mjs. Executable-token/AST comparison and byte-identity checks verify unchanged behavior and test logic. All 22 retained test files are byte-identical. The reporting check passes 80/80 with transports blocked; this does not replace or erase the earlier full-suite or selected-unit outcomes above.

All 529 files are scanned again. Zero unresolved credential findings and zero excluded paths are present; the one existing exactly classified environment-name regex false positive is retained in the audit. Previously cleared result artifacts remain byte-identical and pass their metadata contracts. The original byte-copy statement above describes the initial snapshot preparation; the subsequent prose/comment cleanup is recorded here. Only the single unpushed publication commit is amended. The private branch, configuration, thresholds, validators, models and completed sealed run are unchanged. No Meta/model/cloud calls or push.
