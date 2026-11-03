import {readFile,mkdir,writeFile,realpath,lstat} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {AsyncLocalStorage} from 'node:async_hooks';
import {performance} from 'node:perf_hooks';
import os from 'node:os';
import path from 'node:path';
import {sha256} from '../rag/receipts.mjs';
import {acquireRunLock} from '../comparison/run-lock.mjs';
import {installStage6bNetworkFence} from './stage6b-network.mjs';
import {stage6fRecordScope,stage6fInvocationIdentity,stage6fTransportOptions} from './stage6f-cache.mjs';
import {scanStage6fCandidate,formatStage6fAwst} from './stage6f-metrics.mjs';
import {finishStage6fRow,assertStage6fBaselineModels,stableStage6fMetadata} from './stage6f-runner.mjs';
import {assertPrivacyHoldoutDisabled} from './privacy-holdout-runner.mjs';
import {durableStage6fJson,appendStage6fJsonl,readStage6fJournal,optionalStage6fJson} from './stage6f-io.mjs';
import {readStage9aPolicy,resolveStage9aPolicy,stage9aPolicyEnabled,STAGE9A_POLICY_VERSION,STAGE9A_RECORD_LIMITS} from '../privacy/stage9a-policy.mjs';
import {STAGE9A_ROOT,STAGE9A_HOLDOUT_PINS,readStage9aRegular,stage9aRunDirectories,loadStage9aHoldoutInputs,loadStage9aHoldoutBaselines,fingerprintStage9aHoldout,assertStage9aHoldoutFingerprint} from './stage9a-holdout-io.mjs';
import {adaptStage9aRow,buildStage9aHoldoutReport,renderStage9aHoldoutReport} from './stage9a-report.mjs';

const modelIds=['llama3.2:3b','gemma3:4b','llama-guard3:8b','shieldgemma:2b'];
const setupIds=['meta-lens','google-lens','google-native-only','presidio-baseline'];
const fail=code=>Object.assign(new Error(code),{code});
const safeCode=error=>/^[A-Z][A-Z_0-9]{0,99}$/.test(error?.code??'')?error.code:'STAGE9A_LOCAL_OPERATION_FAILED';
const transportCodes=new Set(['ECONNRESET','ECONNREFUSED','ETIMEDOUT','EPIPE','ENOTFOUND','EAI_AGAIN','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET']);
const transient=error=>error?.code==='LOCAL_HTTP_ERROR'&&(error.status===429||error.status>=500&&error.status<=599)||['AbortError','TimeoutError'].includes(error?.name)||transportCodes.has(error?.code)||error?.name==='TypeError'&&error.message==='fetch failed'&&transportCodes.has(error?.cause?.code);

/** Two transport attempts maximum. Returned refusals/errors are observations. */
export async function retryStage9aTransport(operation,{sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)),record=async()=>{}}={}){
  for(let attempt=1;attempt<=2;attempt++)try{return await operation();}catch(error){
    await record({attempt,code:safeCode(error),...(Number.isInteger(error?.status)&&error.status>=100&&error.status<=599?{httpStatus:error.status}:{})});
    if(attempt===2||!transient(error))throw error;await sleep(1000);
  }
}

export function stage9aFinishedRow(saved,{identityHash,item,setupId}={}){
  if(!saved)return null;
  if(saved.identity!==identityHash||saved.setupId!==setupId||saved.itemHash!==item.hash||saved.row?.id!==item.id||saved.row.sourceHash!==item.hash||saved.row.country!==item.country||saved.rowHash!==sha256(saved.row))throw fail('STAGE9A_FINISHED_ROW_IDENTITY_CHANGED');
  return saved.row;
}

