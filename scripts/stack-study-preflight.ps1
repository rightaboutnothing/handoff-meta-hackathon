param([string]$RepoRoot=(Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference='Stop'
$env:PSModulePath=(Join-Path $PSHOME 'Modules')+';'+(Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\Modules')
Import-Module Microsoft.PowerShell.Management,Microsoft.PowerShell.Utility,NetTCPIP -ErrorAction Stop
$pin=Join-Path $env:LOCALAPPDATA 'Handoff\ollama-pins\0.40.13\ollama.exe'
$log=Join-Path $RepoRoot '.logs\stack-20261102'
New-Item -ItemType Directory -Force -Path $log|Out-Null
if((Get-FileHash -LiteralPath $pin -Algorithm SHA256).Hash.ToLowerInvariant() -ne 'c1cca2937421d78877d5961746d25e33acd62e194d881f90fb63dca7f3e10f41'){throw 'PINNED_BINARY_CHANGED'}
$listeners=@(Get-NetTCPConnection -LocalPort 11434 -State Listen -ErrorAction SilentlyContinue)
foreach($listener in $listeners){if((Get-Process -Id $listener.OwningProcess).Path -ne $pin){throw 'PORT_HELD_BY_OTHER_RUNTIME'}}
if(-not $listeners.Count){
 $s=[System.Diagnostics.ProcessStartInfo]::new();$s.FileName=$pin;$s.Arguments='serve';$s.WorkingDirectory=Split-Path -Parent $pin;$s.UseShellExecute=$false;$s.CreateNoWindow=$true;$s.EnvironmentVariables.Clear()
 foreach($name in @('SystemRoot','WINDIR','PATH','USERPROFILE','LOCALAPPDATA','APPDATA','TEMP','TMP','COMSPEC','CUDA_PATH','ProgramFiles','ProgramW6432','HOMEDRIVE','HOMEPATH')){$v=[Environment]::GetEnvironmentVariable($name);if($v){$s.EnvironmentVariables[$name]=$v}}
 $s.EnvironmentVariables['OLLAMA_HOST']='127.0.0.1:11434';$s.EnvironmentVariables['OLLAMA_NO_CLOUD']='1';$s.EnvironmentVariables['OLLAMA_DEBUG']='false';$s.EnvironmentVariables['OLLAMA_KEEP_ALIVE']='2h';$s.EnvironmentVariables['OLLAMA_MAX_LOADED_MODELS']='2';$s.EnvironmentVariables['OLLAMA_NUM_PARALLEL']='1'
 $server=[System.Diagnostics.Process]::Start($s)
}else{$server=Get-Process -Id $listeners[0].OwningProcess}
for($i=0;$i -lt 10;$i++){try{$version=Invoke-RestMethod 'http://127.0.0.1:11434/api/version' -TimeoutSec 10;if($version.version -ne '0.40.13'){throw 'PINNED_VERSION_CHANGED'};break}catch{if($i -eq 9){throw};Start-Sleep -Seconds 2}}
$hardware=@{cpu=(Get-CimInstance Win32_Processor|Select-Object -First 1 -ExpandProperty Name);ramBytes=[long](Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory;gpu=@(Get-CimInstance Win32_VideoController|ForEach-Object{@{name=$_.Name;driverVersion=$_.DriverVersion}})}
$receipt=@{status='RUNTIME_VERIFIED';timestampAwst=[TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([DateTime]::UtcNow,'W. Australia Standard Time').ToString('yyyy-MM-dd HH:mm:ss')+' AWST (Perth)';pid=$server.Id;version=$version.version;binarySha256='c1cca2937421d78877d5961746d25e33acd62e194d881f90fb63dca7f3e10f41';keepAlive='2h';maxLoadedModels=2;parallel=1;productionDispatchEnabled=$false;metaApiCalls=0;cloudCalls=0;originalRunPausePreserved=(Test-Path -LiteralPath (Join-Path (Split-Path -Parent $RepoRoot) 'Handoff-private\overnight-20261102\overnight-20261102\KILL'));hardware=$hardware}
$receipt|ConvertTo-Json -Depth 5|Set-Content -LiteralPath (Join-Path $log 'runtime.json') -Encoding utf8
$receipt|ConvertTo-Json -Depth 5 -Compress
