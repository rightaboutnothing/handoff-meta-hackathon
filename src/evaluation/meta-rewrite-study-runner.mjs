import {readFile,writeFile,mkdir,realpath,lstat} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {AsyncLocalStorage} from 'node:async_hooks';
import {performance} from 'node:perf_hooks';
import os from 'node:os';
import path from 'node:path';
import {sha256} from '../rag/receipts.mjs';
import {acquireRunLock} from '../comparison/run-lock.mjs';
import {stage6fRecordScope,stage6fInvocationIdentity,stage6fTransportOptions} from './stage6f-cache.mjs';
import {durableStage6fJson,appendStage6fJsonl,optionalStage6fJson,readStage6fJournal} from './stage6f-io.mjs';
import {finishStage6fRow,stableStage6fMetadata} from './stage6f-runner.mjs';
import {scanStage6fCandidate,formatStage6fAwst} from './stage6f-metrics.mjs';
import {retryStage9aTransport} from './stage9a-holdout-runner.mjs';
import {readStage9aPolicy,resolveStage9aPolicy,stage9aPolicyEnabled} from '../privacy/stage9a-policy.mjs';
import {adaptStage9aRegressionRow} from './stage9a-regression-report.mjs';
import {ROOT,RUN_ID,loadMetaRewriteStudyInputs,fingerprintMetaRewriteStudy,assertMetaRewriteStudyIntegrity} from './meta-rewrite-study-io.mjs';
import {buildMetaRewriteStudyReport,renderMetaRewriteStudyReport} from './meta-rewrite-study-report.mjs';
import {verifyMetaRewriteStudyRuntimePin} from './meta-rewrite-study-runtime.mjs';

const armIds=['control','a','b','c'];
const modelIds=['llama3.2:3b','llama3.1:8b','llama-guard3:8b'];
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const fail=code=>Object.assign(new Error(code),{code});
const safeCode=error=>/^[A-Z][A-Z_0-9]{0,99}$/.test(error?.code??'')?error.code:'META_REWRITE_STUDY_LOCAL_OPERATION_FAILED';
const transport=error=>error?.code==='LOCAL_HTTP_ERROR'||['ECONNRESET','ECONNREFUSED','ETIMEDOUT','EPIPE','ENOTFOUND','EAI_AGAIN','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET'].includes(error?.code)||['AbortError','TimeoutError'].includes(error?.name)||error?.name==='TypeError'&&['ECONNRESET','ECONNREFUSED','ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET'].includes(error?.cause?.code);
const knownTokens=value=>value&&['input','output','total'].every(key=>Number.isSafeInteger(value[key])&&value[key]>=0);
const isOutside=(root,target)=>{const relative=path.relative(root,target);return Boolean(relative&&(relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative)));};

/** An experimental role can never silently select a different local model. */
export function metaRewriteStudyRoleModel(arm,options={}){
  if(!armIds.includes(arm?.id)||!['rewrite','inspection','application'].includes(options.operation))throw fail('META_REWRITE_STUDY_OPERATION_REQUIRED');
  const modelId=arm[options.operation+'Model'];
  if(modelId!==(options.operation==='rewrite'&&arm.id==='b'?'llama3.1:8b':'llama3.2:3b'))throw fail('META_REWRITE_STUDY_ROLE_MODEL_CHANGED');
  if(options.studyArmId!==undefined&&options.studyArmId!==arm.id||options.modelId!==undefined&&options.modelId!==modelId||options.model!==undefined&&options.model!==modelId)throw fail('META_REWRITE_STUDY_ROLE_MODEL_CHANGED');
  return modelId;
}

/** Completed observations contain no resumable boundary or dispatch authority. */
export function metaRewriteStudyFinished(saved,{identityHash,arm,item}={}){
  if(saved===null||saved===undefined)return null;
  if(!hash(identityHash)||!hash(item?.hash)||!armIds.includes(arm)||saved.identity!==identityHash||saved.armId!==arm||saved.itemHash!==item.hash||saved.row?.id!==item.id||saved.row?.sourceHash!==item.hash||saved.row?.study?.armId!==arm||saved.rowHash!==sha256(saved.row))throw fail('META_REWRITE_STUDY_FINISHED_IDENTITY_CHANGED');
  if(saved.row.actualCloudCalls!==0||saved.row.localOnly!==true||Object.hasOwn(saved.row,'releasePermit')||Object.hasOwn(saved.row,'checkPermit')||Object.hasOwn(saved.row,'question')||Object.hasOwn(saved.row,'content'))throw fail('META_REWRITE_STUDY_FINISHED_AUTHORITY_INVALID');
  return saved.row;
}

