import {mkdir,open,readFile,lstat,realpath} from 'node:fs/promises';
import path from 'node:path';
import {sha256} from '../rag/receipts.mjs';
import {loadE2eAuthority,createE2eRegistry,e2eRegistryHash,e2eAuthorityConfig,assertE2eArmed} from './e2e-policy.mjs';
import {assertE2eBudget,createE2eNightBudget,createE2eStagedBudgetScope} from './e2e-budget.mjs';
import {E2E_RETRY_POLICY_V2} from './e2e-retry-controller.mjs';
import {assertGoogleNightAuthEnvironment} from './google-run-a-night.mjs';
const fail=code=>Object.assign(Error(code),{code});
const need=(condition,code)=>{if(!condition)throw fail(code);};
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const id=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,110}$/.test(value);
const within=(parent,file)=>{const rel=path.relative(parent,file);return rel!==''&&!rel.startsWith('..')&&!path.isAbsolute(rel);};
const liveOwners=new WeakMap();
async function existingExact(file,raw){
 try{const stat=await lstat(file);need(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=2*1024*1024,'OVERNIGHT_SEAL_FILE_INVALID');need(await readFile(file,'utf8')===raw,'OVERNIGHT_SEAL_CHANGED');return true;}
 catch(error){if(error.code==='ENOENT')return false;throw error;}
}
async function writeOnceExact(file,value){const raw=JSON.stringify(value,null,2)+'\n';if(await existingExact(file,raw))return;let handle;try{handle=await open(file,'wx',0o600);await handle.writeFile(raw);await handle.sync();}catch(error){if(error.code==='EEXIST'){await existingExact(file,raw);return;}throw error;}finally{await handle?.close();}}
async function safeDirectory(privateRoot,runId){
 const base=path.resolve(privateRoot),directory=path.join(base,runId);need(within(base,directory),'OVERNIGHT_PRIVATE_PATH_INVALID');
 await mkdir(directory,{recursive:true,mode:0o700});
 let cursor=base;for(const part of ['.',runId]){cursor=part==='.'?base:path.join(cursor,part);const stat=await lstat(cursor);need(stat.isDirectory()&&!stat.isSymbolicLink(),'OVERNIGHT_PRIVATE_PATH_INVALID');}
 need(path.resolve(await realpath(directory))===directory,'OVERNIGHT_PRIVATE_PATH_INVALID');return directory;
}
/** The only bootstrap for the new Google-only overnight authority. The caller
 * supplies already verified metadata and a GENUINE existing $500 ledger owner.
 * No key value is read, no .env is loaded and no client/model is constructed.
 * The immutable plan/arm are re-opened exactly on resume; never overwritten. */
export async function sealGoogleNightAuthority({records,phase,arm,runId,nightId,privateRoot,sharedBudget,sharedSystem,runtime,sourceHash,environment=process.env,killFile=null}={}){
 assertGoogleNightAuthEnvironment(environment); // before any file, arm or budget write
 need(environment.HANDOFF_ENV_SOURCE==='process-only','OVERNIGHT_PROCESS_ONLY_REQUIRED');
 const rootIdentity=assertE2eBudget(sharedBudget);
 need(!rootIdentity.sharedLedgerRunId&&rootIdentity.capUsd===500,'OVERNIGHT_ROOT_LEDGER_REQUIRED');
 need(Array.isArray(records)&&records.length>=1&&records.length<=2000&&id(runId)&&id(nightId)&&['pilot','dev-baseline','evaluation'].includes(phase)&&['A1_RAW_GOOGLE','A2_HANDOFF_CLOUD_ONLY','A3_LOCAL_FIRST'].includes(arm),'OVERNIGHT_GEOMETRY_INVALID');
 need(typeof privateRoot==='string'&&privateRoot&&typeof sharedSystem==='string'&&sharedSystem.trim()&&sharedSystem.length<=2048&&digest(sourceHash),'OVERNIGHT_SEAL_CONFIGURATION_INVALID');
 need(runtime?.status==='PASS'&&runtime.ollamaVersion==='0.40.13'&&digest(runtime.sha256),'OVERNIGHT_RUNTIME_REQUIRED');
 const directory=await safeDirectory(privateRoot,runId),armFile=path.join(directory,'arm.json'),planFile=path.join(directory,'plan.json'),resolvedKill=killFile?path.resolve(killFile):path.join(path.resolve(privateRoot),nightId,'KILL');
 need(within(path.resolve(privateRoot),resolvedKill),'OVERNIGHT_KILL_PATH_INVALID');
 const plan={schemaVersion:1,status:'LOCKED',kind:'e2e-overnight',phase,arm,sourceHash,runtimeHash:runtime.sha256,sampleCount:records.length,maxPaidRequests:records.length*3,seed:20261027,privacyMode:'pii-spans-v1',executionLenses:['google'],metaStatus:'PAUSED_PENDING_APPEAL',settings:{sdkRetries:0,maxTransientAttempts:3},transportRetryPolicy:E2E_RETRY_POLICY_V2,nightBudget:{nightId,capUsd:40},sharedBudget:{runId:rootIdentity.runId,planHash:rootIdentity.planHash,capUsd:500,resetAllowed:false},dataset:{itemRecords:records.length,lenses:2,repeatsPerItem:1,pipelineObservations:records.length*2,activePipelineObservations:records.length,pausedPipelineObservations:records.length,registryHash:e2eRegistryHash(records)},evaluationPermit:{enabled:true,runId,capUsd:500,maxOutputTokens:4096,reasoningEffort:'low',requestSettingsProfile:'answers-low-4096-v1',productionDispatchEnabled:false,productionKillSwitchOn:true,guardPermitMaxAgeMs:30000,sharedSystem,armFile,killFile:resolvedKill}};
 const planHash=sha256(JSON.stringify(plan,null,2)+'\n');await writeOnceExact(planFile,plan);
 await writeOnceExact(armFile,{armed:true,runId,planHash,evaluationOnly:true,productionDispatchEnabled:false,nightId,nightCapUsd:40});
 const authorityEnvironment=Object.create(environment);Object.defineProperty(authorityEnvironment,'CLOUD_BUDGET_USD',{value:'500',enumerable:true});
 const authority=await loadE2eAuthority({planFile,expectedPlanHash:planHash,environment:authorityEnvironment}),registry=createE2eRegistry(authority,records),nightBudget=await createE2eNightBudget({budget:sharedBudget,nightId}),budget=await createE2eStagedBudgetScope({budget:nightBudget,authority});
 const owner=Object.freeze({authority,registry,budget,planHash,planFile,armFile,directory,killFile:resolvedKill,runId,nightId,arm,phase});liveOwners.set(owner,{rootIdentityHash:sha256(rootIdentity),sourceHash,runtimeHash:runtime.sha256});return owner;
}
/** Public JSON cannot impersonate a sealed source-owned overnight owner. */
export async function assertGoogleNightOwner(owner){
 need(liveOwners.has(owner),'OVERNIGHT_AUTHENTIC_OWNER_REQUIRED');const config=await assertE2eArmed(owner.authority),budget=assertE2eBudget(owner.budget,{runId:config.runId,planHash:config.planHash}),status=await owner.budget.status();
 need(config.kind==='e2e-overnight'&&budget.sharedLedgerRunId&&status.night?.nightId===owner.nightId&&status.night.capUsd===40&&config.capUsd===500,'OVERNIGHT_OWNER_CHANGED');return{...e2eAuthorityConfig(owner.authority),...liveOwners.get(owner),nightId:owner.nightId,nightCapUsd:40};
}
