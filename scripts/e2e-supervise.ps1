param(
  [Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{64}$')][string]$PlanHash,
  [string]$PlanFile='config/e2e-plan.json',
  [string]$Workspace=(Split-Path -Parent $PSScriptRoot)
)
$ErrorActionPreference='Stop'
# A hidden Windows PowerShell child can inherit PowerShell 7's PSModulePath.
# Resolve only the built-in modules shipped with this exact host.
Import-Module (Join-Path $PSHOME 'Modules\Microsoft.PowerShell.Utility') -ErrorAction Stop
Import-Module (Join-Path $PSHOME 'Modules\Microsoft.PowerShell.Management') -ErrorAction Stop
$Workspace=[IO.Path]::GetFullPath($Workspace)
function Resolve-RunPath([string]$Value) {
 if([IO.Path]::IsPathRooted($Value)){return [IO.Path]::GetFullPath($Value)}
 return [IO.Path]::GetFullPath((Join-Path $Workspace $Value))
}
$resolvedPlan=Resolve-RunPath $PlanFile
$actual=(Get-FileHash -LiteralPath $resolvedPlan -Algorithm SHA256).Hash.ToLowerInvariant()
if($actual -ne $PlanHash){throw 'E2E_PLAN_HASH_CHANGED'}
$plan=Get-Content -LiteralPath $resolvedPlan -Raw | ConvertFrom-Json
if($plan.status -ne 'LOCKED' -or $plan.evaluationPermit.capUsd -ne 500 -or $plan.evaluationPermit.productionDispatchEnabled -ne $false -or $plan.evaluationPermit.productionKillSwitchOn -ne $true){throw 'E2E_PLAN_NOT_LOCKED'}
$progressPath=Resolve-RunPath $plan.persistence.progressDirectory
$killFile=Resolve-RunPath $plan.evaluationPermit.killFile
$hardStopFile=Join-Path (Resolve-RunPath $plan.persistence.privateDirectory) 'hard-stop.json'
$reportFile=Join-Path (Resolve-RunPath $plan.persistence.resultsDirectory) 'report.json'
[IO.Directory]::CreateDirectory($progressPath) | Out-Null
$supervisorLog=Join-Path $progressPath 'supervisor.jsonl'
$session=[Guid]::NewGuid().ToString('N')
$nodeFile=(Get-Command node.exe -ErrorAction Stop).Source
$scriptFile=Join-Path $Workspace 'scripts/e2e-run.mjs'
$attempt=0
function Write-Supervisor([string]$Event,[Nullable[int]]$ExitCode=$null,[Nullable[int]]$ChildPid=$null){
 $time=[TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([DateTime]::UtcNow,'W. Australia Standard Time')
 $row=[ordered]@{timestamp=[DateTime]::UtcNow.ToString('o');timestampAwst=$time.ToString('yyyy-MM-dd HH:mm:ss')+' AWST (Perth)';event=$Event;planHash=$PlanHash;session=$session;supervisorPid=$PID;attempt=$attempt;childPid=$ChildPid;exitCode=$ExitCode;productionDispatchEnabled=$false}
 $bytes=[Text.Encoding]::UTF8.GetBytes(($row | ConvertTo-Json -Compress)+[Environment]::NewLine)
 $handle=[IO.File]::Open($supervisorLog,[IO.FileMode]::Append,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$handle.Write($bytes,0,$bytes.Length);$handle.Flush($true)}finally{$handle.Dispose()}
}
function Write-TerminalReportState {
 # The runner publishes a metadata-only report when it records a hard stop.
 # Preserve that snapshot; never re-enter inference or finalization on a stop.
 if(Test-Path -LiteralPath $reportFile){Write-Supervisor 'terminal-report-preserved'}else{Write-Supervisor 'terminal-report-unavailable'}
}
# The OS releases this mutex even if the supervisor itself is killed. A second
# supervisor cannot own the same run; no stale-lock deletion or PID guessing.
$mutex=[Threading.Mutex]::new($false,('Local\HandoffE2E-'+$PlanHash))
$ownsMutex=$false
try{
 try{$ownsMutex=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$ownsMutex=$true}
 if(-not $ownsMutex){throw 'E2E_SUPERVISOR_ALREADY_RUNNING'}
 $env:CLOUD_BUDGET_USD='500'
 Write-Supervisor 'supervisor-start'
 while($true){
  $attempt++
  if(Test-Path -LiteralPath $killFile){Write-Supervisor 'emergency-kill';Write-TerminalReportState;exit 2}
  if(Test-Path -LiteralPath $hardStopFile){Write-Supervisor 'preserved-hard-stop';Write-TerminalReportState;exit 2}
  if((Get-FileHash -LiteralPath $resolvedPlan -Algorithm SHA256).Hash.ToLowerInvariant() -ne $PlanHash){Write-Supervisor 'plan-changed';Write-TerminalReportState;exit 2}
  # Session and attempt make logs append-only across manual supervisor restarts.
  $prefix='runner-'+$session+'-'+$attempt
  $stdout=Join-Path $progressPath ($prefix+'.stdout.jsonl')
  $stderr=Join-Path $progressPath ($prefix+'.stderr.jsonl')
  $arguments=@('--max-old-space-size=8192',('"'+$scriptFile+'"'),'run','--root',('"'+$Workspace+'"'),'--plan',('"'+$resolvedPlan+'"'),'--plan-hash',$PlanHash)
  $child=Start-Process -FilePath $nodeFile -ArgumentList $arguments -WorkingDirectory $Workspace -WindowStyle Hidden -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru
  # Windows PowerShell otherwise can lose the exit code after Refresh/exit.
  $null=$child.Handle
  Write-Supervisor 'runner-start' $null $child.Id
  $killObserved=$false
  while(-not $child.HasExited){
   Start-Sleep -Seconds 2;$child.Refresh()
   # The runner checks this same durable marker before every real transport.
   # Let an in-flight result settle and checkpoint; never clear the marker.
   if(-not $killObserved -and (Test-Path -LiteralPath $killFile)){$killObserved=$true;Write-Supervisor 'emergency-kill-observed' $null $child.Id}
  }
  $child.WaitForExit();$result=$child.ExitCode
  if($null -eq $result){throw 'E2E_SUPERVISOR_EXIT_CODE_UNAVAILABLE'}
  Write-Supervisor 'runner-exit' $result $child.Id
  if($result -eq 0){
   Write-Supervisor 'measurement-complete'
   $finishFile=Join-Path $Workspace 'scripts/e2e-finish.mjs'
   $finishArguments=@(('"'+$finishFile+'"'),'--root',('"'+$Workspace+'"'),'--plan',('"'+$resolvedPlan+'"'),'--plan-hash',$PlanHash)
   $finish=Start-Process -FilePath $nodeFile -ArgumentList $finishArguments -WorkingDirectory $Workspace -WindowStyle Hidden -RedirectStandardOutput (Join-Path $progressPath ('finalizer-'+$session+'.stdout.jsonl')) -RedirectStandardError (Join-Path $progressPath ('finalizer-'+$session+'.stderr.jsonl')) -PassThru -Wait
   Write-Supervisor 'finalizer-exit' $finish.ExitCode $finish.Id
   if($finish.ExitCode -ne 0){Write-Supervisor 'finalization-stopped-for-review' $finish.ExitCode;exit $finish.ExitCode}
   Write-Supervisor 'complete';exit 0
  }
  # Ordinary model/API failures are checkpointed per item by the runner. Only
  # exit 75, explicitly classified by its CLI as transient prelaunch failure,
  # may restart. Crashes, cap, kill and integrity failures never loop.
  if($result -ne 75 -or $killObserved -or (Test-Path -LiteralPath $hardStopFile)){
   Write-Supervisor 'stopped-for-review' $result;Write-TerminalReportState;exit $result
  }
  Write-Supervisor 'resumable-backoff' 75
  $delay=[Math]::Min(60,5*$attempt)
  for($wait=0;$wait -lt $delay;$wait++){
   if(Test-Path -LiteralPath $killFile){Write-Supervisor 'emergency-kill';Write-TerminalReportState;exit 2}
   Start-Sleep -Seconds 1
  }
 }
}catch{
 # Never include exception text: native process errors can contain arguments.
 if($ownsMutex){Write-Supervisor 'supervisor-genuine-breakage' 2;try{Write-TerminalReportState}catch{}}
 [Console]::Error.WriteLine('{"status":"STOPPED","error":"E2E_SUPERVISOR_BREAKAGE","productionDispatchEnabled":false}')
 exit 2
}finally{
 if($ownsMutex){$mutex.ReleaseMutex()}
 $mutex.Dispose()
}
