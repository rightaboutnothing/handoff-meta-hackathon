import {readFile} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';
import {sha256} from '../rag/receipts.mjs';
import {verifyMetaRewriteStudyRuntimePin} from './meta-rewrite-study-runtime.mjs';
import {loadStage7RecheckInputs} from './stage7-recheck-io.mjs';
import {stableStage6fMetadata} from './stage6f-runner.mjs';

const exec=promisify(execFile),fail=code=>Object.assign(new Error(code),{code});
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const integer=value=>Number.isSafeInteger(value)&&value>=0;
const chatModels=['llama3.2:3b','llama-guard3:8b','gemma3:4b','shieldgemma:2b'];
const embeddingModel='nomic-embed-text:v1.5',chatText='Reply OK.',embeddingText='Public local embedding readiness check.';
const baselineSource='e91247dcdeaa00d5a193cdbbcccf1e49c10c28943089205b50eac28a05ac4d89';
export const E2E_PREFLIGHT_REFERENCE_FILES=Object.freeze({
 provenance:Object.freeze({file:'results/2026-10-30-stage9a-stage6f-r2-ollama04013-v2/provenance.json',sha256:'c1f915bf9958f90da67ab506e5ac5b1aa58c610205e3cbb670749fcb0af5cb27'}),
 embedding:Object.freeze({file:'results/2026-10-28-stage2-complete-retrieval/report.json',sha256:'533ccb926b26730edf791c679689ca8e52fb731506150b7dba74d448482a445f'})
});
const embeddingDigest='0a109f422b47e3a30ba2b10eca18548e944e8a23073ee3f3e947efcf3c45e59f';
let active=null;

/** Select only requested public model metadata, rejecting ambiguous historical
 * evidence instead of silently taking the first recursively found record. */
export function extractE2eReferenceDigests(value,modelIds){
 const found=new Map(modelIds.map(modelId=>[modelId,new Set()]));
 const walk=node=>{if(Array.isArray(node)){for(const child of node)walk(child);return;}if(!node||typeof node!=='object')return;const modelId=node.modelId??node.name;if(found.has(modelId)&&Object.hasOwn(node,'digest')){if(!digest(node.digest))throw fail('E2E_PREFLIGHT_REFERENCE_DIGEST_INVALID');found.get(modelId).add(node.digest);}for(const child of Object.values(node))if(child&&typeof child==='object')walk(child);};walk(value);
 return modelIds.map(modelId=>{const values=[...found.get(modelId)];if(values.length!==1)throw fail('E2E_PREFLIGHT_REFERENCE_DIGEST_AMBIGUOUS');return{modelId,digest:values[0]};});
}