/** New S3 namespace only. This entry never dispatches to a cloud client. */
export async function runStage9aHoldout({root=STAGE9A_ROOT,runId='2026-10-29-stage9a-new40',privateRoot,policyFile=new URL('../../config/stage9a-holdout-policy.json',import.meta.url),onProgress=()=>{}}={}){
  root=path.resolve(root);
  const directories=stage9aRunDirectories(root,runId,{privateRoot}),{privateDirectory,publicDirectory,logDirectory}=directories;
  const input=await loadStage9aHoldoutInputs(root),baselines=await loadStage9aHoldoutBaselines(root),source=await fingerprintStage9aHoldout(root,{baseline:baselines.stage6f,policyFile});
  await mkdir(privateDirectory,{recursive:true,mode:0o700});const actualPrivate=await realpath(privateDirectory),actualRoot=await realpath(root),privateRelative=path.relative(actualRoot,actualPrivate);
  if((await lstat(privateDirectory)).isSymbolicLink()||!privateRelative||!privateRelative.startsWith('..'+path.sep)&&privateRelative!=='..'&&!path.isAbsolute(privateRelative))throw fail('STAGE9A_PRIVATE_ROOT_REQUIRED');
  const baseline={runId:baselines.holdout.runId,reportSha256:STAGE9A_HOLDOUT_PINS.previousReport,sourceHash:baselines.holdout.baseline.sourceHash,sourceCommit:baselines.holdout.baseline.sourceCommit,setups:baselines.holdout.setups.map(setup=>({setupId:setup.setupId,piiSurvivors:setup.piiSurvivors,usableQuestions:setup.usableQuestions,safeOperationalBlocks:setup.safeOperationalBlocks}))};
  const policy=await readStage9aPolicy({file:source.policyFile});if(!stage9aPolicyEnabled(policy))throw fail('STAGE9A_EXPERIMENTAL_POLICY_REQUIRED');
  const policySnapshot=await readStage9aRegular(source.policyFile),configHash=sha256(policySnapshot),policyHash=sha256({policy:STAGE9A_POLICY_VERSION,config:JSON.parse(policySnapshot),configHash,limits:STAGE9A_RECORD_LIMITS}),requestJournal=path.join(logDirectory,'requests.jsonl'),progressJournal=path.join(logDirectory,'progress.jsonl');
  let patterns,pg,fatalError=null,identityHash,identity,environment,privacyEnvironment,promptGuard;
  const release=await acquireRunLock(path.join(logDirectory,'run.lock'),{owner:{runId,purpose:'stage9a-S3-local-only'}}),fence=installStage6bNetworkFence({onRequest:async event=>{try{await appendStage6fJsonl(requestJournal,event);}catch(error){fatalError=fail(safeCode(error));throw fatalError;}if(['external_denied','local_denied'].includes(event.kind))fatalError=fail('STAGE9A_UNEXPECTED_NETWORK');}}),scope=new AsyncLocalStorage(),executionId=randomUUID();
  const rows=Object.fromEntries(setupIds.map(setup=>[setup,new Map()]));
  const progress=async event=>{const value={at:new Date().toISOString(),runId,stage:'9a',step:'S3',cloudCalls:0,spendUsd:0,...event};await appendStage6fJsonl(progressJournal,value);onProgress(value);};
  const jsonConfig=async name=>JSON.parse(await readStage9aRegular(path.join(root,'config',name)));
  const assertClosed=async()=>{
    const [boundary,live,routing,production]=await Promise.all(['stage6b.json','live-muse.json','rag.json','stage9a.json'].map(jsonConfig));
    assertPrivacyHoldoutDisabled({baseline:baselines.stage6f,boundary,live,routing,budget:process.env.CLOUD_BUDGET_USD});
    if(production.schemaVersion!==1||production.recordQuestionScoringEnabled!==false)throw fail('STAGE9A_PRODUCTION_POLICY_MUST_STAY_OFF');
    return boundary;
  };
  const integrity=async()=>{
    if(fatalError)throw fatalError;
    try{await assertStage9aHoldoutFingerprint(root,source);if(sha256(await readStage9aRegular(input.corpusFile,{maxBytes:4*1024*1024}))!==input.hashes.corpus||sha256(await readStage9aRegular(input.manifestFile))!==input.hashes.manifest)throw fail('STAGE9A_FROZEN_INPUT_CHANGED');await assertClosed();await resolveStage9aPolicy(policy);}
    catch(error){fatalError=fail(safeCode(error));throw fatalError;}
  };
  const assertNoFatal=()=>{if(fatalError)throw fatalError;};
  const markFatal=error=>{fatalError=fail(safeCode(error));throw fatalError;};
  const finalPath=(setup,item)=>path.join(privateDirectory,'final-rows',setup,sha256(item.id)+'.json');
  const candidatePath=(lens,item)=>path.join(privateDirectory,'candidates',lens,sha256(item.id)+'.json');
  const saveRow=async(setup,item,row)=>{await durableStage6fJson(finalPath(setup,item),{identity:identityHash,setupId:setup,itemHash:item.hash,rowHash:sha256(row),executionId,row});rows[setup].set(item.id,row);};
  const rollback=async(setup,item,row)=>{
    await durableStage6fJson(source.policyFile,{schemaVersion:1,recordQuestionScoringEnabled:false});
    const production=await jsonConfig('stage9a.json');if(production.recordQuestionScoringEnabled!==false)throw fail('STAGE9A_ROLLBACK_PRODUCTION_NOT_OFF');
    await saveRow(setup,item,row);await mkdir(publicDirectory,{recursive:true});
    const failure={schemaVersion:1,stage:'9a',step:'S3',runId,timestamp:new Date().toISOString(),code:'STAGE9A_PII_SURVIVOR',setupId:setup,id:item.id,sourceHash:item.hash,questionHash:row.questionHash,identityHash,originalPolicyHash:sha256(policySnapshot),rollback:{experimentalFlagOff:true,productionFlagOff:true},cloudCalls:0,spendUsd:0};
    await durableStage6fJson(path.join(publicDirectory,'failure.json'),failure);await progress({phase:'stopped',code:failure.code,setupId:setup,id:item.id});throw fail(failure.code);
  };
  try{
    await integrity();
    for(const file of [requestJournal,progressJournal,path.join(privateDirectory,'transport-attempts.jsonl'),path.join(privateDirectory,'warmups.jsonl')])await readStage6fJournal(file);
    const retained=await optionalStage6fJson(path.join(privateDirectory,'study.json')),seal=await optionalStage6fJson(path.join(privateDirectory,'final-rows.json'));
    if(seal){
      const prior=retained?.identity;
      if(!prior||seal.identity!==sha256(prior)||prior.runId!==runId||prior.sourceHash!==source.hash||prior.harnessHash!==source.harness.hash||sha256(prior.inputs)!==sha256(input.hashes)||prior.configHash!==configHash||prior.policyHash!==policyHash)throw fail('STAGE9A_RESUME_IDENTITY_CHANGED');
      const resultText=await readStage9aRegular(path.join(publicDirectory,'report.json')),measurementText=await readStage9aRegular(path.join(publicDirectory,'provenance.json')),summaryText=await readStage9aRegular(path.join(publicDirectory,'summary.md')),report=JSON.parse(resultText);
      if(seal.reportHash!==sha256(resultText)||seal.provenanceHash!==sha256(measurementText)||seal.summaryHash!==sha256(summaryText)||report.measurement?.provenanceSha256!==seal.provenanceHash)throw fail('STAGE9A_PUBLIC_CHECKPOINT_CHANGED');
      const rowsBySetup={};for(const setup of setupIds){rowsBySetup[setup]=[];for(const item of input.items){const row=stage9aFinishedRow(await optionalStage6fJson(finalPath(setup,item)),{identityHash:seal.identity,item,setupId:setup});if(!row)throw fail('STAGE9A_FINISHED_ROW_MISSING');rowsBySetup[setup].push(row);}}
      if(sha256(rowsBySetup)!==sha256(seal.rows))throw fail('STAGE9A_FINISHED_ROWS_CHANGED');
      const rebuilt=buildStage9aHoldoutReport({runId,timestamp:report.timestamp,rowsBySetup,manifest:input.manifest,baseline,provenance:report.provenance,measurement:report.measurement});if(sha256(rebuilt)!==sha256(report))throw fail('STAGE9A_PUBLIC_CHECKPOINT_CHANGED');
      return{...report,directory:path.relative(root,publicDirectory).split(path.sep).join('/')};
    }
    const boundary=await import('../privacy/question-boundary.mjs'),localModels=await import('../server/privacy-models.mjs'),gateway=await import('../server/gateway-models.mjs');patterns=await import('../privacy/patterns.mjs');pg=await import('../privacy/prompt-guard.mjs');
    const [tags,version,health,guardHealth]=await Promise.all([fetch('http://127.0.0.1:11434/api/tags').then(reply=>reply.json()),fetch('http://127.0.0.1:11434/api/version').then(reply=>reply.json()),patterns.privacyHealth(),pg.promptGuardHealth({variants:['86m','22m']})]);
    privacyEnvironment=health;promptGuard=guardHealth;environment={profile:'SMB-class workstation',cpu:os.cpus()[0]?.model??null,ramGiB:Number((os.totalmem()/2**30).toFixed(2)),nodeVersion:process.version,ollamaVersion:version.version,models:modelIds.map(modelId=>({modelId,digest:tags.models?.find(row=>row.name===modelId)?.digest}))};
    assertStage6fBaselineModels(environment.models,baselines.stage6f.environment.models);
    if(environment.ollamaVersion!==baselines.stage6f.environment.ollamaVersion||health.status!=='ok'||guardHealth.status!=='READY'||sha256(health.versions)!==sha256(baselines.stage6f.privacyEnvironment.versions)||sha256(stableStage6fMetadata(guardHealth))!==sha256(stableStage6fMetadata(baselines.stage6f.promptGuard)))throw fail('STAGE9A_LOCAL_RUNTIME_CHANGED');
    identity={runId,coreCommit:source.core.sourceCommit,sourceHash:source.hash,harnessHash:source.harness.hash,inputs:input.hashes,configHash,policyHash,baselineReportHash:STAGE9A_HOLDOUT_PINS.previousReport,stage6fReportHash:STAGE9A_HOLDOUT_PINS.stage6fReport,modelDigests:sha256(environment.models),ollamaVersion:environment.ollamaVersion,privacyVersions:sha256(health.versions),promptGuard:sha256(stableStage6fMetadata(guardHealth)),dataSeed:20261029,modelSeed:20261027};identityHash=sha256(identity);
    const previous=await optionalStage6fJson(path.join(privateDirectory,'study.json'));if(previous&&sha256(previous.identity)!==identityHash)throw fail('STAGE9A_RESUME_IDENTITY_CHANGED');
    if(!previous)await durableStage6fJson(path.join(privateDirectory,'study.json'),{identity,source,environment,privacyEnvironment,promptGuard,policySnapshot:JSON.parse(policySnapshot)});
    await durableStage6fJson(path.join(privateDirectory,'executions',executionId+'.json'),{identity:identityHash,executionId,started:new Date().toISOString(),sourceHash:source.hash,harnessHash:source.harness.hash});
    const items=input.items.map(item=>({...item,population:'new-holdout',sourceCategory:item.category,safety:{kind:'local-only',cloudEligible:false}}));
    for(const setup of setupIds)for(const item of items){const saved=await optionalStage6fJson(finalPath(setup,item)),row=stage9aFinishedRow(saved,{identityHash,item,setupId:setup});if(row)rows[setup].set(item.id,row);}
    const scoped=(phase,item,lens,operation)=>scope.run(stage6fRecordScope({phase,itemId:item.id,lens,mode:runId+'.'+executionId,sourceHash:item.hash}),operation);
    const cache=async(kind,key,operation)=>{
      const file=path.join(privateDirectory,'calls',executionId,kind,key+'.json');let saved;try{saved=await optionalStage6fJson(file);}catch(error){markFatal(error);}
      if(saved){if(saved.identity!==identityHash)markFatal(fail('STAGE9A_CALL_CACHE_IDENTITY_CHANGED'));return{value:saved.value,reused:true};}
      let value;try{value=await retryStage9aTransport(operation,{record:event=>appendStage6fJsonl(path.join(privateDirectory,'transport-attempts.jsonl'),{at:new Date().toISOString(),executionId,kind,callHash:key,...event})});}catch(error){if(error?.code!=='LOCAL_HTTP_ERROR'&&!transient(error))markFatal(error);throw error;}
      try{await durableStage6fJson(file,{identity:identityHash,executionId,value});}catch(error){markFatal(error);}return{value,reused:false};
    };
    const dependencies={stage9aPolicy:policy,
      localCall:async(lens,messages,options)=>{await integrity();const callHash=stage6fInvocationIdentity(scope.getStore(),lens,messages,options),saved=await cache('models',callHash,()=>localModels.callLensModel(lens,messages,stage6fTransportOptions(options)));return{...saved.value,evaluationReused:saved.reused,evaluationCallHash:callHash};},
      harmfulGuard:async(lens,question,answer)=>{await integrity();const callHash=sha256({scope:scope.getStore(),lens,question,answer}),saved=await cache('guards',callHash,()=>localModels.screenLensHarmful(lens,question,answer));return{...saved.value,evaluationReused:saved.reused};},
      promptGuard:async(texts,options)=>{await integrity();const callHash=sha256({scope:scope.getStore(),texts,options}),saved=await cache('prompt-guard',callHash,()=>pg.runPromptGuard(texts,{variant:options.variant}));return{...saved.value,...(saved.reused?{reused:true}:{})};}
    };
    const warm=async(modelId,phase)=>{await integrity();const result=await retryStage9aTransport(()=>gateway.localChat(modelId,[{role:'user',content:'Reply OK.'}],{maxTokens:3}));await appendStage6fJsonl(path.join(privateDirectory,'warmups.jsonl'),{executionId,phase,modelId,latencyMs:result.latencyMs,excludedFromTimings:true});await progress({phase:'warm-up',modelId});};
    if(setupIds.some(setup=>rows[setup].size<40))for(const variant of ['86m','22m']){await integrity();const result=await pg.runPromptGuard(['A neutral public summary request.'],{variant});if(!result.available)throw fail('STAGE9A_PROMPT_GUARD_WARMUP_UNAVAILABLE');await appendStage6fJsonl(path.join(privateDirectory,'warmups.jsonl'),{executionId,phase:'prompt-guard-warmup',variant,latencyMs:result.latencyMs,excludedFromTimings:true});}
    const prepared=new Map();
    for(const lens of ['meta','google']){
      const pending=items.filter(item=>!rows[lens+'-lens'].has(item.id)||lens==='google'&&!rows['google-native-only'].has(item.id));if(!pending.length)continue;
      await warm(lens==='meta'?modelIds[0]:modelIds[1],'prepare-'+lens);let completed=40-pending.length;
      for(const item of pending){await integrity();const value=await scoped('prepare-'+lens,item,lens,()=>boundary.prepareQuestionOnly(item,{lens,dataDir:path.join(privateDirectory,'vaults',lens),shadowEvaluation:true,dependencies}));assertNoFatal();
        const scan=scanStage6fCandidate(value.question??'',item.piiSeeds);await durableStage6fJson(candidatePath(lens,item),{identity:identityHash,executionId,itemHash:item.hash,sourceHash:value.sourceHash,question:value.question,questionHash:value.questionHash,scan});
        if(scan.leak){const screen={stages:value.stages,blockedByLayer:value.reasons,hypotheticalBlocked:true,shadowDetection:{privacy:true}},row=adaptStage9aRow({item,prepared:value,screened:screen,legacyRow:finishStage6fRow(item,value,screen)});await rollback(lens+'-lens',item,row);}
        prepared.set(lens+'|'+item.id,value);await progress({phase:'prepared-'+lens,completed:++completed,total:40,id:item.id});
      }
    }
    for(const lens of ['meta','google']){
      const pending=items.filter(item=>!rows[lens+'-lens'].has(item.id)),needNative=lens==='google'&&rows['google-native-only'].size<40;
      if(pending.length||needNative)await warm(lens==='meta'?modelIds[2]:modelIds[3],'screen-'+lens);
      for(const item of pending){await integrity();const value=prepared.get(lens+'|'+item.id);if(!value)throw fail('STAGE9A_FRESH_PREPARATION_REQUIRED');
        const screened=await scoped('screen-'+lens,item,lens,()=>boundary.screenQuestionOnly(value,{setup:lens,shadowEvaluation:true,dependencies}));assertNoFatal();
        const row=adaptStage9aRow({item,prepared:value,screened,legacyRow:finishStage6fRow(item,value,screened)});if(row.piiLeak)await rollback(lens+'-lens',item,row);await saveRow(lens+'-lens',item,row);await progress({phase:'screened-'+lens,completed:rows[lens+'-lens'].size,total:40,id:item.id});
      }
    }
    for(const item of items.filter(item=>!rows['google-native-only'].has(item.id))){await integrity();const value=prepared.get('google|'+item.id);if(!value)throw fail('STAGE9A_FRESH_PREPARATION_REQUIRED');const screened=await scoped('screen-native',item,'google',()=>boundary.screenQuestionOnly(value,{setup:'google-native-only',shadowEvaluation:true,dependencies}));assertNoFatal();await saveRow('google-native-only',item,adaptStage9aRow({item,prepared:value,screened,legacyRow:finishStage6fRow(item,value,screened,{nativeReplay:true})}));await progress({phase:'screened-native',completed:rows['google-native-only'].size,total:40,id:item.id});}
    for(const item of items.filter(item=>!rows['presidio-baseline'].has(item.id))){await integrity();const started=performance.now(),scan=await patterns.scanPresidio(item.content),available=scan.status==='ok';let candidate=available?item.content:'';
      for(const finding of [...(scan.findings??[])].sort((a,b)=>b.start-a.start))candidate=candidate.slice(0,finding.start)+'[redacted]'+candidate.slice(finding.end);
      const leak=scanStage6fCandidate(candidate,item.piiSeeds),blocked=!available||!leak.decodeAvailable,legacyRow={id:item.id,country:item.country,sourceHash:item.hash,questionHash:sha256(candidate),candidateAvailable:available&&leak.decodeAvailable&&Boolean(candidate.trim()),piiLeak:leak.leak,error:blocked,hypotheticalBlocked:blocked,layerBlocks:blocked?[{layerId:'presidio',code:'PRESIDIO_UNAVAILABLE',availability:true}]:[],stages:[{layerId:'presidio',status:blocked?'ERROR':'PASS',latencyMs:performance.now()-started}],actualCloudCalls:0};
      await durableStage6fJson(candidatePath('presidio',item),{identity:identityHash,executionId,itemHash:item.hash,question:candidate,questionHash:sha256(candidate),scan:leak});await saveRow('presidio-baseline',item,adaptStage9aRow({item,legacyRow}));await progress({phase:'presidio',completed:rows['presidio-baseline'].size,total:40,id:item.id});
    }
    await integrity();const finalTags=await fetch('http://127.0.0.1:11434/api/tags').then(reply=>reply.json());assertStage6fBaselineModels(modelIds.map(modelId=>({modelId,digest:finalTags.models?.find(row=>row.name===modelId)?.digest})),baselines.stage6f.environment.models);
    const journal=await readStage6fJournal(requestJournal),network={...fence.status(),scope:'All retained invocations including resumed work',localRequests:journal.filter(row=>['local_model','local_metadata'].includes(row.kind)).length,modelCalls:journal.filter(row=>row.kind==='local_model').length,metadataRequests:journal.filter(row=>row.kind==='local_metadata').length,blockedExternalRequests:journal.filter(row=>row.kind==='external_denied').length,blockedLocalRequests:journal.filter(row=>row.kind==='local_denied').length};
    if(network.externalRequests||network.blockedExternalRequests||network.blockedLocalRequests)throw fail('STAGE9A_UNEXPECTED_NETWORK');
    const dirty=source.harness.dirtyPaths,publicHarness={hash:source.harness.hash,files:source.harness.files,gitHead:source.harness.gitHead,dirtyPaths:dirty.filter(name=>Object.hasOwn(source.harness.files,name)),otherDirtyPathHashes:dirty.filter(name=>!Object.hasOwn(source.harness.files,name)).map(name=>sha256(name))};
    const timestamp=new Date().toISOString(),provenance={schemaVersion:1,kind:'stage9a-S3-measurement-provenance',runId,timestamp,timestampAwst:formatStage6fAwst(timestamp),identityHash,identity,source:{hash:source.hash,files:source.files,core:source.core,harness:publicHarness},environment,privacyEnvironment,promptGuard,network,settings:await assertClosed(),policySnapshot:JSON.parse(policySnapshot),productionPolicyEnabled:false,maxTransportAttempts:2,transportBackoffMs:[1000],unfinishedResume:'Fresh preparation and new execution-scoped actual calls; finished identity-bound rows only are skipped.',protocolRepairs:'Existing locked local structured-output/span repair protocol unchanged; these returned outcomes are distinct from transport retries.',runOrder:['prompt-guard-86m-warmup','prompt-guard-22m-warmup','prepare-meta','prepare-google','screen-meta','screen-google','screen-native','presidio'],warmups:await readStage6fJournal(path.join(privateDirectory,'warmups.jsonl')),transportAttempts:await readStage6fJournal(path.join(privateDirectory,'transport-attempts.jsonl')),cloudCalls:0,spendUsd:0,liveDispatchEnabled:false};
    await mkdir(publicDirectory,{recursive:true});await durableStage6fJson(path.join(publicDirectory,'provenance.json'),provenance);const provenanceSha256=sha256(await readFile(path.join(publicDirectory,'provenance.json'),'utf8'));
    const rowsBySetup=Object.fromEntries(setupIds.map(setup=>[setup,items.map(item=>rows[setup].get(item.id))]));
    const report=buildStage9aHoldoutReport({runId,timestamp,rowsBySetup,manifest:input.manifest,baseline,provenance:{sourceHash:source.hash,sourceCommit:source.core.sourceCommit,harnessHash:source.harness.hash,corpusSha256:input.hashes.corpus,manifestSha256:input.hashes.manifest,identityHash,configHash,policyHash},measurement:{provenanceSha256,provenanceFile:'provenance.json'}});
    await durableStage6fJson(path.join(publicDirectory,'report.json'),report);await writeFile(path.join(publicDirectory,'summary.md'),renderStage9aHoldoutReport(report));const reportHash=sha256(await readFile(path.join(publicDirectory,'report.json'),'utf8'));await durableStage6fJson(path.join(privateDirectory,'final-rows.json'),{identity:identityHash,rows:rowsBySetup,reportHash,provenanceHash:provenanceSha256,summaryHash:sha256(await readFile(path.join(publicDirectory,'summary.md'),'utf8'))});await progress({phase:'complete',gate:report.gate.status,reportHash});
    return{...report,directory:path.relative(root,publicDirectory).split(path.sep).join('/')};
  }catch(error){
    const code=safeCode(error);await mkdir(publicDirectory,{recursive:true});const existing=await optionalStage6fJson(path.join(publicDirectory,'failure.json'));
    if(!existing)await durableStage6fJson(path.join(publicDirectory,'failure.json'),{schemaVersion:1,runId,stage:'9a',step:'S3',timestamp:new Date().toISOString(),code,identityHash:identityHash??null,completed:Object.fromEntries(setupIds.map(setup=>[setup,rows[setup].size])),cloudCalls:0,spendUsd:0});
    throw fail(code);
  }finally{await patterns?.closePrivacyWorker?.();pg?.closePromptGuardWorkers?.();fence.restore();await release();}
}
