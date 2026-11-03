param([string]$RepoRoot,[string]$NodeBinary)
$ErrorActionPreference='Stop'
$env:PSModulePath=(Join-Path $PSHOME 'Modules')+';'+(Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\Modules')
Import-Module Microsoft.PowerShell.Management,Microsoft.PowerShell.Utility -ErrorAction Stop
Set-Location -LiteralPath $RepoRoot
$folder=Join-Path $RepoRoot '.logs\stack-20261102'
New-Item -ItemType Directory -Force -Path $folder|Out-Null
function Save-Status([string]$Status,[int]$Runner=0,[string]$Code=''){
 $time=[TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([DateTime]::UtcNow,'W. Australia Standard Time').ToString('yyyy-MM-dd HH:mm:ss')+' AWST (Perth)'
 @{status=$Status;phase='PART_A_LOCAL_STACK_COMPARISON';timestampAwst=$time;supervisorPid=$PID;runnerPid=$Runner;code=$Code;productionDispatchEnabled=$false;metaApiCalls=0;cloudCalls=0}|ConvertTo-Json -Compress|Set-Content -LiteralPath (Join-Path $folder 'supervisor.json') -Encoding utf8
}
try{
 for($attempt=0;$attempt -lt 12;$attempt++){
  $settings=[System.Diagnostics.ProcessStartInfo]::new();$settings.FileName=$NodeBinary;$settings.Arguments='scripts/stack-study-run.mjs --run';$settings.WorkingDirectory=$RepoRoot;$settings.UseShellExecute=$false;$settings.CreateNoWindow=$true;$settings.RedirectStandardOutput=$true;$settings.RedirectStandardError=$true;$settings.EnvironmentVariables.Clear()
  foreach($name in @('SystemRoot','WINDIR','PATH','USERPROFILE','LOCALAPPDATA','APPDATA','TEMP','TMP','COMSPEC','CUDA_PATH','ProgramFiles','ProgramW6432','HOMEDRIVE','HOMEPATH')){$v=[Environment]::GetEnvironmentVariable($name);if($v){$settings.EnvironmentVariables[$name]=$v}}
  $settings.EnvironmentVariables['HANDOFF_ENV_SOURCE']='process-only';$settings.EnvironmentVariables['HANDOFF_META_API_PAUSED']='true'
  $p=[System.Diagnostics.Process]::Start($settings)
  # Drain both pipes asynchronously; no inherited pipe keeps a launcher alive.
  $stdout=$p.StandardOutput.ReadToEndAsync();$stderr=$p.StandardError.ReadToEndAsync()
  Save-Status 'RUNNING' $p.Id
  while(-not $p.WaitForExit(30000)){Save-Status 'RUNNING' $p.Id}
  $outText=$stdout.GetAwaiter().GetResult();$errText=$stderr.GetAwaiter().GetResult()
  # Runner stdout is metadata-only. Raw stderr is deliberately not persisted.
  [System.IO.File]::WriteAllText((Join-Path $folder ('worker-'+$attempt+'.metadata.log')),$outText)
  if(Test-Path -LiteralPath (Join-Path $folder 'COMPLETE.json')){Save-Status 'COMPLETE';exit 0}
  if(Test-Path -LiteralPath (Join-Path $folder 'stop.json')){$stop=Get-Content -LiteralPath (Join-Path $folder 'stop.json') -Raw|ConvertFrom-Json;if($stop.hardStop){Save-Status 'HARD_STOPPED' 0 $stop.code;exit 2}}
  if($p.ExitCode -eq 0){Save-Status 'FINISHED';exit 0}
  Save-Status 'RESUMING_INFRA_CHECKPOINT' 0 'LOCAL_WORKER_NONZERO';Start-Sleep -Seconds 15
 }
 Save-Status 'INFRA_RETRIES_EXHAUSTED' 0 'STACK_WORKER_RETRIES_EXHAUSTED'
}catch{Save-Status 'STOPPED' 0 $(if($_.Exception.Message -match '^[A-Z][A-Z0-9_]+$'){$_.Exception.Message}else{'STACK_SUPERVISOR_INFRA_ERROR'})}