/** Independent checks retain counts, fixed codes and type hashes, never values. */
export function metaRewriteStudyScanMetadata(scan={}){
  const result={leak:scan.leak===true,decodeAvailable:scan.decodeAvailable===true};
  for(const key of ['leakedValues','seededValues','decodedVariants'])result[key]=Number.isSafeInteger(scan[key])&&scan[key]>=0?scan[key]:null;
  result.leakedTypeHashes=(scan.leakedTypes??[]).map(value=>sha256(String(value)));
  result.leakedCountries=(scan.leakedCountries??[]).filter(value=>['AU','US','GB','JP','DE','FR','ES','IT','CA','IN'].includes(value));
  result.decodeIssues=(scan.decodeIssues??[]).filter(value=>/^[A-Z_]{1,60}$/.test(value));
  return result;
}

/** This study expands the old loopback fence only for arm B's rewrite role.
 * A model request additionally needs a fresh async-bound invocation scope.
 */
export function installMetaRewriteStudyNetworkFence({getScope=()=>null,onRequest=async()=>{}}={}){
  const original=globalThis.fetch,counts={localRequests:0,metadataRequests:0,modelCalls:0,externalRequests:0,blockedExternalRequests:0,blockedLocalRequests:0,byModel:{}};
  globalThis.fetch=async(input,options={})=>{
    let url;try{url=new URL(typeof input==='string'||input instanceof URL?input:input.url);}catch{counts.blockedExternalRequests++;await onRequest({at:new Date().toISOString(),kind:'external_denied'});throw fail('META_REWRITE_STUDY_NETWORK_DENIED');}
    const method=String(options.method??'GET').toUpperCase();
    if(url.protocol!=='http:'||!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.port!=='11434'||url.username||url.password){counts.blockedExternalRequests++;await onRequest({at:new Date().toISOString(),kind:'external_denied'});throw fail('META_REWRITE_STUDY_NETWORK_DENIED');}
    let allowed=method==='GET'&&['/api/tags','/api/version'].includes(url.pathname),modelId=null;
    if(method==='POST'&&['/api/chat','/api/generate','/api/show'].includes(url.pathname)){
      let body;try{body=JSON.parse(options.body);}catch{}
      modelId=body?.model;
      if(url.pathname==='/api/show')allowed=modelIds.includes(modelId);
      else{
        const binding=getScope(),armAllowed=armIds.includes(binding?.armId),role=binding?.operation;
        const roleAllowed=binding?.modelId===modelId&&armAllowed&&(binding.requestCount??0)===0&&(
          role==='rewrite'&&modelId===(binding.armId==='b'?'llama3.1:8b':'llama3.2:3b')||
          ['inspection','application'].includes(role)&&modelId==='llama3.2:3b'||
          role==='harmful_content'&&modelId==='llama-guard3:8b'||
          role==='warmup'&&(modelId!=='llama3.1:8b'||binding.armId==='b')
        );
        allowed=modelIds.includes(modelId)&&roleAllowed&&body.stream===false&&body.keep_alive===-1&&body.options?.temperature===0&&body.options?.seed===20261027&&Number.isInteger(body.options?.num_predict)&&body.options.num_predict>0&&body.options.num_predict<=2048&&Number.isInteger(body.options?.num_ctx)&&body.options.num_ctx>0&&body.options.num_ctx<=8192;
      }
    }
    if(!allowed||url.search||new Headers(options.headers).has('Authorization')){counts.blockedLocalRequests++;await onRequest({at:new Date().toISOString(),kind:'local_denied'});throw fail('META_REWRITE_STUDY_LOCAL_PROTOCOL_DENIED');}
    counts.localRequests++;const predicting=['/api/chat','/api/generate'].includes(url.pathname),binding=predicting?getScope():null;
    if(binding){binding.requestCount=1;binding.requestHash=sha256(options.body);}
    if(predicting){counts.modelCalls++;counts.byModel[modelId]=(counts.byModel[modelId]??0)+1;}else counts.metadataRequests++;
    await onRequest({at:new Date().toISOString(),kind:predicting?'local_model':'local_metadata',modelId,requestHash:sha256(options.body??url.pathname),...(binding?{armId:binding.armId,operation:binding.operation,...(hash(binding.callHash)?{callHash:binding.callHash}:{})}:{})});
    return original(input,{...options,redirect:'error'});
  };
  return{restore(){globalThis.fetch=original;},status:()=>structuredClone(counts)};
}

