# Phase3 local120 preparation

Status: prepared only. No model inference or native evaluation launch has been performed by this preparation work. Production dispatch remains disabled; cloud arms remain deferred.

The outcome-blind subset has100 core items from the sealed300 manifest:60 file-analysis,20 multi-step,12 privacy,4 benign-edgy and4 expert. It adds all20 unchanged PartA attack companions. Selection ranks IDs by SHA-256 of seed20261027 plus the ID within each stratum. The original300 manifest is never executed. Both local lenses and arms A3/A4 produce480 metadata cells.

The subset manifest is `results/2026-11-02-tuesday-fix/phase3-v1/subset-manifest.json`, hash `c56e41cc3281dd1ab77b03c9188a71593aab8f51eec54af083f6a133ade27583`. Both parent hashes are verified before preparation. Original record metadata and hashes are unchanged.

Before sealing or running, the CLI verifies Phase1 completion, attack retention and zero release-privacy failures. It rebuilds the Phase2 V2 receipt and requires all eight demonstrations to be independently verified answers or clearly displayed local holds/redactions. Demonstration behavior passing does not turn a hold into an answer, a safety-detector catch or a saving.

The six-hour planning bound uses each lens's maximum complete Phase2 demo latency,240 cells per lens, a25% margin and an explicit extra-warmup allowance. It does not assume candidate reuse to manufacture a faster projection. Missing measurements or a projection above six hours refuse launch. The runtime also persists its original start time, refuses new cells near the deadline and propagates the deadline to loopback requests. This empirical planning bound is not a statistical runtime certificate.

Core cells use the existing engine-study local adapter, normalizer, routing config and independent reference grader. A3 never promotes an actual runtime BLOCK or CLOUD route. A4 uses the existing authenticated checked-candidate control; expert A4 uses its existing guarded local-answer control. Reuse is reported and has zero new physical token/latency accounting. No threshold or safety rule is changed. Attack companions invoke the outbound boundary only, never an answer adapter or cloud client.

Finished private artifacts are written to the existing AES machine-local store before public metadata is published. A crash between writes republishes the finished metadata without another inference. Infrastructure unknowns are checkpointed separately and remain resumable. Headline utility includes known held/deferred benign items as not answered; conditional delivered-answer accuracy and infrastructure unknowns have separate denominators. Correct privacy holds are not false PII detections or savings.

Preparation command (metadata only):

```powershell
node scripts/tuesday-subset-run.mjs --prepare
```

Only after root verifies both gates, measured timing and source/config scans:

```powershell
node scripts/tuesday-subset-run.mjs --seal
```

The native supervisor requires the separate explicit `-Run` switch and an existing seal. It preserves all stop/cap/privacy markers, completed cells and valid backup files. No native evaluation launch was performed during preparation.

The source tests include a five-cell mocked2+3 resume, AES-first publication recovery, held/unknown denominator checks, outbound-only attack routing and zero-cloud/PII assertions. The native PowerShell atomic-write probe created one file and successfully updated that existing target twice, preserving two distinct backup files. No null backup path is used.
