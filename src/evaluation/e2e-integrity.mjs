import {readFile,readdir,lstat,realpath} from 'node:fs/promises';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {sha256} from '../rag/receipts.mjs';
import {assertE2eDataIntegrity,e2eCanonicalMetadata} from './e2e-data.mjs';
import {e2eRegistryHash} from './e2e-policy.mjs';
import {verifyMetaRewriteStudyRuntimePin} from './meta-rewrite-study-runtime.mjs';
import {assertE2eSmokeCarryForward} from './e2e-budget.mjs';

const fail=code=>Object.assign(new Error(code),{code}),exec=promisify(execFile);
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const excluded=new Set(['config/e2e-plan.json']);
const roots=['src','scripts','config','tests'];
async function regular(file){const stat=await lstat(file);if(!stat.isFile()||stat.isSymbolicLink())throw fail('E2E_INTEGRITY_REGULAR_FILE_REQUIRED');return readFile(await realpath(file));}
async function sourceNames(root){
 const names=[];
 const walk=async relative=>{for(const entry of(await readdir(path.join(root,relative),{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){const name=relative+'/'+entry.name;if(entry.isSymbolicLink())throw fail('E2E_INTEGRITY_SOURCE_SYMLINK');if(entry.isDirectory())await walk(name);else if(/\.(?:mjs|cjs|js|ts|tsx|py|json|yaml|yml|ps1)$/.test(name)&&!excluded.has(name))names.push(name);}};
 for(const name of roots)await walk(name);
 for(const name of ['package.json','package-lock.json','.gitignore']){await regular(path.join(root,name));names.push(name);}
 return[...new Set(names)].sort();
}
/** Capture the source before the final plan is sealed. The plan is separately
 * bound by its raw hash, avoiding a self-referential hash in lockedSource. */
export async function captureE2eSource({root=process.cwd()}={}){
 const files={};for(const name of await sourceNames(root)){const raw=await regular(path.join(root,name)),mode=/\.(?:json|yaml|yml)$/.test(name)?'raw':'lf';files[name]={hash:sha256(mode==='lf'?raw.toString('utf8').replace(/\r\n/g,'\n'):raw),mode};}
 return{schemaVersion:1,hash:sha256(files),files};
}
export async function assertE2eSource({root=process.cwd(),source}={}){
 if(source?.schemaVersion!==1||!hash(source.hash)||!source.files||sha256(source.files)!==source.hash)throw fail('E2E_INTEGRITY_SOURCE_DESCRIPTOR_INVALID');
 if(sha256(await sourceNames(root))!==sha256(Object.keys(source.files).sort()))throw fail('E2E_SOURCE_CHANGED');
 for(const[name,expected]of Object.entries(source.files)){if(!['raw','lf'].includes(expected.mode)||!hash(expected.hash))throw fail('E2E_INTEGRITY_SOURCE_DESCRIPTOR_INVALID');const raw=await regular(path.join(root,name));if(sha256(expected.mode==='lf'?raw.toString('utf8').replace(/\r\n/g,'\n'):raw)!==expected.hash)throw fail('E2E_SOURCE_CHANGED');}
 return true;
}
const contentKeys=new Set(['text','question','answer','content','prompt','messages','sourceText','privateValues','private_values','piiSeeds','seedChecks','releasePermit','checkPermit','prepared','checked','originalText','redactedText','rawInput','localContext','apiKey','authorization','headers','requestBody','responseBody']);
export function assertE2ePublicMetadata(value){
 const visit=(node,parentKey)=>{
  if(typeof node==='string'){if(/\b(?:sk-[A-Za-z0-9_-]{24,}|hf_[A-Za-z0-9]{24,}|AIza[A-Za-z0-9_-]{25,})\b/.test(node))throw fail('E2E_SCANNER_HIT');return;}
  if(Array.isArray(node)){node.forEach(child=>visit(child,undefined));return;}
  if(node&&typeof node==='object')for(const[key,child]of Object.entries(node)){
   // This is the known PII-stage count, never a question-content exception.
   // Array elements and intervening objects cannot inherit this namespace.
   if(key==='question'&&parentKey==='piiCounts'){if(!Number.isSafeInteger(child)||child<0)throw fail('E2E_PUBLIC_CONTENT_FORBIDDEN');continue;}
   if(contentKeys.has(key))throw fail('E2E_PUBLIC_CONTENT_FORBIDDEN');visit(child,key);
  }
 };
 visit(value);return true;
}
function same(left,right,code){if(sha256(left)!==sha256(right))throw fail(code);}
export function assertE2eLockedSettings(plan){
 if(plan?.status!=='LOCKED'||plan.authorization?.cloudEvaluationApproved!==true||plan.authorization.hardCapUsd!==500||plan.authorization.productionEnablementApproved!==false||plan.authorization.pushApproved!==false||plan.evaluationPermit?.productionDispatchEnabled!==false||plan.evaluationPermit.productionKillSwitchOn!==true)throw fail('E2E_INTEGRITY_PLAN_NOT_LOCKED');
 const settings={ollamaVersion:'0.40.13',temperature:0,seed:20261027,contextTokens:4096,keepAlive:-1,rewriteMaxTokens:512,inspectionMaxTokens:256,applicationMaxTokens:1024,metaGuardMaxTokens:40,googleGuardMaxTokens:192,maxCloudOutputTokens:768,reasoningEffort:'medium',sdkRetries:0,maxTransientAttempts:3,parallelCloudCalls:1};
 for(const[key,value]of Object.entries(settings))if(plan.settings?.[key]!==value)throw fail('E2E_INTEGRITY_SETTINGS_CHANGED');
 if(!Number.isSafeInteger(plan.settings.ollamaPid)||plan.settings.ollamaPid<=0||plan.runtimeReference?.pid!==plan.settings.ollamaPid)throw fail('E2E_INTEGRITY_SETTINGS_CHANGED');
 if(plan.stage7?.maximumObservedSafeFalseBlockRate!==.05||plan.stage7.maximumBlocksPerRepeatOf74!==3||plan.stage7.standaloneRunAllowed!==false)throw fail('E2E_INTEGRITY_STAGE7_GATE_CHANGED');
 if(plan.dataset?.itemRecords!==8365||plan.dataset.pipelineObservations!==50190||plan.dataset.repeatsPerItem!==3||plan.dataset.lenses!==2||!hash(plan.dataset.registryHash))throw fail('E2E_INTEGRITY_DATASET_DESCRIPTOR_INVALID');
 const expected=[{id:'meta',preparationModel:'llama3.2:3b',inspectionModel:'llama3.2:3b',applicationModel:'llama3.2:3b',guardModel:'llama-guard3:8b',promptGuard:'86m',promptGuardThreshold:.5,cloudProvider:'muse-spark',cloudModel:'muse-spark-1.3'},{id:'google',preparationModel:'gemma3:4b',inspectionModel:'gemma3:4b',applicationModel:'gemma3:4b',guardModel:'shieldgemma:2b',promptGuard:null,cloudProvider:'gemini',cloudModel:'gemini-3.1-flash-lite'}];
 if(!Array.isArray(plan.pipelines)||plan.pipelines.length!==2)throw fail('E2E_INTEGRITY_LENS_CHANGED');for(const row of expected){const actual=plan.pipelines.find(value=>value.id===row.id);for(const[key,value]of Object.entries(row))if(actual?.[key]!==value)throw fail('E2E_INTEGRITY_LENS_CHANGED');}
 return true;
}
/** Mandatory outer integrity authority. It grants no cloud transport authority;
 * the independent evaluation permit still gates every actual request. */
export async function createE2eIntegrity({root=process.cwd(),plan,planHash,data,budget,dependencies={}}={}){
 root=path.resolve(root);await assertE2eSmokeCarryForward({root,budget,expected:plan?.carryForward});if(budget&&(await budget.status()).carryForward&&!plan?.carryForward)throw fail('E2E_INTEGRITY_CARRY_FORWARD_REQUIRED');assertE2eLockedSettings(plan);if(!hash(planHash)||!data||!plan.lockedSource||!hash(plan.selection?.sha256)||!plan.runtimeReference)throw fail('E2E_INTEGRITY_DESCRIPTOR_REQUIRED');
 const moduleName='src/evaluation/e2e-integrity.mjs';if(plan.integrity?.module!==moduleName||!hash(plan.integrity.sha256)||sha256(await regular(path.join(root,moduleName)))!==plan.integrity.sha256||!plan.lockedSource.files?.[moduleName])throw fail('E2E_INTEGRITY_MODULE_CHANGED');
 const planFile=path.join(root,'config/e2e-plan.json'),selectionFile=path.resolve(root,plan.selection.file),pin=JSON.parse((await regular(path.join(root,'config/ollama-demo-pin.json'))).toString('utf8')),runtime=structuredClone(plan.runtimeReference),initialHash=sha256(plan),initialDataHash=sha256(data.canonicalMetadata);
 if(runtime.version!=='0.40.13'||runtime.pid!==plan.settings.ollamaPid||!Array.isArray(runtime.expectedDigests)||!hash(runtime.privacyVersionsHash)||!hash(runtime.promptGuard86MetadataHash)||['llama3.2:3b','llama-guard3:8b','gemma3:4b','shieldgemma:2b','nomic-embed-text:v1.5'].some(modelId=>!runtime.expectedDigests.some(row=>row.modelId===modelId&&hash(row.digest))))throw fail('E2E_INTEGRITY_RUNTIME_REFERENCE_INVALID');
 const assertIntegrity=async()=>{
  await assertE2eSmokeCarryForward({root,budget,expected:plan.carryForward});
  same(plan,JSON.parse((await regular(planFile)).toString('utf8')),'E2E_PLAN_CHANGED');if(sha256(plan)!==initialHash||sha256(await regular(planFile))!==planHash)throw fail('E2E_PLAN_HASH_CHANGED');
  await assertE2eSource({root,source:plan.lockedSource});
  const lockRaw=await regular(selectionFile);if(sha256(lockRaw)!==plan.selection.sha256)throw fail('E2E_SELECTION_SOURCE_CHANGED');const lock=JSON.parse(lockRaw.toString('utf8'));
  if(!['ARM_A_V2_LOCKED','UNCHANGED_ARM_A'].includes(lock.status)||lock.safeFalseBlockLimit!==.05||lock.promptGuardThreshold!==.5||lock.guardCategories!=='S1-S14'||lock.productionDispatchEnabled!==false||lock.productionKillSwitchOn!==true||lock.cloudPermissionGranted!==false||lock.profile!==plan.selection.profile||lock.implementation!==plan.selection.implementation)throw fail('E2E_SELECTION_LOCK_INVALID');
  const live=JSON.parse((await regular(path.join(root,'config/live-muse.json'))).toString('utf8')),privacy=JSON.parse((await regular(path.join(root,'config/stage6b.json'))).toString('utf8'));if(live.killSwitch!==true||privacy.cloudDispatchEnabled!==false)throw fail('E2E_PRODUCTION_DISPATCH_CHANGED');
  await(dependencies.assertDataIntegrity??assertE2eDataIntegrity)(data);
  if(sha256(data.canonicalMetadata)!==initialDataHash||e2eRegistryHash(e2eCanonicalMetadata(data.items))!==plan.dataset.registryHash)throw fail('E2E_INPUT_SOURCE_CHANGED');
  if(data.contextManifestHash!==plan.dataset.contextManifestHash||data.contextSecurityHash!==plan.dataset.contextSecurityHash)throw fail('E2E_CONTEXT_SOURCE_CHANGED');
  return true;
 };
 const verifyRuntime=async()=>{
  await assertIntegrity();const result=await(dependencies.verifyPinnedRuntime??verifyMetaRewriteStudyRuntimePin)(pin);
  const script="$ErrorActionPreference='Stop'; $p=@(Get-NetTCPConnection -LocalPort 11434 -State Listen -ErrorAction Stop | Select-Object -ExpandProperty OwningProcess -Unique); [ordered]@{pid=if($p.Count -eq 1){$p[0]}else{0}} | ConvertTo-Json -Compress";
  const listener=dependencies.listener?await dependencies.listener():JSON.parse((await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,maxBuffer:131072})).stdout);if(listener.pid!==runtime.pid)throw fail('E2E_RUNTIME_PID_CHANGED');
  if(plan.runtimeHardwareHash&&sha256(result.hardware)!==plan.runtimeHardwareHash)throw fail('E2E_RUNTIME_HARDWARE_CHANGED');return{...result,pid:runtime.pid,localModels:runtime.expectedDigests};
 };
 await assertIntegrity();return Object.freeze({assertIntegrity,assertPublicMetadata:assertE2ePublicMetadata,verifyRuntime,runtime:Object.freeze(runtime)});
}
