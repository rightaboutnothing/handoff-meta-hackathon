import {createHash} from 'node:crypto';
import {readFile,lstat,mkdir,open} from 'node:fs/promises';
import path from 'node:path';

export const GOOGLE_RUN_A_ARMS=Object.freeze(['A1_RAW_GOOGLE','A2_HANDOFF_CLOUD_ONLY','A3_LOCAL_FIRST']);
export const GOOGLE_RUN_A_REQUIRED=Object.freeze(['manifest','independentCalibration','fullVerification','sourceSeal','runtimeVerification','transportPlan']);
export const runAHash=value=>createHash('sha256').update(typeof value==='string'?value:JSON.stringify(value)).digest('hex');
export const runAError=code=>Object.assign(Error(code),{code});
const need=(condition,code)=>{if(!condition)throw runAError(code);};
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const liveReadinessOwners=new WeakMap();
const fields=['schemaVersion','kind','status','seed','lenses','arms','repeats','localModelId','guardModelId','cloudModelId','maxOutputTokens','reasoningEffort','privacyMode','productionDispatchEnabled','productionKillSwitchOn','evaluationPermit',...GOOGLE_RUN_A_REQUIRED,'costEstimate','runtimeEstimate'];
export function validateGoogleRunAPlan(plan){
 need(plan&&Object.keys(plan).every(key=>fields.includes(key)),'RUN_A_PLAN_FIELDS_INVALID');
 need(plan.schemaVersion===1&&plan.kind==='GOOGLE_RUN_A_PREPARATION_V1'&&plan.status==='UNARMED','RUN_A_UNARMED_PREPARATION_REQUIRED');
 need(JSON.stringify(plan.lenses)==='["google"]'&&JSON.stringify(plan.arms)===JSON.stringify(GOOGLE_RUN_A_ARMS),'RUN_A_GOOGLE_ONLY_REQUIRED');
 need(plan.seed===20261027&&plan.repeats===1&&plan.localModelId==='gemma3:4b'&&plan.guardModelId==='shieldgemma:2b'&&plan.cloudModelId==='gemini-3.1-flash-lite','RUN_A_FIXED_MODELS_REQUIRED');
 need(plan.maxOutputTokens===4096&&plan.reasoningEffort==='low'&&plan.privacyMode==='pii-spans-v1','RUN_A_SETTINGS_CHANGED');
 need(plan.productionDispatchEnabled===false&&plan.productionKillSwitchOn===true,'RUN_A_PRODUCTION_DISABLED_REQUIRED');
 need(plan.evaluationPermit?.status==='NOT_ISSUED'&&plan.evaluationPermit.capUsd===500&&plan.evaluationPermit.sharedExistingLedger===true&&Object.keys(plan.evaluationPermit).length===3,'RUN_A_SHARED_UNARMED_PERMIT_REQUIRED');
 for(const field of GOOGLE_RUN_A_REQUIRED)need(plan[field]===null||plan[field]&&Object.keys(plan[field]).sort().join(',')==='file,sha256'&&typeof plan[field].file==='string'&&digest(plan[field].sha256),'RUN_A_EVIDENCE_REFERENCE_INVALID');
 need(plan.costEstimate?.status==='UNKNOWN'&&plan.runtimeEstimate?.status==='UNKNOWN','RUN_A_UNMEASURED_ESTIMATE_REQUIRED');
 return structuredClone(plan);
}
/** Only reads the named public preparation config; it never follows manifest or
 * evidence paths, opens keys, or imports a model/transport factory. */
