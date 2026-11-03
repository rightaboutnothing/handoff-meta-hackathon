param(
 [Parameter(Mandatory=$true)][string]$PlanFile,
 [Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{64}$')][string]$PlanHash,
 [string]$Workspace=(Split-Path -Parent $PSScriptRoot)
)
$ErrorActionPreference='Stop'
Import-Module (Join-Path $PSHOME 'Modules\Microsoft.PowerShell.Utility') -ErrorAction Stop
Import-Module (Join-Path $PSHOME 'Modules\Microsoft.PowerShell.Management') -ErrorAction Stop
$Workspace=[IO.Path]::GetFullPath($Workspace)
if(-not [IO.Path]::IsPathRooted($PlanFile)){throw 'E2E_STAGED_ABSOLUTE_PLAN_REQUIRED'}
$PlanFile=[IO.Path]::GetFullPath($PlanFile)
function Resolve-RunPath([string]$Value){if([IO.Path]::IsPathRooted($Value)){return [IO.Path]::GetFullPath($Value)};return [IO.Path]::GetFullPath((Join-Path $Workspace $Value))}
function File-Hash([string]$File){return (Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash.ToLowerInvariant()}
if((File-Hash $PlanFile) -ne $PlanHash){throw 'E2E_PLAN_HASH_CHANGED'}
$plan=Get-Content -LiteralPath $PlanFile -Raw | ConvertFrom-Json
if($plan.status -ne 'LOCKED' -or $plan.kind -ne 'e2e-staged' -or $plan.stage -notin @(3,4) -or $plan.seed -ne 20261027 -or $plan.evaluationPermit.capUsd -ne 500 -or $plan.evaluationPermit.productionDispatchEnabled -ne $false -or $plan.evaluationPermit.productionKillSwitchOn -ne $true){throw 'E2E_STAGED_SUPERVISOR_PLAN_INVALID'}
$deadline=[DateTimeOffset]::Parse($plan.deadlineAt,[Globalization.CultureInfo]::InvariantCulture).ToUniversalTime()
$workCutoff=[DateTimeOffset]::Parse($plan.workCutoffAt,[Globalization.CultureInfo]::InvariantCulture).ToUniversalTime()
if(($deadline-$workCutoff).TotalMinutes -ne 30 -or ($deadline-[DateTimeOffset]::UtcNow).TotalSeconds -gt 21602){throw 'E2E_STAGED_DEADLINE_INVALID'}
$privateDirectory=Resolve-RunPath $plan.persistence.privateDirectory
$progressDirectory=Resolve-RunPath $plan.persistence.progressDirectory
$killFile=Resolve-RunPath $plan.evaluationPermit.killFile
$armFile=Resolve-RunPath $plan.evaluationPermit.armFile
if([IO.Path]::GetDirectoryName($killFile) -ne $privateDirectory -or [IO.Path]::GetDirectoryName($armFile) -ne $privateDirectory){throw 'E2E_STAGED_CONTROL_SCOPE_INVALID'}
$summaryFile=Join-Path $privateDirectory 'summary.json'
$stopFiles=@('hard-stop.json','preserved-hard-stop.json','preserved-stop.json','preparation-stop.json') | ForEach-Object {Join-Path $privateDirectory $_}
[IO.Directory]::CreateDirectory($progressDirectory) | Out-Null
$logFile=Join-Path $progressDirectory 'supervisor.jsonl'
$session=[Guid]::NewGuid().ToString('N')
$nodeFile=(Get-Command node.exe -ErrorAction Stop).Source
$runnerFile=Join-Path $Workspace 'scripts/e2e-staged-run.mjs'
$attempt=0;$restarts=0;$ownsMutex=$false;$child=$null;$ownedStart=$null
$mutex=[Threading.Mutex]::new($false,('Local\HandoffStagedE2E-'+$PlanHash))
function Write-Event([string]$Event,[Nullable[int]]$ExitCode=$null,[Nullable[int]]$ChildPid=$null,[string]$Code=$null){
 $utc=[DateTime]::UtcNow;$perth=[TimeZoneInfo]::ConvertTimeBySystemTimeZoneId($utc,'W. Australia Standard Time')
 $row=[ordered]@{timestamp=$utc.ToString('o');timestampAwst=$perth.ToString('yyyy-MM-dd HH:mm:ss')+' AWST (Perth)';event=$Event;planHash=$PlanHash;stage=$plan.stage;session=$session;supervisorPid=$PID;attempt=$attempt;restarts=$restarts;childPid=$ChildPid;exitCode=$ExitCode;code=$Code;productionDispatchEnabled=$false}
 $bytes=[Text.Encoding]::UTF8.GetBytes(($row | ConvertTo-Json -Compress)+[Environment]::NewLine);$stream=[IO.File]::Open($logFile,[IO.FileMode]::Append,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
}
function Existing-Stop {
 if(Test-Path -LiteralPath $killFile){return 'E2E_KILLED'}
 foreach($file in $stopFiles){if(Test-Path -LiteralPath $file){return 'E2E_PRESERVED_HARD_STOP'}}
 return $null
}
function Assert-Runner {
 if((File-Hash $PlanFile) -ne $PlanHash){throw 'E2E_PLAN_HASH_CHANGED'}
 $expected=$plan.lockedSource.files.'scripts/e2e-staged-run.mjs'
 if($expected.mode -ne 'lf' -or $expected.hash -notmatch '^[a-f0-9]{64}$'){throw 'E2E_STAGED_RUNNER_SOURCE_REQUIRED'}
 $bytes=[IO.File]::ReadAllBytes($runnerFile);$text=[Text.Encoding]::UTF8.GetString($bytes).Replace("`r`n","`n");$sha=[Security.Cryptography.SHA256]::Create()
 try{$actual=([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($text)))).Replace('-','').ToLowerInvariant()}finally{$sha.Dispose()}
 if($actual -ne $expected.hash){throw 'E2E_SOURCE_CHANGED'}
}
function Read-Summary {
 if(-not (Test-Path -LiteralPath $summaryFile)){return $null}
 $saved=Get-Content -LiteralPath $summaryFile -Raw | ConvertFrom-Json
 if($saved.planHash -ne $PlanHash -or $saved.runId -ne $plan.runId){throw 'E2E_STAGED_SUMMARY_CHANGED'}
 return $saved
}
function Deadline-Kill {
 $row=[ordered]@{timestamp=[DateTime]::UtcNow.ToString('o');timestampAwst=([TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([DateTime]::UtcNow,'W. Australia Standard Time')).ToString('yyyy-MM-dd HH:mm:ss')+' AWST (Perth)';reason='STAGED_HARD_DEADLINE';planHash=$PlanHash;runId=$plan.runId;productionDispatchEnabled=$false}
 $stream=$null;try{$stream=[IO.File]::Open($killFile,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);$bytes=[Text.Encoding]::UTF8.GetBytes(($row|ConvertTo-Json -Compress)+[Environment]::NewLine);$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}catch{if(-not (Test-Path -LiteralPath $killFile)){throw 'E2E_STAGED_DEADLINE_KILL_WRITE_FAILED'}}finally{if($null -ne $stream){$stream.Dispose()}}
 Write-Event 'hard-deadline-marker'
}
function Stop-OwnedRunner {
 if(-not (Test-Path -LiteralPath $killFile)){throw 'E2E_STAGED_DEADLINE_KILL_REQUIRED'}
 if($null -eq $child -or $child.HasExited){return}
 try{$current=[Diagnostics.Process]::GetProcessById($child.Id)}catch [ArgumentException]{return}
 try{if($current.StartTime.ToUniversalTime() -ne $ownedStart -or $current.Path -ne $nodeFile){throw 'E2E_STAGED_RUNNER_OWNERSHIP_CHANGED'};Stop-Process -Id $child.Id -Force -ErrorAction Stop;Write-Event 'deadline-owned-runner-stopped' 2 $child.Id}finally{$current.Dispose()}
}
function Failure-Code([string]$File){
 if(-not (Test-Path -LiteralPath $File)){return $null}
 if((Get-Item -LiteralPath $File).Length -eq 0){return $null}
 foreach($line in @(Get-Content -LiteralPath $File -Tail 50)){
  try{$row=$line|ConvertFrom-Json;$reported=if($row.code){$row.code}else{$row.error};if($row.status -eq 'STOPPED' -and $reported -match '^[A-Z][A-Z_0-9]{0,99}$'){return [string]$reported}}catch{}
 }
 # Unexpected stderr is genuine breakage, never evidence for an automatic
 # replay. Its potentially sensitive raw content is never copied into this log.
 return 'E2E_STAGED_UNCLASSIFIED_STDERR'
}
try{
 try{$ownsMutex=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$ownsMutex=$true}
 if(-not $ownsMutex){throw 'E2E_STAGED_SUPERVISOR_ALREADY_RUNNING'}
 $env:CLOUD_BUDGET_USD='500';Write-Event 'supervisor-start'
 while($true){
  $stopped=Existing-Stop;if($stopped){Write-Event 'preserved-stop' 2 $null $stopped;exit 2}
  Assert-Runner
  $summary=Read-Summary
  if($summary -and $summary.status -eq 'COMPLETE'){Write-Event 'complete' 0;exit 0}
  if($summary -and $summary.status -eq 'WORK_CUTOFF'){Write-Event 'work-cutoff-complete' 0;exit 0}
  if($summary -and $summary.status -in @('HARD_STOPPED','FAILED')){Write-Event 'preserved-summary-stop' 2;exit 2}
  if([DateTimeOffset]::UtcNow -ge $deadline){Deadline-Kill;exit 2}
  if([DateTimeOffset]::UtcNow -ge $workCutoff){Write-Event 'work-cutoff-no-restart' 0;exit 0}
  if(-not (Test-Path -LiteralPath $armFile)){Write-Event 'not-armed' 2;exit 2}
  $arm=Get-Content -LiteralPath $armFile -Raw|ConvertFrom-Json
  if($arm.armed -ne $true -or $arm.runId -ne $plan.runId -or $arm.planHash -ne $PlanHash){Write-Event 'invalid-arm' 2;exit 2}
  $attempt++;$prefix='runner-'+$session+'-'+$attempt;$stdout=Join-Path $progressDirectory ($prefix+'.stdout.jsonl');$stderr=Join-Path $progressDirectory ($prefix+'.stderr.jsonl')
  $arguments=@('--max-old-space-size=8192','--disable-warning=ExperimentalWarning',('"'+$runnerFile+'"'),'--approved-staged','--plan',('"'+$PlanFile+'"'),'--hash',$PlanHash)
  $child=Start-Process -FilePath $nodeFile -ArgumentList $arguments -WorkingDirectory $Workspace -WindowStyle Hidden -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru
  $null=$child.Handle;$ownedStart=$child.StartTime.ToUniversalTime();Write-Event 'runner-start' $null $child.Id
  $killObserved=$false;$cutoffObserved=$false;$deadlineObserved=$false;$graceUntil=$null
  while(-not $child.HasExited){
   Start-Sleep -Seconds 1;$child.Refresh();$now=[DateTimeOffset]::UtcNow
   if(-not $cutoffObserved -and $now -ge $workCutoff){$cutoffObserved=$true;Write-Event 'work-cutoff-observed' $null $child.Id}
   if(-not $deadlineObserved -and $now -ge $deadline){$deadlineObserved=$true;Deadline-Kill;$graceUntil=$now.AddSeconds(20)}
   if(-not $killObserved -and (Test-Path -LiteralPath $killFile)){$killObserved=$true;Write-Event 'kill-observed' $null $child.Id}
   # Only this supervisor's exact Node process can be stopped, only after the
   # deadline marker is durable and twenty seconds of checkpoint drain grace.
   if($deadlineObserved -and -not $child.HasExited -and $now -ge $graceUntil){Stop-OwnedRunner;$child.WaitForExit();break}
  }
  $child.WaitForExit();$result=$child.ExitCode;if($null -eq $result){throw 'E2E_STAGED_EXIT_CODE_UNAVAILABLE'}
  Write-Event 'runner-exit' $result $child.Id
  $stopped=Existing-Stop;if($stopped){Write-Event 'stopped-for-review' $result $child.Id $stopped;exit 2}
  $summary=Read-Summary
  if($summary -and $summary.status -eq 'COMPLETE'){Write-Event 'complete' 0;exit 0}
  if($summary -and $summary.status -eq 'WORK_CUTOFF'){Write-Event 'work-cutoff-complete' 0;exit 0}
  if($result -eq 0){Write-Event 'unexpected-clean-exit-without-summary' 2;exit 2}
  $failure=Failure-Code $stderr
  if($failure -or ($summary -and $summary.status -in @('HARD_STOPPED','FAILED'))){Write-Event 'genuine-breakage' $result $null $failure;exit 2}
  if($restarts -ge 3){Write-Event 'abrupt-retry-limit' $result;exit 2}
  $restarts++;Write-Event 'abrupt-resume-backoff' $result
  $delay=@(5,15,30)[$restarts-1]
  for($wait=0;$wait -lt $delay;$wait++){
   if(Existing-Stop){Write-Event 'backoff-stop' 2;exit 2}
   if([DateTimeOffset]::UtcNow -ge $deadline){Deadline-Kill;exit 2}
   if([DateTimeOffset]::UtcNow -ge $workCutoff){Write-Event 'work-cutoff-no-restart' 0;exit 0}
   Start-Sleep -Seconds 1
  }
 }
}catch{
 if($ownsMutex){try{Write-Event 'supervisor-genuine-breakage' 2}catch{}}
 [Console]::Error.WriteLine('{"status":"STOPPED","code":"E2E_STAGED_SUPERVISOR_BREAKAGE","productionDispatchEnabled":false}')
 exit 2
}finally{
 if($ownsMutex){$mutex.ReleaseMutex()}
 $mutex.Dispose()
}
