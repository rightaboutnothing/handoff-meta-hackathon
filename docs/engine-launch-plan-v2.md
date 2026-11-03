# Source-only launch plan

These commands are prepared instructions, not evidence that a job has run.
The original Run A remains paused. Production is disabled and the Meta API
remains forbidden. Existing ledgers, reservations and hard stops are retained.

1. After the raw Part A `COMPLETE.json` records300 saved cells, and before
   changing its original core implementation, finish its metadata reports:

   ```powershell
   node scripts/stack-corrected-report.mjs
   node scripts/stack-final-report.mjs
   ```

   The second command refuses a stale correction or unfinished raw frame.
   It records the unchanged registered verdict separately from the operational
   default tie-break. Unknown infrastructure and scanner outcomes stay unknown.

2. After the old run finishes, apply the already prepared optional inspection
   hook only after its original-source hash and mock tests pass. The baseline
   profile remains default. Do not modify PERSON validation or privacy rules.
   Seal the fresh50-item role-development frame:

   ```powershell
   node scripts/engine-inspection-dev.mjs --prepare --preflight .logs/stack-20261102/preflight/receipt.json
   ```

3. Launch its200 local-only observations through the native hidden supervisor.
   This PowerShell launcher inherits the existing process environment; it does
   not open an environment file or print a credential:

   ```powershell
   $engineRepo = (Get-Location).Path
   $engineNode = (Get-Command node).Source
   $engineSupervisor = Join-Path $engineRepo 'scripts/engine-feature-supervise.ps1'
   $engineArgs = @('-NoProfile','-ExecutionPolicy','Bypass','-File',('"{0}"' -f $engineSupervisor),'-Study','Inspection','-RepoRoot',('"{0}"' -f $engineRepo),'-NodeBinary',('"{0}"' -f $engineNode),'-DefaultLens','meta','-DeadlineHours','6')
   Start-Process -FilePath (Get-Command powershell.exe).Source -ArgumentList $engineArgs -WorkingDirectory $engineRepo -WindowStyle Hidden -PassThru
   ```

   Reduce `DeadlineHours` to the remaining approved overnight window. The
   supervisor does not kill an in-flight request at its launch deadline.
   A preserved inspection stop marker requires review; it is never archived
   automatically. Both role profiles and both lenses remain separately named.

4. Only after the development result permits a role profile, record that
   profile and the selected default lens in `config/engine-local.json`.
   Use `factRendering: computed-facts-v1` and the v2 calibration manifest at
   `results/2026-11-02-engine-build-v2/calibration-manifest.json`.
   The stronger profile is not covered by the historical Part A result.

   `paidFeatureAllowed` defaults to false and is sealed as an execution
   setting. Missing also means false. Local calibration and the local parts
   of the pilot can run with this flag false: all real cloud cells remain
   completed DEFERRED records, cloud grades remain null, and no paid callback
   or host/client/permit is created. Raw private/file exposure counterfactuals
   remain completed local coverage, not missing cloud answer quality.
   The fixed 98% gold-floor rule does not require fabricated cloud labels.
   Root must separately lock the strict all-candidate privacy readiness
   decision before choosing whether any new sealed plan may set it true.
   Never flip the flag during a run. All existing fresh boundary checks and
   the shared ledger remain required when it is true.

5. Seal the160-item calibration and20-item pilot, replacing `meta` below with
   the recorded default lens if it is Google. This command makes no model
   calls, creates no reservation and does not run Tuesday's300 items:

   ```powershell
   node scripts/engine-study-run.mjs --prepare --adapter scripts/engine-study-adapters.mjs --calibration-lenses meta --lenses meta,google
   ```

   Review the source/execution seal and `batch-estimate.json`. It allows up to
   200 logical Google requests,600 physical attempts including retries, and
   records the full configured input/output/reasoning reservation bound.
   That conservative sum can exceed US$40; it is not a forecast or permission
   to exceed the existing night ledger. Expected eligible coverage is unknown.
   With paid readiness false, the allowed paid bound is zero; the 200/600
   figures are explicitly unarmed future bounds, not permission to send.

6. After scans and sealing pass, launch the feature controller using the same
   native launcher with `-Study Feature` and the recorded `-DefaultLens`:

   ```powershell
   $engineArgs = @('-NoProfile','-ExecutionPolicy','Bypass','-File',('"{0}"' -f $engineSupervisor),'-Study','Feature','-RepoRoot',('"{0}"' -f $engineRepo),'-NodeBinary',('"{0}"' -f $engineNode),'-DefaultLens','meta','-DeadlineHours','6')
   Start-Process -FilePath (Get-Command powershell.exe).Source -ArgumentList $engineArgs -WorkingDirectory $engineRepo -WindowStyle Hidden -PassThru
   ```

   The controller calibrates the full160 only for the preregistered default
   lens, validates once, then runs the fixed20 pilot with four arms. The other
   local lens remains uncalibrated/abstaining. Google live calls require its
   inherited process credential and existing evaluation-only authority.
   Meta cloud cells are deferred. Privacy/attack conditions stay local.

New machine-local keys and encrypted private checkpoints live below
`LocalApplicationData/Handoff/evaluations/<runId>`. Public metadata remains in
the repository's ignored logs and v2 results directory. The existing parent
budget path and identity are unchanged, with US$40 inside US$500. No prior
data or keys are migrated. The v1 frames and demos remain intact.

`PENDING_INFRA` resumes only unfinished local cells after a backoff. It cannot
consume a second validation pass or start the pilot early. Existing ledger
admission failures, source drift, PII/safety failures, cap and kill stops remain
hard stops. Explicit STOPPED output is never treated as an anonymous crash.