export async function readGoogleRunAPreparation({root=process.cwd()}={}){
 const file=path.resolve(root,'config/google-run-a.json'),stat=await lstat(file);
 need(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=65536,'RUN_A_CONFIG_FILE_INVALID');
 const plan=validateGoogleRunAPlan(JSON.parse(await readFile(file,'utf8')));
 return{plan,planHash:runAHash(plan)};
}
export function googleRunAReadiness(plan,routerConfig){
 validateGoogleRunAPlan(plan);const blockers=GOOGLE_RUN_A_REQUIRED.filter(field=>plan[field]===null).map(field=>'PENDING_'+field.replace(/[A-Z]/g,letter=>'_'+letter).toUpperCase());
 // A JSON reference is not a verified owner/certificate. Neither a caller's
 // ready=true nor a forged PASS string can grant a paid transport capability.
 for(const field of GOOGLE_RUN_A_REQUIRED)if(plan[field]!==null)blockers.push('UNVERIFIED_'+field.replace(/[A-Z]/g,letter=>'_'+letter).toUpperCase());
 if(routerConfig?.calibrationStatus!=='INDEPENDENTLY_VALIDATED_DEV_ONLY')blockers.push('ROUTER_CALIBRATION_NOT_VALIDATED');
 blockers.push('EVALUATION_PERMIT_NOT_ISSUED','THREE_ARM_CHILD_AUTHORITIES_NOT_ISSUED');
 return{schemaVersion:1,kind:'GOOGLE_RUN_A_READINESS_V1',status:'UNARMED',launchAllowed:false,blockers,planHash:runAHash(plan),productionDispatchEnabled:false,cloudCalls:0,modelCalls:0,spendUsd:0,manifestItems:null,plannedArmCells:null,costEstimate:plan.costEstimate,runtimeEstimate:plan.runtimeEstimate};
}
export async function writeGoogleRunAPreparation({directory,plan,routerConfig}={}){
 need(typeof directory==='string'&&directory.length>0,'RUN_A_OUTPUT_DIRECTORY_REQUIRED');const readiness=googleRunAReadiness(plan,routerConfig);
 await mkdir(directory,{recursive:true,mode:0o700});const file=path.join(directory,'preparation.json'),handle=await open(file,'wx',0o600);
 try{await handle.writeFile(JSON.stringify({plan,readiness},null,2)+'\n');await handle.sync();}finally{await handle.close();}
 return{file,readiness};
}
/** A real capability can only be issued from source-owned sealed overnight
 * owners. A PASS string, evidence JSON or copied readiness is never enough.
 * This verifies execution readiness, and does NOT certify a routing threshold. */
export async function issueGoogleRunALiveReadiness({owners,sourceHash,runtimeHash}={}){
 need(Array.isArray(owners)&&owners.length>=1&&owners.length<=3&&digest(sourceHash)&&digest(runtimeHash),'RUN_A_LIVE_OWNERS_REQUIRED');
 const {assertGoogleNightOwner}=await import('./google-night-authority.mjs'),verified=[];
 for(const owner of owners){const config=await assertGoogleNightOwner(owner);need(config.sourceHash===sourceHash&&config.runtimeHash===runtimeHash,'RUN_A_LIVE_SOURCE_OR_RUNTIME_CHANGED');verified.push(config);}
 need(new Set(verified.map(row=>row.arm)).size===owners.length&&new Set(verified.map(row=>row.nightId)).size===1&&new Set(verified.map(row=>row.rootIdentityHash)).size===1,'RUN_A_LIVE_OWNER_SCOPE_CHANGED');
 const readiness=Object.freeze({schemaVersion:1,kind:'GOOGLE_OVERNIGHT_AUTHENTIC_READINESS_V1',status:'READY',launchAllowed:true,lenses:Object.freeze(['google']),arms:Object.freeze(verified.map(row=>row.arm)),nightId:verified[0].nightId,nightCapUsd:40,sharedCapUsd:500,sourceHash,runtimeHash,calibrationStatus:'NOT_CERTIFIED_BY_BOOTSTRAP',productionDispatchEnabled:false,productionKillSwitchOn:true});
 liveReadinessOwners.set(readiness,{owners:[...owners],sourceHash,runtimeHash});return readiness;
}
export function assertGoogleRunALaunchAllowed(readiness){
 if(liveReadinessOwners.has(readiness))return readiness;
 throw runAError(readiness?.status==='UNARMED'?'RUN_A_PREREQUISITES_PENDING':'RUN_A_AUTHENTIC_LIVE_CAPABILITY_REQUIRED');
}
export function assertGoogleRunALiveOwnerSet(readiness,children){
 assertGoogleRunALaunchAllowed(readiness);const saved=liveReadinessOwners.get(readiness),actual=Object.values(children??{});
 need(actual.length===saved.owners.length&&actual.every(child=>saved.owners.some(owner=>owner.authority===child.authority&&owner.budget===child.budget&&owner.registry===child.registry)),'RUN_A_LIVE_OWNER_SCOPE_CHANGED');return true;
}
