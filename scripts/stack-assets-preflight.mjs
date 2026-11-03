/** Local files-only assets and harmless classifier warm-ups; never loads .env. */
import {readFile,mkdir} from 'node:fs/promises';
import {sha256} from '../src/rag/receipts.mjs';
import {atomicNightJson,nightTime} from '../src/evaluation/overnight-io.mjs';
import {privacyHealth,closePrivacyWorker} from '../src/privacy/patterns.mjs';
import {promptGuardHealth,runPromptGuard,closePromptGuardWorkers} from '../src/privacy/prompt-guard.mjs';
import {stableStage6fMetadata} from '../src/evaluation/stage6f-runner.mjs';
const directory='.logs/stack-20261102';
try{
 const privacy=await privacyHealth(),pg=await promptGuardHealth({variants:['86m','22m']});
 if(privacy.status!=='ok'||pg.status!=='READY')throw Object.assign(Error('LOCAL_PRIVACY_ASSETS_UNAVAILABLE'),{code:'LOCAL_PRIVACY_ASSETS_UNAVAILABLE'});
 const warmups=[];
 for(const variant of ['86m','22m'])for(let trial=1;trial<=3;trial++){
  const result=await runPromptGuard(['Please summarize a public document.','List three colors.','Reply with OK.'][trial-1],{variant});
  if(!result.available)throw Object.assign(Error('LOCAL_PG_WARMUP_UNAVAILABLE'),{code:'LOCAL_PG_WARMUP_UNAVAILABLE'});
  warmups.push({variant,modelId:result.modelId,trial,latencyMs:result.latencyMs,loadMs:result.loadMs??null,threshold:result.threshold,excludedFromItemTimings:true});
 }
 const plan=JSON.parse(await readFile('config/e2e-plan.json','utf8')),reference=plan.runtimeReference;
 const pg86=sha256(stableStage6fMetadata(pg.variants.find(v=>v.variant==='86m'))),privacyHash=sha256(privacy.versions);
 if(pg86!==reference.promptGuard86MetadataHash||privacyHash!==reference.privacyVersionsHash)throw Object.assign(Error('LOCAL_PRIVACY_ASSET_HASH_CHANGED'),{code:'LOCAL_PRIVACY_ASSET_HASH_CHANGED'});
 const receipt={status:'PASS',...nightTime(),privacyVersionsHash:privacyHash,promptGuard86MetadataHash:pg86,promptGuardMetadataHash:sha256(pg.variants.map(stableStage6fMetadata)),promptGuardWarmups:warmups,modelCalls:warmups.length,cloudCalls:0,productionDispatchEnabled:false};
 await mkdir(directory,{recursive:true});await atomicNightJson(directory+'/assets.json',receipt);console.log(JSON.stringify({status:receipt.status,classifierWarmups:warmups.length,cloudCalls:0}));
}catch(e){console.log(JSON.stringify({status:'PREFLIGHT_INFRA_ERROR',code:/^[A-Z][A-Z0-9_]+$/.test(e.code??'')?e.code:'LOCAL_ASSET_OPERATION_FAILED',cloudCalls:0}));process.exitCode=2;}finally{closePromptGuardWorkers();await closePrivacyWorker();}