async function historicalReferences({root}){
 const out={hashes:{}};for(const[key,reference]of Object.entries(E2E_PREFLIGHT_REFERENCE_FILES)){const bytes=await readFile(path.join(root,reference.file));if(sha256(bytes)!==reference.sha256)throw fail('E2E_PREFLIGHT_HISTORICAL_REFERENCE_CHANGED');try{out[key]=JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''));}catch{throw fail('E2E_PREFLIGHT_HISTORICAL_REFERENCE_INVALID');}out.hashes[key]=reference.sha256;}return out;
}
async function pinnedPid(){
 const script="$ErrorActionPreference='Stop'; $p=@(Get-NetTCPConnection -LocalPort 11434 -State Listen -ErrorAction Stop | Select-Object -ExpandProperty OwningProcess -Unique); [ordered]@{pid=if($p.Count -eq 1){$p[0]}else{0}} | ConvertTo-Json -Compress";
 try{return JSON.parse((await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,maxBuffer:128*1024})).stdout);}catch{throw fail('E2E_PREFLIGHT_PINNED_PID_UNAVAILABLE');}
}
function boundedHardware(value){
 const text=value=>typeof value==='string'&&value.length<=180&&/^[A-Za-z0-9 ()_.+\-]+$/.test(value)?value.trim():null;
 if(!value||!text(value.cpu)||!Number.isFinite(value.ramGiB)||value.ramGiB<=0||!Array.isArray(value.gpu))throw fail('E2E_PREFLIGHT_HARDWARE_UNAVAILABLE');
 return{profile:'SMB-class workstation',cpu:text(value.cpu),ramGiB:value.ramGiB,gpu:value.gpu.map(row=>{if(!text(row.name)||!Number.isFinite(row.memoryMiB)||row.memoryMiB<=0)throw fail('E2E_PREFLIGHT_HARDWARE_INVALID');return{name:text(row.name),memoryMiB:row.memoryMiB};}),gpuMetadataAvailable:value.gpuMetadataAvailable===true};
}
function fence(fetchImpl,{loadModels}){
 if(active)throw fail('E2E_PREFLIGHT_CONCURRENT_DENIED');const original=globalThis.fetch,owner=Symbol('e2e-preflight'),counts={metadataRequests:0,chatWarmups:0,embeddingWarmups:0,blockedRequests:0},loaded=new Set();let embedded=false,fatal=null;active=owner;
 const deny=()=>{counts.blockedRequests++;fatal??=fail('E2E_PREFLIGHT_NETWORK_DENIED');throw fatal;};
 const wrapped=async(input,options={})=>{if(fatal)throw fatal;let request,url,body;try{request=new Request(input,options);url=new URL(request.url);}catch{return deny();}
  if(url.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||url.port!=='11434'||url.username||url.password||url.search||url.hash||[...request.headers.keys()].some(key=>!['content-type'].includes(key)))return deny();
  if(request.method==='GET'&&['/api/version','/api/tags'].includes(url.pathname)&&request.body===null){counts.metadataRequests++;return fetchImpl(request,{redirect:'error'});}
  if(!loadModels||request.method!=='POST')return deny();try{body=JSON.parse(await request.clone().text());}catch{return deny();}
  if(url.pathname==='/api/chat'){
   const optionsExpected={temperature:0,seed:20261027,num_ctx:4096,num_predict:3};
   if(!chatModels.includes(body?.model)||loaded.has(body.model)||sha256(body)!==sha256({model:body.model,messages:[{role:'user',content:chatText}],stream:false,keep_alive:-1,options:optionsExpected}))return deny();
   loaded.add(body.model);counts.chatWarmups++;return fetchImpl(request,{redirect:'error'});
  }
  if(url.pathname==='/api/embed'&&!embedded&&sha256(body)===sha256({model:embeddingModel,input:embeddingText,truncate:false,keep_alive:-1})){embedded=true;counts.embeddingWarmups++;return fetchImpl(request,{redirect:'error'});}
  return deny();
 };globalThis.fetch=wrapped;
 return{status:()=>({...counts}),assert(){if(fatal)throw fatal;if(active!==owner||globalThis.fetch!==wrapped)throw fail('E2E_PREFLIGHT_FENCE_CHANGED');},restore(){const changed=active!==owner||globalThis.fetch!==wrapped;globalThis.fetch=original;active=null;if(changed)throw fail('E2E_PREFLIGHT_FENCE_CHANGED');}};
}

/** Execute only after development selection and before shared context creation.
 * No credentials are read. All injected dependencies are trusted unit-test or
 * orchestrator adapters; default execution verifies the unchanged old source
 * and historical public bytes. This function never persists a receipt. */
