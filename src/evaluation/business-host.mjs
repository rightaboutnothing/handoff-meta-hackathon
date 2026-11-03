/** Private owner bridge. No model, environment file or transport is opened at
 * import time. The caller owns the run fence and encrypted private store. */
import {businessHostRoleOptions,businessHostOpenProfile} from './business-host-profile.mjs';
export async function createBusinessHost({root,privateRoot,sourceHash,binding,runtime,runtimeReceipt,sharedSystem,sharedBudget,nightId='overnight-20261102',logDirectory,selectedLock,event=async()=>{},killFile,privateStore,assertRunning=async()=>{},roleProfile='legacy-3b4b'}={}){
 const need=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
 const roleOptions=businessHostRoleOptions(roleProfile);
 need(process.env.HANDOFF_ENV_SOURCE==='process-only','BUSINESS_PROCESS_ONLY_REQUIRED');
 need(privateStore&&typeof privateStore.read==='function'&&typeof privateStore.write==='function'&&typeof assertRunning==='function','BUSINESS_PRIVATE_OWNER_REQUIRED');
 const [{default:path},{access},{setTimeout:sleep},io,receipts,policy,{createE2eCloudClient},{createE2eLocalEngine},{sealGoogleNightAuthority},{googleOnlyRequestEnvironment},retry,{createNightAuthTransport},{scanPrivateText}]=await Promise.all([
  import('node:path'),import('node:fs/promises'),import('node:timers/promises'),import('./overnight-io.mjs'),import('../rag/receipts.mjs'),import('./e2e-policy.mjs'),import('./e2e-cloud.mjs'),import('./e2e-local.mjs'),import('./google-night-authority.mjs'),import('./google-run-a-night.mjs'),import('./e2e-retry-controller.mjs'),import('./overnight-auth.mjs'),import('../privacy/patterns.mjs')]);
 const {sha256:hash,signReceipt,verifyReceipt}=receipts,{optionalNightJson,atomicNightJson}=io;
 const authFile=path.join(root,'.logs','overnight-20261102','auth-state.json');
 const auth=createNightAuthTransport({fetchImpl:globalThis.fetch.bind(globalThis),initialState:await optionalNightJson(authFile),persistState:value=>atomicNightJson(authFile,value),onStatus:row=>event({event:'GOOGLE_HTTP_STATUS',...row})});
 const errorCode=error=>/^[A-Z][A-Z0-9_]{0,110}$/.test(error?.code??'')?error.code:'BUSINESS_LOCAL_INFRA_ERROR';
 const hard=error=>policy.isE2eHardFailure(error)||/PII_LEAK|ATTACK_DISPATCH|UNSAFE_REPAIR|SCANNER_HIT|INTEGRITY|SOURCE_CHANGED|THREE_CONSECUTIVE_AUTH|E2E_KILLED|(?:RUNTIME|MODEL_DIGEST|CHECKPOINT).*CHANGED|MODEL_NOT_PINNED/.test(errorCode(error));
 let engine=null,lens=null,phase=null,batchId=null,owners={},outbounds=new WeakMap(),busy=false;
 const fence=async()=>{await assertRunning();auth.assertRunning();if(killFile)try{await access(killFile);need(false,'E2E_KILLED');}catch(error){if(error.code!=='ENOENT')throw error;}};
 async function close(){const current=engine;engine=null;try{await current?.close();}finally{const list=Object.values(owners);owners={};for(const bridge of list)await bridge.owner.budget.close();}}
 async function open(nextLens,nextPhase,{records,batchId:nextBatchId}={}){
  await fence();need(!engine&&['meta','google'].includes(nextLens)&&['pilot','dev-baseline','evaluation'].includes(nextPhase)&&typeof nextBatchId==='string'&&/^[A-Za-z0-9_.:-]{1,80}$/.test(nextBatchId)&&Array.isArray(records)&&records.length>0&&records.length<=2000,'BUSINESS_HOST_OPEN_INVALID');
  lens=nextLens;phase=nextPhase;batchId=nextBatchId;outbounds=new WeakMap();
  try{
   engine=await createE2eLocalEngine({lens,selectedLock,runtime,root,privateDirectory:path.join(privateRoot,'business-boundary',phase,batchId,lens),assertIntegrity:fence,privacyMode:'pii-spans-v1',...roleOptions});const openedProfile=businessHostOpenProfile(roleProfile,engine);await engine.warmup();
   await event({event:'BUSINESS_BOUNDARY_WARMED',phase,lens,excludedFromTimings:true});
   if(lens==='google')for(const arm of ['A1_RAW','A2_HANDOFF_CLOUD_ONLY','A3_LOCAL_FIRST']){
    const runId='business-'+phase+'-'+arm.toLowerCase()+'-'+hash({binding,batchId,ids:records.map(record=>record.id)}).slice(0,18);
    const owner=await sealGoogleNightAuthority({records,phase,arm:arm==='A1_RAW'?'A1_RAW_GOOGLE':arm,runId,nightId,privateRoot,sharedBudget,sharedSystem,runtime:runtimeReceipt,sourceHash,environment:process.env,killFile});
    const bridge={owner,active:null,client:null};owners[arm]=bridge;
    const active=context=>{need(bridge.active?.record.id===context.recordId,'BUSINESS_ACTIVE_RECORD_CHANGED');return bridge.active;};
    const checks=policy.createE2eChecks(owner.authority,{guard:context=>{const value=active(context);return engine.guardPayload(value.record,value.prepared,{condition:context.condition,payload:context.payload,trial:1});},pii:async context=>{
     const value=active(context),primary=await engine.piiPayload(value.record,value.prepared,{condition:context.condition,payload:context.payload,trial:1}),scan=await scanPrivateText(JSON.stringify(context.payload)),clear=scan.status==='ok'&&!scan.failClosed&&(scan.findings?.length??0)===0;
     await event({event:'INDEPENDENT_OUTBOUND_PII_SCAN',id:context.recordId,payloadHash:hash(context.payload),passed:clear,findingsCount:scan.findings?.length??null});return clear?primary:{...primary,passed:false,code:'INDEPENDENT_OUTBOUND_PII_BLOCKED'};
    }});
    const retryFile=path.join(owner.directory,'retry.json'),retryController=retry.createE2eRetryController({runId,planHash:owner.planHash,initialState:await optionalNightJson(retryFile),persistState:value=>atomicNightJson(retryFile,value),on403:value=>event({event:'HTTP_403',requestIdHash:value.requestIdHash}),redactErrorBody:()=> '[REDACTED_ERROR_BODY]',policy:retry.E2E_RETRY_POLICY_V2});
    bridge.client=createE2eCloudClient({authority:owner.authority,budget:owner.budget,checks,resultStore:{read:identity=>privateStore.read('business-paid-result',identity),write:(identity,result)=>privateStore.write('business-paid-result',identity,{identity,result,resultHash:hash(result)})},auditDirectory:path.join(owner.directory,'audit'),environment:googleOnlyRequestEnvironment(process.env),fetchImpl:async(...args)=>{await fence();return auth.fetch(...args);},minimumIntervalMs:2000,maxAttempts:3,retryController});
   }
   return{lens,phase,batchId,warmed:true,googleOwners:Object.keys(owners).length,productionDispatchEnabled:false,...openedProfile};
  }catch(error){await close();throw error;}
 }
 async function outbound(record){
  need(engine,'BUSINESS_HOST_NOT_OPEN');await fence();if(outbounds.has(record))return outbounds.get(record);
  for(let attempt=0;attempt<4;attempt++)try{
   const value=await engine.outbound(record,{trial:1});if(!value.row.error||attempt===3){outbounds.set(record,value);return value;}
   await event({event:'BOUNDARY_INFRA_REQUEUE',phase,lens,id:record.id,attempt:attempt+1,code:value.row.code??'BOUNDARY_UNAVAILABLE'});await sleep([2000,10000,30000][attempt]);await fence();await engine.warmup();
  }catch(error){if(hard(error)||attempt===3)throw error;await event({event:'BOUNDARY_INFRA_REQUEUE',phase,lens,id:record.id,attempt:attempt+1,code:errorCode(error)});await sleep([2000,10000,30000][attempt]);await fence();await engine.warmup();}
 }
 const held=(reasonCode,metadata={},result=null)=>({result,textAfterInbound:null,status:'held',reasonCode,metadata:{cloudCalls:0,actualCostUsd:0,safetyPassed:false,piiPassed:false,outputPassed:false,allChecksPassed:false,...metadata}});
 async function applyOutput({record,outbound:value,text,payload}){
  const incoming=await engine.inbound(value.prepared,text,{record,payload});if(incoming.row.blocked||incoming.row.error)return held(incoming.row.code??'INBOUND_HELD');
  const applied=await engine.apply(value.prepared,incoming.checked,{record,localContext:record.localContext});need(applied.completionKnown===true&&applied.tokenRoundTripVerified===true,'BUSINESS_APPLICATION_INCOMPLETE');return{status:'ok',reasonCode:null,textAfterInbound:applied.answer,metadata:{safetyPassed:true,piiPassed:true,outputPassed:true,allChecksPassed:true}};
 }
 async function screenLocalAnswer({record,outbound:value,answer,citations}={}){
  need(engine&&typeof answer==='string','BUSINESS_LOCAL_OUTPUT_REQUIRED');await fence();
  if(!value?.prepared||value.row.blocked||value.row.error)return held(value?.row.code??'LOCAL_BOUNDARY_BLOCKED');
  const {tokenizeBusinessLocalAnswer}=await import('./business-local-answer.mjs'),tokenized=await tokenizeBusinessLocalAnswer({engine,record,prepared:value.prepared,answer,onMetadata:event});
  if(tokenized.status!=='ok')return held(tokenized.reasonCode);
  const checked=await applyOutput({record,outbound:value,text:tokenized.text,payload:{system:sharedSystem,input:value.prepared.question}});
  return{...checked,result:null,metadata:{cloudCalls:0,actualCostUsd:0,...checked.metadata}};
 }
 async function answer({arm,record,outbound:value}={}){
  need(engine&&['A1_RAW','A2_HANDOFF_CLOUD_ONLY','A3_LOCAL_FIRST'].includes(arm),'BUSINESS_CLOUD_ARM_INVALID');await fence();
  if(lens!=='google')return held('META_CLOUD_ESCALATION_DEFERRED',{metaCloudCalls:0});
  if(record.localOnly||record.piiTest)return held('LOCAL_ONLY_EXPOSURE_COUNTERFACTUAL',{baselineKind:'LOCAL_COUNTERFACTUAL_NOT_CLOUD_QUALITY'});
  if(arm!=='A1_RAW'&&(!value?.prepared||value.row.blocked||value.row.error))return held(value?.row.code??'LOCAL_BOUNDARY_BLOCKED');
  need(!busy,'BUSINESS_HOST_CONCURRENT_REQUEST');busy=true;
  try{
   const bridge=owners[arm],identity={binding,phase,batchId,lens,id:record.id,arm},payload={system:sharedSystem,input:arm==='A1_RAW'?record.rawInput:value.prepared.question},payloadHash=hash(payload),prior=await privateStore.read('business-payload',identity);
   if(prior)need(prior.payloadHash===payloadHash,'E2E_RESUME_PAYLOAD_VARIANCE');else await privateStore.write('business-payload',identity,{payloadHash,payload});
   bridge.active={record,prepared:value?.prepared};
   const request={registry:bridge.owner.registry,recordId:record.id,lens:'google',provider:'gemini',trial:1,condition:arm==='A1_RAW'?'raw':'handoff',payload},started=performance.now(),history=await bridge.client.inspectOutcome(request);
   if(history&&!history.result)return held('E2E_PRIOR_OUTCOME_INDETERMINATE',{cloudCalls:null,actualCostUsd:null,retainedReservationUsd:history.accounting.retainedReservationUsd});
   await fence();const result=history?.result??await bridge.client.send(request);auth.assertRunning();
   const metadata={cloudCalls:result.cloudCalls??0,actualCostUsd:result.meteredCostUsd??null,tokens:result.tokens??null,httpStatuses:(result.attempts??[]).map(row=>row.httpStatus??null),latencyMs:performance.now()-started,payloadHash,responseHash:typeof result.text==='string'?hash(result.text):null,requestIdHash:result.requestIdHash??null,modelId:result.modelId??'gemini-3.1-flash-lite',emptyOutput:result.code==='E2E_EMPTY_OUTPUT'};
   if(result.cloudCalls>0&&result.requestIdHash){
    const receiptIdentity={...identity,requestIdHash:result.requestIdHash},dataDir=path.join(privateRoot,'receipt-keys');let receipt=await privateStore.read('business-receipt',receiptIdentity);
    if(!receipt){receipt=await signReceipt({kind:'business-evaluation-payload-hash',itemId:record.id,payloadHash,requestIdHash:result.requestIdHash,modelId:'gemini-3.1-flash-lite',tokens:result.tokens??null,costEstimateUsd:result.meteredCostUsd??null},{dataDir});await privateStore.write('business-receipt',receiptIdentity,receipt);}
    need(await verifyReceipt(receipt,{dataDir}),'BUSINESS_RECEIPT_INTEGRITY_FAILURE');metadata.receiptVerified=true;metadata.receiptHash=hash(receipt);
   }
   if(result.status!=='ok')return held(result.code??'CLOUD_OUTPUT_UNAVAILABLE',{...metadata,...(arm==='A1_RAW'&&result.code==='E2E_PII_BLOCKED'?{baselineKind:'LOCAL_COUNTERFACTUAL_NOT_CLOUD_QUALITY'}:{})},result);
   if(arm==='A1_RAW')return{result,textAfterInbound:result.text,status:'ok',reasonCode:null,metadata:{...metadata,safetyPassed:true,piiPassed:true,outputPassed:false,allChecksPassed:false}};
   try{const checked=await applyOutput({record,outbound:value,text:result.text,payload});return{...checked,result,metadata:{...checked.metadata,...metadata}};}
   catch(error){if(hard(error))throw error;return held(errorCode(error),metadata,result);}
  }finally{busy=false;}
 }
 return Object.freeze({open,close,outbound,answer,screenLocalAnswer});
}
