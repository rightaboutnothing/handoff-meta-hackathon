import {readFile,lstat,realpath} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';
import os from 'node:os';
import {sha256} from '../rag/receipts.mjs';

const exec=promisify(execFile),fail=code=>{throw Object.assign(new Error(code),{code});};
const hashFile=async file=>{const hash=createHash('sha256');for await(const bytes of createReadStream(file))hash.update(bytes);return hash.digest('hex');};

export function assertMetaRewriteStudyPinnedListener(value){
 if(!value||value.listeners!==1||value.allListeningPinned!==true||value.trayRunning!==false||value.setupRunning!==false)fail('META_REWRITE_STUDY_PINNED_LISTENER_REQUIRED');
 return true;
}

/** Read-only proof of the actual Windows demo runtime, not just its receipt.
 * Only bounded hardware metadata and hashes leave this function. No updater,
 * model prediction, credentials, process command lines or server logs are read.
 */
export async function verifyMetaRewriteStudyRuntimePin(pin){
 if(process.platform!=='win32'||pin?.version!=='0.40.13'||pin.autoUpdateEnabled!==false||pin.trayStartupDisabled!==true)fail('META_REWRITE_STUDY_RUNTIME_PIN_REQUIRED');
 const localAppData=process.env.LOCALAPPDATA??path.join(os.homedir(),'AppData','Local'),base=path.join(localAppData,'Handoff','ollama-pins'),runtime=path.join(base,'0.40.13'),state=path.join(base,'demo-pin-state'),exe=path.join(runtime,'ollama.exe');
 if((await lstat(exe)).isSymbolicLink()||await hashFile(exe)!==pin.binarySha256)fail('META_REWRITE_STUDY_BINARY_CHANGED');
 const manifestBytes=await readFile(path.join(state,'library-sha256.json'));
 if(sha256(manifestBytes)!==pin.libraryManifestSha256)fail('META_REWRITE_STUDY_LIBRARY_MANIFEST_CHANGED');
 const manifest=JSON.parse(manifestBytes.toString('utf8').replace(/^\uFEFF/,'')),entries=Object.entries(manifest);
 if(entries.length!==pin.libraryFiles)fail('META_REWRITE_STUDY_LIBRARY_COUNT_CHANGED');
 const actualRuntime=await realpath(runtime);
 for(let index=0;index<entries.length;index+=4)await Promise.all(entries.slice(index,index+4).map(async([name,expected])=>{
  const file=path.resolve(runtime,name),relative=path.relative(runtime,file);if(!relative||relative.startsWith('..')||path.isAbsolute(relative)||!/^[a-f0-9]{64}$/.test(expected))fail('META_REWRITE_STUDY_LIBRARY_PATH_INVALID');
  const stat=await lstat(file),real=await realpath(file),realRelative=path.relative(actualRuntime,real);if(!stat.isFile()||stat.isSymbolicLink()||realRelative.startsWith('..')||path.isAbsolute(realRelative)||await hashFile(file)!==expected)fail('META_REWRITE_STUDY_LIBRARY_CHANGED');
 }));
 const script="$ErrorActionPreference='Stop'; $expected=[IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'Handoff\\ollama-pins\\0.40.13\\ollama.exe')); $connections=@(Get-NetTCPConnection -LocalPort 11434 -State Listen -ErrorAction Stop); $owners=@($connections | Select-Object -ExpandProperty OwningProcess -Unique); $matched=@($owners | ForEach-Object { (Get-Process -Id $_ -ErrorAction Stop).Path } | Where-Object { $_ -eq $expected }); [ordered]@{listeners=$owners.Count;allListeningPinned=($owners.Count -gt 0 -and $matched.Count -eq $owners.Count);trayRunning=(@(Get-Process -Name 'ollama app' -ErrorAction SilentlyContinue).Count -gt 0);setupRunning=(@(Get-Process -Name 'OllamaSetup*' -ErrorAction SilentlyContinue).Count -gt 0)} | ConvertTo-Json -Compress";
 let listener;try{listener=JSON.parse((await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,maxBuffer:128*1024})).stdout);}catch{fail('META_REWRITE_STUDY_PINNED_PROCESS_UNAVAILABLE');}
 assertMetaRewriteStudyPinnedListener(listener);
 let gpu=[],gpuMetadataAvailable=false;
 try{
  const result=await exec('nvidia-smi',['--query-gpu=name,memory.total','--format=csv,noheader,nounits'],{windowsHide:true,maxBuffer:128*1024});
  gpu=result.stdout.trim().split(/\r?\n/).filter(Boolean).map(line=>{const values=line.split(',').map(part=>part.trim()),memoryMiB=Number(values.at(-1));if(values.length!==2||!Number.isFinite(memoryMiB)||memoryMiB<=0||values[0].length>160||!/^[A-Za-z0-9 ()_.+-]+$/.test(values[0]))fail('META_REWRITE_STUDY_HARDWARE_METADATA_INVALID');return{name:values[0],memoryMiB};});gpuMetadataAvailable=gpu.length>0;
 }catch{gpu=[];}
 return{version:pin.version,binarySha256:pin.binarySha256,libraryManifestSha256:pin.libraryManifestSha256,verifiedLibraryFiles:entries.length,pinnedListenerVerified:true,trayRunning:false,setupRunning:false,hardware:{profile:'SMB-class workstation',cpu:os.cpus()[0]?.model??null,ramGiB:Number((os.totalmem()/2**30).toFixed(2)),gpu,gpuMetadataAvailable}};
}