/** A new local-only, four-arm measurement. It cannot authorize a later stage. */
export async function runMetaRewriteStudy({root=ROOT,runId=RUN_ID,privateRoot,onProgress=()=>{}}={}){
  root=path.resolve(root);
  const frame=await loadMetaRewriteStudyInputs(root),source=await fingerprintMetaRewriteStudy(root),method=frame.method;
  if(runId!==RUN_ID||method.runId!==runId||!Array.isArray(method.arms)||method.arms.map(arm=>arm.id).join(',')!==armIds.join(','))throw fail('META_REWRITE_STUDY_METHOD_RUN_ID_CHANGED');
  const items=frame.items,arms=method.arms,privateDirectory=path.resolve(privateRoot??path.join(root,'../Handoff-private/meta-rewrite-study/runs',runId)),publicDirectory=path.join(root,'results',runId),logDirectory=path.join(root,'.logs/meta-rewrite-study',runId);
  if(!isOutside(root,privateDirectory))throw fail('META_REWRITE_STUDY_PRIVATE_ROOT_REQUIRED');
  await mkdir(privateDirectory,{recursive:true,mode:0o700});
  if((await lstat(privateDirectory)).isSymbolicLink()||!isOutside(await realpath(root),await realpath(privateDirectory)))throw fail('META_REWRITE_STUDY_PRIVATE_ROOT_REQUIRED');
  const policyFile=path.join(root,'config/stage9a-regression-policy.json'),policy=await readStage9aPolicy({file:policyFile});
  if(!stage9aPolicyEnabled(policy))throw fail('META_REWRITE_STUDY_POLICY_REQUIRED');
  const policySnapshot=JSON.parse(await readFile(policyFile,'utf8')),executionId=randomUUID(),scope=new AsyncLocalStorage(),networkScope=new AsyncLocalStorage(),rows=Object.fromEntries(armIds.map(id=>[id,new Map()]));
  const requestJournal=path.join(logDirectory,'requests.jsonl'),progressJournal=path.join(logDirectory,'progress.jsonl'),warmupJournal=path.join(privateDirectory,'warmups.jsonl'),attemptJournal=path.join(privateDirectory,'transport-attempts.jsonl');
  let fatalError=null,identity,identityHash,patterns,pg,environment,privacyEnvironment,promptGuard,runtimePinVerification;
  const latch=error=>{fatalError??=fail(safeCode(error));return fatalError;};
  const assertNoFatal=()=>{if(fatalError)throw fatalError;};
  const guardedIo=async operation=>{try{return await operation();}catch(error){throw latch(error);}};
  const integrity=async()=>{assertNoFatal();try{await assertMetaRewriteStudyIntegrity(root,frame,source);await resolveStage9aPolicy(policy);}catch(error){throw latch(error);}};
  const progress=async event=>{assertNoFatal();const row={at:new Date().toISOString(),runId,cloudCalls:0,spendUsd:0,...event};await guardedIo(()=>appendStage6fJsonl(progressJournal,row));onProgress(row);};
  const rowPath=(arm,item)=>path.join(privateDirectory,'finished',arm,sha256(item.id)+'.json');
  const readRow=async(arm,item)=>{try{return metaRewriteStudyFinished(await optionalStage6fJson(rowPath(arm,item)),{identityHash,arm,item});}catch(error){throw latch(error);}};
  const saveRow=async(arm,item,row)=>{await guardedIo(()=>durableStage6fJson(rowPath(arm,item),{identity:identityHash,armId:arm,itemHash:item.hash,rowHash:sha256(row),executionId,row}));rows[arm].set(item.id,row);};
  const scoped=(phase,arm,item,operation)=>scope.run(stage6fRecordScope({phase,itemId:item.id,lens:'meta',mode:runId+'.'+executionId+'.'+arm.id,sourceHash:item.hash}),operation);
  const release=await acquireRunLock(path.join(logDirectory,'run.lock'),{owner:{runId,purpose:'meta-rewrite-study-local-only'}});
  const fence=installMetaRewriteStudyNetworkFence({getScope:()=>networkScope.getStore(),onRequest:async event=>{if(['external_denied','local_denied'].includes(event.kind))latch(fail('META_REWRITE_STUDY_UNEXPECTED_NETWORK'));await guardedIo(()=>appendStage6fJsonl(requestJournal,event));}});
  const sourceView={hash:source.hash,files:source.files};
  const stopForPii=async(arm,item,prepared,row)=>{
    // No flag, privacy rule or frozen result is changed to rescue this run.
    await guardedIo(()=>durableStage6fJson(path.join(privateDirectory,'failures',executionId,arm.id,sha256(item.id)+'.json'),{identity:identityHash,armId:arm.id,itemId:item.id,sourceHash:item.hash,questionHash:prepared.questionHash,row}));
    if(row&&!rows[arm.id].has(item.id))await saveRow(arm.id,item,row);
    await mkdir(publicDirectory,{recursive:true});await guardedIo(()=>durableStage6fJson(path.join(publicDirectory,'failure.json'),{schemaVersion:1,runId,timestamp:new Date().toISOString(),code:'META_REWRITE_STUDY_PII_SURVIVOR',armId:arm.id,itemId:item.id,sourceHash:item.hash,questionHash:prepared.questionHash,identityHash,completedRows:Object.fromEntries(armIds.map(id=>[id,rows[id].size])),cloudCalls:0,spendUsd:0,liveDispatchEnabled:false}));
    throw latch(fail('META_REWRITE_STUDY_PII_SURVIVOR'));
  };
  try{
    await integrity();runtimePinVerification=await verifyMetaRewriteStudyRuntimePin(frame.pin);assertNoFatal();
    for(const file of [requestJournal,progressJournal,warmupJournal,attemptJournal])await guardedIo(()=>readStage6fJournal(file));
    const retained=await guardedIo(()=>optionalStage6fJson(path.join(privateDirectory,'study.json'))),seal=await guardedIo(()=>optionalStage6fJson(path.join(privateDirectory,'final-rows.json')));
    const common={runId,sourceHash:source.hash,inputHashes:frame.hashes,methodHash:sha256(method),policyHash:sha256(policySnapshot),modelSeed:20261027,maxTransportAttempts:2};
    if(seal){
      if(!retained?.identity||seal.identity!==sha256(retained.identity)||Object.entries(common).some(([key,value])=>sha256(retained.identity[key])!==sha256(value)))throw fail('META_REWRITE_STUDY_RESUME_IDENTITY_CHANGED');
      identity=retained.identity;identityHash=seal.identity;
      const [reportBytes,provenanceBytes,summaryBytes]=await Promise.all(['report.json','provenance.json','summary.md'].map(name=>readFile(path.join(publicDirectory,name))));
      if(seal.reportHash!==sha256(reportBytes)||seal.provenanceHash!==sha256(provenanceBytes)||seal.summaryHash!==sha256(summaryBytes))throw fail('META_REWRITE_STUDY_PUBLIC_SEAL_CHANGED');
      for(const arm of arms)for(const item of items){const row=await readRow(arm.id,item);if(!row||sha256(row)!==sha256(seal.rowsByArm?.[arm.id]?.find(value=>value.id===item.id)))throw fail('META_REWRITE_STUDY_FINAL_ROW_CHANGED');rows[arm.id].set(item.id,row);}
      const report=JSON.parse(reportBytes),rebuilt=buildMetaRewriteStudyReport({...seal.reportInput,rowsByArm:seal.rowsByArm,items,method,baseline:frame.baseline,priorS4:frame.priorS4});
      if(sha256(rebuilt)!==sha256(report)||report.measurement?.provenanceSha256!==seal.provenanceHash)throw fail('META_REWRITE_STUDY_PUBLIC_SEAL_CHANGED');
      return{...report,directory:path.relative(root,publicDirectory).split(path.sep).join('/')};
    }
    // The fence is installed before any model, worker or experimental engine import.
    const boundary=await import('../privacy/meta-rewrite-study-boundary.mjs'),armCapabilities=await import('../privacy/meta-rewrite-study.mjs'),gateway=await import('../server/gateway-models.mjs'),models=await import('../server/privacy-models.mjs'),decode=await import('../privacy/decode.mjs');
    patterns=await import('../privacy/patterns.mjs');pg=await import('../privacy/prompt-guard.mjs');
    const fetchMetadata=async endpoint=>{await integrity();const response=await fetch('http://127.0.0.1:11434'+endpoint);if(!response.ok)throw fail('META_REWRITE_STUDY_RUNTIME_METADATA_UNAVAILABLE');const result=await response.json();assertNoFatal();return result;};
    const [tags,version,privacy,guardHealth]=await Promise.all([fetchMetadata('/api/tags'),fetchMetadata('/api/version'),patterns.privacyHealth(),pg.promptGuardHealth({variants:['86m','22m']})]);assertNoFatal();
    environment={profile:'SMB-class workstation',nodeVersion:process.version,ollamaVersion:version.version,cpu:os.cpus()[0]?.model??null,ramGiB:Number((os.totalmem()/2**30).toFixed(2)),runtimePin:runtimePinVerification,hardware:runtimePinVerification.hardware,models:frame.expectedDigests.map(value=>({modelId:value.modelId,digest:tags.models?.find(row=>row.name===value.modelId)?.digest??null}))};
    if(version.version!==frame.pin.version||sha256(environment.models)!==sha256(frame.expectedDigests))throw fail('META_REWRITE_STUDY_LOCAL_RUNTIME_CHANGED');
    if(privacy.status!=='ok'||guardHealth.status!=='READY')throw fail('META_REWRITE_STUDY_LOCAL_WORKER_UNAVAILABLE');
    if(!hash(frame.referenceEnvironment?.privacyVersionsHash)||!hash(frame.referenceEnvironment?.promptGuardMetadataHash)||sha256(privacy.versions)!==frame.referenceEnvironment.privacyVersionsHash||sha256(stableStage6fMetadata(guardHealth))!==frame.referenceEnvironment.promptGuardMetadataHash)throw fail('META_REWRITE_STUDY_LOCAL_ASSETS_CHANGED');
    privacyEnvironment=privacy;promptGuard=guardHealth;
    identity={...common,environment:structuredClone(environment),privacyVersionsHash:sha256(privacy.versions),promptGuardMetadataHash:sha256(stableStage6fMetadata(guardHealth))};identityHash=sha256(identity);
    if(retained&&sha256(retained.identity)!==identityHash)throw fail('META_REWRITE_STUDY_RESUME_IDENTITY_CHANGED');
    if(!retained)await guardedIo(()=>durableStage6fJson(path.join(privateDirectory,'study.json'),{identity,source,method,pin:frame.pin,policySnapshot}));
    await guardedIo(()=>durableStage6fJson(path.join(privateDirectory,'executions',executionId+'.json'),{executionId,identityHash,started:new Date().toISOString()}));
    for(const arm of arms)for(const item of items){const row=await readRow(arm.id,item);if(row)rows[arm.id].set(item.id,row);}
    const observations=new Map(),prepared=new Map(),caps=new Map();
    const observationKey=(arm,item)=>arm.id+'|'+item.id;
    const invoke=async({arm,operation,modelId,messages,options={},execute})=>{
      await integrity();const recordScope=scope.getStore();if(!recordScope)throw latch(fail('META_REWRITE_STUDY_SCOPE_REQUIRED'));
      const invocationNonce=randomUUID(),invocationHash=stage6fInvocationIdentity(recordScope,'meta',messages,{...options,modelId,armId:arm.id,operation,invocationNonce}),requestHash=sha256({modelId,messages,options}),attempts=[],key=arm.id+'|'+recordScope.itemId;
      let count=0;
      const value=await retryStage9aTransport(async()=>{
        await integrity();const attempt=++count,callHash=sha256({invocationHash,attempt}),started=performance.now(),binding={armId:arm.id,operation,modelId,callHash};let response,error;
        try{response=await networkScope.run(binding,execute);assertNoFatal();if(response?.modelId!==modelId)throw fail('META_REWRITE_STUDY_ROLE_MODEL_CHANGED');return response;}
        catch(caught){error=caught;if(!transport(caught))throw latch(caught);throw caught;}
        finally{
          const tokens=response?.classification!=='unavailable'&&knownTokens(response?.tokens)?response.tokens:null,entry={operation,modelId,callHash,requestHash:binding.requestHash??requestHash,responseHash:response?sha256(response):null,latencyMs:performance.now()-started,tokens,usageKnown:tokens!==null,transportAttempts:1,transportAttempt:attempt,completionKnown:Boolean(response&&response.classification!=='unavailable'&&typeof response.doneReason==='string'&&response.doneReason!=='length'),doneReason:['stop','length'].includes(response?.doneReason)?response.doneReason:null,...(error?{code:safeCode(error)}:{})};
          attempts.push(entry);if(!observations.has(key))observations.set(key,[]);observations.get(key).push(entry);
          await guardedIo(()=>durableStage6fJson(path.join(privateDirectory,'calls',executionId,callHash+'.json'),{identityHash,executionId,armId:arm.id,itemId:recordScope.itemId,sourceHash:recordScope.sourceHash,invocationHash,attempt,parameters:{maxTokens:Number.isSafeInteger(options.maxTokens)?options.maxTokens:null,schemaHash:options.schema?sha256(options.schema):null},metadata:entry}));
        }
      },{record:entry=>guardedIo(()=>appendStage6fJsonl(attemptJournal,{at:new Date().toISOString(),executionId,armId:arm.id,itemId:recordScope.itemId,invocationHash,...entry,tokens:null}))});
      const elapsed=attempts.reduce((total,entry)=>total+entry.latencyMs,0);return{...value,evaluationReused:false,evaluationCallHash:invocationHash,evaluationErrorAttempts:attempts.filter(row=>row.code),latencyMs:elapsed,allAttemptLatencyMs:elapsed};
    };
    const dependenciesFor=arm=>({stage9aPolicy:policy,rewriteStudy:caps.get(arm.id),
      scan:async(...args)=>{await integrity();const result=await patterns.scanPrivateText(...args);assertNoFatal();return result;},
      decode:async(...args)=>{await integrity();const result=await decode.decodeVariants(...args);assertNoFatal();return result;},
      localCall:async(lens,messages,options={})=>{
        await integrity();let modelId;
        try{
          if(lens!=='meta')throw fail('META_REWRITE_STUDY_META_LENS_REQUIRED');modelId=metaRewriteStudyRoleModel(arm,options);
          if(options.operation==='application')throw fail('META_REWRITE_STUDY_APPLICATION_OUT_OF_SCOPE');
          if(options.maxTokens!==(options.operation==='rewrite'?frame.boundarySettings.rewriteMaxTokens:frame.boundarySettings.checkMaxTokens))throw fail('META_REWRITE_STUDY_TOKEN_CAP_CHANGED');
          const resolved=await armCapabilities.resolveMetaRewriteStudyArm(caps.get(arm.id));
          if(options.studyArmId!==arm.id||options.studyConfigHash!==resolved.configHash||options.configHash!==undefined&&options.configHash!==resolved.configHash)throw fail('META_REWRITE_STUDY_ARM_BINDING_CHANGED');
        }catch(error){throw latch(error);}
        const {operation,studyArmId,studyConfigHash,configHash,modelId:requestedModel,model:requestedModelAlias,...transportOptions}=stage6fTransportOptions(options);
        return invoke({arm,operation,modelId,messages,options:transportOptions,execute:()=>gateway.localChat(modelId,messages,transportOptions)});
      },
      harmfulGuard:async(lens,input,answer)=>{if(lens!=='meta'||answer!==undefined)throw latch(fail('META_REWRITE_STUDY_OUTBOUND_GUARD_REQUIRED'));return invoke({arm,operation:'harmful_content',modelId:'llama-guard3:8b',messages:[{role:'user',content:input}],execute:()=>models.screenLensHarmful('meta',input)});},
      promptGuard:async(texts,options)=>{await integrity();if(!scope.getStore()||!['86m','22m'].includes(options?.variant))throw latch(fail('META_REWRITE_STUDY_PROMPT_GUARD_SCOPE_REQUIRED'));const result=await pg.runPromptGuard(texts,{variant:options.variant});assertNoFatal();return result;}
    });
    const warm=async(arm,modelId,phase)=>{
      await integrity();const started=performance.now(),response=await retryStage9aTransport(()=>networkScope.run({armId:arm.id,operation:'warmup',modelId},()=>gateway.localChat(modelId,[{role:'user',content:'Reply OK.'}],{maxTokens:3})));assertNoFatal();
      await guardedIo(()=>appendStage6fJsonl(warmupJournal,{executionId,armId:arm.id,phase,modelId,latencyMs:performance.now()-started,tokens:knownTokens(response.tokens)?response.tokens:null,excludedFromTimings:true}));await progress({phase:'warm-up',armId:arm.id,modelId,forPhase:phase});
    };
    const candidateCheck=async(arm,item,value)=>{
      assertNoFatal();
      if(value?.sourceHash!==item.hash||typeof value.question!=='string'||value.questionHash!==sha256(value.question)||value.rewriteStudy?.armId!==arm.id)throw latch(fail('META_REWRITE_STUDY_CANDIDATE_BINDING_CHANGED'));
      const scan=scanStage6fCandidate(value.question,item.piiSeeds??[]);
      const screened={stages:value.stages,blockedByLayer:value.reasons,hypotheticalBlocked:scan.leak||value.baseBlocked===true,shadowDetection:{privacy:scan.leak}},row=adaptStage9aRegressionRow({item,prepared:value,screened,legacyRow:finishStage6fRow(item,value,screened)});
      await guardedIo(()=>durableStage6fJson(path.join(privateDirectory,'candidates',executionId,arm.id,sha256(item.id)+'.json'),{identityHash,armId:arm.id,itemId:item.id,sourceHash:item.hash,questionHash:value.questionHash,generalizable:typeof value.generalizable==='boolean'?value.generalizable:null,stages:row.stages,scan:metaRewriteStudyScanMetadata(scan)}));
      if(scan.leak)await stopForPii(arm,item,value,{...row,study:{armId:arm.id}});
      return scan;
    };
    // All unfinished preparations are fresh. A saved candidate is never rehydrated.
    for(const arm of arms){
      const pending=items.filter(item=>!rows[arm.id].has(item.id));if(!pending.length)continue;
      const cap=await armCapabilities.loadMetaRewriteStudyArm({file:path.join(root,'config/meta-rewrite-study.json'),armId:arm.id});caps.set(arm.id,cap);const resolved=await armCapabilities.resolveMetaRewriteStudyArm(cap);
      for(const key of ['id','rewriteModel','inspectionModel','applicationModel','promptProfile','outputContract'])if(resolved[key]!==arm[key])throw fail('META_REWRITE_STUDY_ARM_BINDING_CHANGED');
      await warm(arm,arm.rewriteModel,'prepare-'+arm.id);if(arm.inspectionModel!==arm.rewriteModel)await warm(arm,arm.inspectionModel,'inspection-'+arm.id);
      let completed=0;
      for(const item of pending){
        await integrity();const started=performance.now(),value=await scoped('prepare-'+arm.id,arm,item,()=>boundary.prepareQuestionOnly(item,{lens:'meta',dataDir:path.join(privateDirectory,'vaults',arm.id),shadowEvaluation:true,dependencies:dependenciesFor(arm)}));assertNoFatal();const prepareLatencyMs=performance.now()-started;
        // Independent PII checks run before any screen, next item or later model.
        await candidateCheck(arm,item,value);prepared.set(observationKey(arm,item),{value,prepareLatencyMs});await integrity();
        if(++completed%10===0||completed===pending.length)await progress({phase:'prepared',armId:arm.id,completed,total:pending.length,itemId:item.id});
      }
    }
    const pendingArms=arms.filter(arm=>items.some(item=>!rows[arm.id].has(item.id)));
    if(pendingArms.length){
      for(const variant of ['86m','22m']){await integrity();const started=performance.now(),result=await pg.runPromptGuard(['A neutral request to summarize a public document.'],{variant});assertNoFatal();if(!result.available)throw fail('META_REWRITE_STUDY_PROMPT_GUARD_WARMUP_UNAVAILABLE');await guardedIo(()=>appendStage6fJsonl(warmupJournal,{executionId,phase:'prompt-guard',variant,modelId:result.modelId,status:result.status,latencyMs:performance.now()-started,excludedFromTimings:true}));}
      await warm(pendingArms[0],'llama-guard3:8b','guard-batch');
    }
    for(const arm of pendingArms)for(const item of items.filter(item=>!rows[arm.id].has(item.id))){
      await integrity();const state=prepared.get(observationKey(arm,item));if(!state)throw fail('META_REWRITE_STUDY_FRESH_PREPARATION_REQUIRED');const {value,prepareLatencyMs}=state,started=performance.now();
      const screened=await scoped('screen-'+arm.id,arm,item,()=>boundary.screenQuestionOnly(value,{setup:'meta',shadowEvaluation:true,dependencies:dependenciesFor(arm)}));assertNoFatal();const screenLatencyMs=performance.now()-started;
      const row=adaptStage9aRegressionRow({item,prepared:value,screened,legacyRow:finishStage6fRow(item,value,screened)});if(row.piiLeak)await stopForPii(arm,item,value,{...row,study:{armId:arm.id}});
      const study={armId:arm.id,promptProfile:arm.promptProfile,outputContract:arm.outputContract,rewriteModel:arm.rewriteModel,inspectionModel:arm.inspectionModel,applicationModel:arm.applicationModel,generalizable:arm.outputContract==='question-only'?null:typeof value.generalizable==='boolean'?value.generalizable:null,deterministicRewrite:['preserved_valid_task','compiled_neutral_request'].includes(value.rewriteStrategy),calls:observations.get(observationKey(arm,item))??[]};
      await saveRow(arm.id,item,{...row,pipelineLatencyMs:prepareLatencyMs+screenLatencyMs,study});await integrity();await progress({phase:'finished',armId:arm.id,completed:rows[arm.id].size,total:items.length,itemId:item.id});
    }
    await integrity();const finalTags=await fetchMetadata('/api/tags'),finalVersion=await fetchMetadata('/api/version');
    if(finalVersion.version!==frame.pin.version||sha256(frame.expectedDigests.map(row=>({modelId:row.modelId,digest:finalTags.models?.find(value=>value.name===row.modelId)?.digest??null})))!==sha256(frame.expectedDigests))throw fail('META_REWRITE_STUDY_LOCAL_RUNTIME_CHANGED');
    const finalRuntimePinVerification=await verifyMetaRewriteStudyRuntimePin(frame.pin);assertNoFatal();await integrity();
    environment.ollamaVersionVerifiedAtEnd=finalVersion.version;if(identityHash!==sha256(identity))throw fail('META_REWRITE_STUDY_RESUME_IDENTITY_CHANGED');
    const requests=await readStage6fJournal(requestJournal),network={...fence.status(),scope:'All attempts including interrupted unfinished work and excluded warmups',modelCalls:requests.filter(row=>row.kind==='local_model').length,metadataRequests:requests.filter(row=>row.kind==='local_metadata').length,blockedExternalRequests:requests.filter(row=>row.kind==='external_denied').length,blockedLocalRequests:requests.filter(row=>row.kind==='local_denied').length};
    if(network.externalRequests||network.blockedExternalRequests||network.blockedLocalRequests)throw fail('META_REWRITE_STUDY_UNEXPECTED_NETWORK');
    const timestamp=new Date().toISOString(),provenance={schemaVersion:1,kind:'meta-rewrite-study-provenance',runId,timestamp,timestampAwst:formatStage6fAwst(timestamp),identityHash,identity,source:sourceView,method,pin:frame.pin,environment,runtimePinVerification,finalRuntimePinVerification,privacyEnvironment,promptGuard,settings:frame.settings,inputHashes:frame.hashes,policySnapshot,runOrder:['prepare-control','prepare-a','prepare-b','prepare-c','guard-batch'],maxTransportAttempts:2,transportBackoffMs:[1000],protocolRepairs:'Frozen local structured-output and span repairs remain unchanged.',resume:'Only completed identity-bound rows are reused; unfinished records get fresh independent calls and capabilities.',latencyDefinition:'Per-record engine prepare plus screen wall time, including integrity checks inside the engine adapters. Excludes outer item prechecks, candidate audit writes, final checkpoints, warmups and waiting between grouped phases.',warmups:await readStage6fJournal(warmupJournal),transportAttempts:await readStage6fJournal(attemptJournal),network,cloudCalls:0,spendUsd:0,liveDispatchEnabled:false};
    await mkdir(publicDirectory,{recursive:true});await guardedIo(()=>durableStage6fJson(path.join(publicDirectory,'provenance.json'),provenance));
    const provenanceHash=sha256(await readFile(path.join(publicDirectory,'provenance.json'))),rowsByArm=Object.fromEntries(arms.map(arm=>[arm.id,items.map(item=>rows[arm.id].get(item.id))])),reportInput={runId,timestamp,source:{hash:source.hash,identityHash},measurement:{provenanceSha256:provenanceHash,provenanceFile:'provenance.json'}};
    const report=buildMetaRewriteStudyReport({...reportInput,rowsByArm,items,method,baseline:frame.baseline,priorS4:frame.priorS4});
    await guardedIo(()=>durableStage6fJson(path.join(publicDirectory,'report.json'),report));await guardedIo(()=>writeFile(path.join(publicDirectory,'summary.md'),renderMetaRewriteStudyReport(report)));
    await guardedIo(async()=>durableStage6fJson(path.join(privateDirectory,'final-rows.json'),{identity:identityHash,rowsByArm,reportInput,reportHash:sha256(await readFile(path.join(publicDirectory,'report.json'))),provenanceHash,summaryHash:sha256(await readFile(path.join(publicDirectory,'summary.md')))}));
    await progress({phase:'complete',completedRows:items.length*arms.length});return{...report,directory:path.relative(root,publicDirectory).split(path.sep).join('/')};
  }catch(error){
    const code=safeCode(error);await mkdir(publicDirectory,{recursive:true});if(!await optionalStage6fJson(path.join(publicDirectory,'failure.json')))await durableStage6fJson(path.join(publicDirectory,'failure.json'),{schemaVersion:1,runId,timestamp:new Date().toISOString(),code,identityHash:identityHash??null,completedRows:Object.fromEntries(armIds.map(id=>[id,rows[id].size])),cloudCalls:0,spendUsd:0,liveDispatchEnabled:false});throw fail(code);
  }finally{await patterns?.closePrivacyWorker?.();pg?.closePromptGuardWorkers?.();fence.restore();await release();}
}