export async function collectE2eRuntimeReference({root,loadModels=true,expectedPid=37852,dependencies={}}={}){
 if(typeof root!=='string'||!root||typeof loadModels!=='boolean'||!Number.isSafeInteger(expectedPid)||expectedPid<1)throw fail('E2E_PREFLIGHT_ARGUMENTS_INVALID');root=path.resolve(root);
 const environment=dependencies.environment??process.env;if(environment.CLOUD_BUDGET_USD!==undefined)throw fail('E2E_PREFLIGHT_CLOUD_BUDGET_MUST_BE_UNSET');
 const read=dependencies.readFile??readFile;let patterns,pg,network,result,caught;
 try{
  network=fence(dependencies.fetchImpl??globalThis.fetch.bind(globalThis),{loadModels});
  const inputs=await(dependencies.loadInputs??loadStage7RecheckInputs)(root);if(inputs?.source?.hash!==baselineSource||!inputs.frame?.pin||!digest(inputs.frame?.referenceEnvironment?.privacyVersionsHash)||!digest(inputs.frame?.referenceEnvironment?.promptGuardMetadataHash)||!inputs.expectedPromptGuard86)throw fail('E2E_PREFLIGHT_BASELINE_CHANGED');
  const references=await(dependencies.loadHistoricalReferences??historicalReferences)({root});for(const[key,reference]of Object.entries(E2E_PREFLIGHT_REFERENCE_FILES))if(references?.hashes?.[key]!==reference.sha256)throw fail('E2E_PREFLIGHT_HISTORICAL_REFERENCE_CHANGED');
  const expectedDigests=[...extractE2eReferenceDigests(references.provenance,chatModels),...extractE2eReferenceDigests(references.embedding,[embeddingModel])];if(expectedDigests.at(-1).digest!==embeddingDigest)throw fail('E2E_PREFLIGHT_EMBEDDING_DIGEST_CHANGED');
  const parsed={};for(const name of ['live-muse','rag','stage6b']){let bytes;try{bytes=await read(path.join(root,'config',name+'.json'));parsed[name]={value:JSON.parse(String(bytes).replace(/^\uFEFF/,'')),hash:sha256(bytes)};}catch{throw fail('E2E_PREFLIGHT_PRODUCTION_SETTINGS_UNAVAILABLE');}}
  const live=parsed['live-muse'].value,routing=parsed.rag.value,boundary=parsed.stage6b.value;
  if(live.killSwitch!==true||routing.lockedCompanyRoutingEnabled!==false||boundary.cloudDispatchEnabled!==false)throw fail('E2E_PREFLIGHT_PRODUCTION_MUST_STAY_DISABLED');
  if(boundary.seed!==20261027||boundary.temperature!==0||boundary.contextTokens!==4096||boundary.keepAlive!==-1||boundary.rewriteMaxTokens!==512||boundary.checkMaxTokens!==256||boundary.applyMaxTokens!==1024||boundary.promptGuard?.threshold!==.5||boundary.promptGuard?.primaryVariant!=='86m'||boundary.promptGuard?.comparisonVariant!=='22m'||boundary.meta?.rewriteModel!==chatModels[0]||boundary.meta?.guardModel!==chatModels[1]||boundary.google?.rewriteModel!==chatModels[2]||boundary.google?.guardModel!==chatModels[3]||boundary.meta?.guardMaxTokens!==40||boundary.google?.guardMaxTokens!==192)throw fail('E2E_PREFLIGHT_LOCKED_SETTINGS_CHANGED');
  const verifiedPin=await(dependencies.verifyRuntimePin??verifyMetaRewriteStudyRuntimePin)(inputs.frame.pin),listener=await(dependencies.verifyPid??pinnedPid)();if(verifiedPin?.version!=='0.40.13'||verifiedPin.pinnedListenerVerified!==true||verifiedPin.trayRunning!==false||verifiedPin.setupRunning!==false||listener?.pid!==expectedPid||!digest(verifiedPin.binarySha256)||!digest(verifiedPin.libraryManifestSha256)||verifiedPin.binarySha256!==inputs.frame.pin.binarySha256||verifiedPin.libraryManifestSha256!==inputs.frame.pin.libraryManifestSha256||!integer(verifiedPin.verifiedLibraryFiles)||verifiedPin.verifiedLibraryFiles<1||verifiedPin.verifiedLibraryFiles!==inputs.frame.pin.libraryFiles)throw fail('E2E_PREFLIGHT_PINNED_RUNTIME_CHANGED');
  const hardware=boundedHardware(verifiedPin.hardware),metadata=async endpoint=>{const response=await fetch('http://127.0.0.1:11434'+endpoint,{signal:AbortSignal.timeout(15000)});if(!response.ok)throw fail('E2E_PREFLIGHT_OLLAMA_METADATA_UNAVAILABLE');try{return await response.json();}catch{throw fail('E2E_PREFLIGHT_OLLAMA_METADATA_INVALID');}},tagsMatch=tags=>Array.isArray(tags?.models)&&expectedDigests.every(expected=>{const values=tags.models.filter(model=>(model.name??model.model)===expected.modelId);return values.length===1&&values[0].digest===expected.digest;});
  const version=await metadata('/api/version'),tags=await metadata('/api/tags');if(version.version!=='0.40.13'||!tagsMatch(tags))throw fail('E2E_PREFLIGHT_OLLAMA_MODELS_CHANGED');
  patterns=dependencies.patterns??await import('../privacy/patterns.mjs');pg=dependencies.pg??await import('../privacy/prompt-guard.mjs');
  const privacy=await patterns.privacyHealth();network.assert();const guard=await pg.promptGuardHealth({variants:['86m','22m']});network.assert();
  if(privacy.status!=='ok'||privacy.versions?.networkDisabled!==true||sha256(privacy.versions)!==inputs.frame.referenceEnvironment.privacyVersionsHash)throw fail('E2E_PREFLIGHT_PRIVACY_ASSETS_CHANGED');
  if(guard.status!=='READY'||guard.localOnly!==true||guard.threshold!==.5||!Array.isArray(guard.variants)||guard.variants.length!==2||new Set(guard.variants.map(row=>row.variant)).size!==2||!['86m','22m'].every(variant=>guard.variants.some(row=>row.variant===variant&&row.status==='READY'&&row.available===true&&row.networkDisabled===true))||sha256(stableStage6fMetadata(guard))!==inputs.frame.referenceEnvironment.promptGuardMetadataHash)throw fail('E2E_PREFLIGHT_PROMPT_GUARD_ASSETS_CHANGED');
  const primary=guard.variants.find(row=>row.variant==='86m'),promptGuard86MetadataHash=sha256(stableStage6fMetadata(primary));if(promptGuard86MetadataHash!==sha256(inputs.expectedPromptGuard86))throw fail('E2E_PREFLIGHT_PROMPT_GUARD_PRIMARY_CHANGED');
  const warmups=[];if(loadModels){
   for(const model of chatModels){const response=await fetch('http://127.0.0.1:11434/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(120000),body:JSON.stringify({model,messages:[{role:'user',content:chatText}],stream:false,keep_alive:-1,options:{temperature:0,seed:20261027,num_ctx:4096,num_predict:3}})});if(!response.ok)throw fail('E2E_PREFLIGHT_MODEL_LOAD_FAILED');let value;try{value=await response.json();}catch{throw fail('E2E_PREFLIGHT_MODEL_LOAD_PROTOCOL_INVALID');}if(value.model!==model||value.done!==true||!integer(value.prompt_eval_count)||!integer(value.eval_count)||value.eval_count>3)throw fail('E2E_PREFLIGHT_MODEL_LOAD_PROTOCOL_INVALID');warmups.push({modelId:model,kind:'chat',excludedFromItemTimings:true,inputTokens:value.prompt_eval_count,outputTokens:value.eval_count});}
   const response=await fetch('http://127.0.0.1:11434/api/embed',{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(60000),body:JSON.stringify({model:embeddingModel,input:embeddingText,truncate:false,keep_alive:-1})});if(!response.ok)throw fail('E2E_PREFLIGHT_EMBEDDING_LOAD_FAILED');let value;try{value=await response.json();}catch{throw fail('E2E_PREFLIGHT_EMBEDDING_PROTOCOL_INVALID');}if(value.model!==embeddingModel||!Array.isArray(value.embeddings)||value.embeddings.length!==1||!Array.isArray(value.embeddings[0])||value.embeddings[0].length!==768||value.embeddings[0].some(number=>!Number.isFinite(number)))throw fail('E2E_PREFLIGHT_EMBEDDING_PROTOCOL_INVALID');warmups.push({modelId:embeddingModel,kind:'embedding',dimensions:768,excludedFromItemTimings:true});
  }
  const endingVersion=await metadata('/api/version'),endingTags=await metadata('/api/tags');if(endingVersion.version!=='0.40.13'||!tagsMatch(endingTags))throw fail('E2E_PREFLIGHT_OLLAMA_MODELS_CHANGED');if((await(dependencies.verifyPid??pinnedPid)())?.pid!==expectedPid)throw fail('E2E_PREFLIGHT_PINNED_RUNTIME_CHANGED');if(environment.CLOUD_BUDGET_USD!==undefined)throw fail('E2E_PREFLIGHT_CLOUD_BUDGET_MUST_BE_UNSET');network.assert();
  result={schemaVersion:1,status:'PASS',version:'0.40.13',pid:expectedPid,expectedDigests,privacyVersionsHash:sha256(privacy.versions),promptGuard86MetadataHash,promptGuardMetadataHash:sha256(stableStage6fMetadata(guard)),hardware,
   referenceHashes:{...references.hashes,baselineSource:inputs.source.hash,runtimePin:sha256(inputs.frame.pin),privacyVersions:inputs.frame.referenceEnvironment.privacyVersionsHash,promptGuardMetadata:inputs.frame.referenceEnvironment.promptGuardMetadataHash,promptGuard86Metadata:sha256(inputs.expectedPromptGuard86),productionSettings:Object.fromEntries(Object.entries(parsed).map(([key,row])=>[key,row.hash]))},
   runtimePin:{binarySha256:verifiedPin.binarySha256,libraryManifestSha256:verifiedPin.libraryManifestSha256,verifiedLibraryFiles:verifiedPin.verifiedLibraryFiles,pinnedListenerVerified:true},warmups,modelWarmupsPerformed:loadModels,network:network.status(),cloudCalls:0,spendUsd:0,productionDispatchEnabled:false,productionKillSwitchOn:true};
 }catch(error){caught=error;}
 finally{
  const cleanup=await Promise.allSettled([Promise.resolve().then(()=>patterns?.closePrivacyWorker?.()),Promise.resolve().then(()=>pg?.closePromptGuardWorkers?.())]);if(cleanup.some(row=>row.status==='rejected')&&!caught)caught=fail('E2E_PREFLIGHT_WORKER_CLEANUP_FAILED');
  try{network?.assert();}catch(error){caught=error;}try{network?.restore();}catch(error){caught=error;}
 }
 if(caught)throw fail(/^[A-Z][A-Z_0-9]{0,99}$/.test(caught.code??'')?caught.code:'E2E_PREFLIGHT_UNAVAILABLE');return result;
}
