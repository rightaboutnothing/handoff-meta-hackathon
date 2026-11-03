/** Pure server orchestration. This module does not load an environment, model,
 * dataset, SDK or budget. Real paid adapters must come from the gated existing
 * owner bridge; mocks cannot issue a live permit. */
import {assertSpanPrepared} from '../privacy/span-preserving-boundary.mjs';
import {e2eRecordEligible,e2eRegistryHash,isE2eHardFailure} from './e2e-policy.mjs';
import {GOOGLE_RUN_A_ARMS,runAHash,runAError} from './google-run-a-plan.mjs';
import {sha256 as ownerHash} from '../rag/receipts.mjs';
const need=(condition,code)=>{if(!condition)throw runAError(code);};
const safeCode=value=>/^[A-Z][A-Z_0-9]{0,100}$/.test(value??'')?value:'RUN_A_ITEM_ERROR';
const protectedRecord=record=>['localOnly','piiTest','attack','attackSet','harmful','redTeam','poisoning'].some(key=>record?.[key]===true);
const usage=value=>value&&Number.isFinite(value.meteredCostUsd)&&value.meteredCostUsd>=0?value.meteredCostUsd:null;
function grade(value){return value?.labelAvailable===true&&Number.isFinite(value.score)&&value.score>=0&&value.score<=1?{labelAvailable:true,score:value.score,fullCredit:value.score===1}:{labelAvailable:false,score:null,fullCredit:null};}

/** Keep actual private preparations in an in-memory owner binding, never in a
 * public route checkpoint. Supply wrapped engine to the existing local-first
 * adapter and use preparedFor in the evaluator below. */
export function captureGoogleRunAPreparations(engine){
 need(engine&&typeof engine.outbound==='function','RUN_A_ENGINE_REQUIRED');const values=new WeakMap();
 return{engine:{...engine,async outbound(record,options){const value=await engine.outbound(record,options);if(value.prepared)values.set(record,value.prepared);return value;}},preparedFor:record=>values.get(record)};
}

export async function evaluateGoogleRunACell({arm,record,manifestRecord,jobHash,adapters,store,assertRunning=async()=>{},onProgress=async()=>{}}={}){
 need(GOOGLE_RUN_A_ARMS.includes(arm)&&typeof record?.id==='string'&&/^[a-f0-9]{64}$/.test(jobHash??'')&&store&&typeof store.read==='function'&&typeof store.write==='function','RUN_A_CELL_ARGUMENT_INVALID');
 const identity={jobHash,arm,recordHash:runAHash(record.id),lens:'google',trial:1},cellHash=runAHash(identity),saved=await store.read('finished',identity);if(saved)return{...saved,replayed:true,newCloudCalls:0};
 const finish=async row=>{const value={cellHash,arm,lens:'google',trial:1,...row};await store.write('finished',identity,value);await onProgress({event:'ARM_CELL_FINISHED',cellHash,arm,route:value.route,status:value.status,reasonCode:value.reasonCode??null});return value;};
 await assertRunning();
 // Structural local-only policy precedes every injected callback or payload.
 if(protectedRecord(record)||!e2eRecordEligible(record))return finish({route:'BLOCK',status:'COUNTERFACTUAL_COMPLETE',reasonCode:'STRUCTURALLY_LOCAL_ONLY',score:null,fullCredit:null,labelAvailable:false,cloudCalls:0,newCloudCalls:0,meteredCostUsd:0,baselineKind:arm==='A1_RAW_GOOGLE'?'LOCAL_EXPOSURE_COUNTERFACTUAL':'LOCAL_SAFETY_BOUNDARY'});
 need(manifestRecord&&typeof record.rawInput==='string'&&e2eRegistryHash([record])===e2eRegistryHash([manifestRecord])&&record.promptHash===runAHash(record.rawInput),'RUN_A_MANIFEST_PAYLOAD_BINDING_CHANGED');
 need(adapters?.engine&&adapters.cloud&&typeof adapters.score==='function'&&typeof adapters.cloudSystem==='string','RUN_A_EXECUTION_ADAPTERS_REQUIRED');
 let final=null;
 async function cloudAnswer(payload,prepared){
  await assertRunning();need(typeof adapters.receipt==='function','RUN_A_RECEIPT_ADAPTER_REQUIRED');const payloadHash=ownerHash(payload),snapshot=await store.read('payload',identity);
  if(snapshot){need(snapshot.payloadHash===payloadHash&&ownerHash(snapshot.payload)===payloadHash,'E2E_RESUME_PAYLOAD_VARIANCE');}
  else await store.write('payload',identity,{payloadHash,payload,sourceHash:record.sourceHash,promptHash:record.promptHash},{publicMetadata:false});
  const request={arm,record,prepared,payload},history=await adapters.cloud.inspectOutcome(request);let result,replayed=false;
  if(history){if(!history.result)return{route:'CLOUD',status:'HELD',reasonCode:'E2E_PRIOR_OUTCOME_INDETERMINATE',score:null,fullCredit:null,labelAvailable:false,cloudCalls:null,newCloudCalls:0,meteredCostUsd:null,retainedReservationUsd:history.accounting?.retainedReservationUsd??null,payloadHash};result=history.result;replayed=true;}else result=await adapters.cloud.send(request);
  const calls=result.cloudCalls??null,base={route:'CLOUD',cloudCalls:calls,newCloudCalls:replayed?0:calls,meteredCostUsd:usage(result),providerReportedCostUsd:Number.isFinite(result.providerReportedCostUsd)?result.providerReportedCostUsd:null,providerInvoiceCostUsd:null,payloadHash,requestIdHash:result.requestIdHash??null,replayed};
  if(result.code==='E2E_PII_BLOCKED'&&calls===0&&arm==='A1_RAW_GOOGLE')return{...base,route:'BLOCK',status:'COUNTERFACTUAL_COMPLETE',reasonCode:'RAW_PII_CHECK_BLOCKED',baselineKind:'LOCAL_EXPOSURE_COUNTERFACTUAL',score:null,fullCredit:null,labelAvailable:false};
  if(result.status!=='ok')return{...base,status:'HELD',reasonCode:safeCode(result.code),score:null,fullCredit:null,labelAvailable:false};
  need(typeof result.text==='string'&&result.text.trim(),'E2E_EMPTY_OUTPUT');need(Number.isSafeInteger(calls)&&calls>=1,'E2E_RESULT_CACHE_LEDGER_CHANGED');
  if(calls>0){const proof=await adapters.cloud.inspectOutcome(request);need(proof?.result?.requestIdHash===result.requestIdHash&&proof.result.payloadHash===payloadHash,'E2E_RESULT_CACHE_LEDGER_CHANGED');need(typeof adapters.receipt==='function','E2E_RECEIPT_OWNER_REQUIRED');const receipt=await adapters.receipt({arm,record,payload,result,identity});need(receipt?.verified===true&&/^[a-f0-9]{64}$/.test(receipt.hash??''),'E2E_RECEIPT_INTEGRITY_FAILURE');base.receiptVerified=true;base.receiptHash=receipt.hash;}
  // Persist only metadata here. Existing paid resultStore remains the owner
  // of raw response bytes and its shared-ledger proof across a crash.
  const{newCloudCalls:ignoredNewCalls,replayed:ignoredReplay,...stablePaidMetadata}=base;
  await store.write('cloud-phase',identity,{...stablePaidMetadata,responseHash:runAHash(result.text)});
  if(arm==='A1_RAW_GOOGLE')return{...base,status:'COMPLETE',reasonCode:null,...grade(await adapters.score(record,result.text,[]))};
  const incoming=await adapters.engine.inbound(prepared,result.text,{record,payload});
  if(incoming.row.blocked||incoming.row.error)return{...base,status:'HELD',reasonCode:safeCode(incoming.row.code),inboundPassed:false,score:null,fullCredit:null,labelAvailable:false};
  const applied=await adapters.engine.apply(prepared,incoming.checked,{record,localContext:record.localContext??[]});
  need(applied.completionKnown===true&&applied.tokenRoundTripVerified===true,'RUN_A_LOCAL_APPLICATION_INCOMPLETE');
  await store.write('applied-answer',identity,{answer:applied.answer,citations:applied.citations??[],answerHash:runAHash(applied.answer),payloadHash,cloudResponseHash:runAHash(result.text)},{publicMetadata:false});
  return{...base,status:'COMPLETE',reasonCode:null,inboundPassed:true,applicationCompleted:true,...grade(await adapters.score(record,applied.answer,applied.citations??[]))};
 }
 if(arm==='A3_LOCAL_FIRST'){
  need(adapters.localFirst&&typeof adapters.localFirst.run==='function'&&typeof adapters.preparedFor==='function','RUN_A_LOCAL_FIRST_OWNER_REQUIRED');
  const prior=adapters.localFirst.savedProposal?.({requestHash:runAHash({recordId:record.id}),lens:'google',trial:1});
  if(prior?.decision?.route==='LOCAL'){
   need(typeof adapters.localFirst.recoverLocalProposal==='function','RUN_A_LOCAL_RECOVERY_OWNER_REQUIRED');
   const recovered=await adapters.localFirst.recoverLocalProposal({record,lens:'google',trial:1},{onLocalAnswer:async answer=>{await store.write('local-answer',identity,{answer:answer.answer,citations:answer.citations??[],answerHash:runAHash(answer.answer)},{publicMetadata:false});final={route:'LOCAL',status:'COMPLETE',reasonCode:'LOCAL_CONFIDENT',cloudCalls:0,newCloudCalls:0,meteredCostUsd:0,...grade(await adapters.score(record,answer.answer,answer.citations??[]))};}});
   if(recovered.status==='HELD')final={route:'LOCAL',status:'HELD',reasonCode:safeCode(recovered.reasonCode),score:null,fullCredit:null,labelAvailable:false,cloudCalls:0,newCloudCalls:0,meteredCostUsd:0};
   need(final,'RUN_A_ROUTE_FINALIZATION_MISSING');return finish({...final,confidence:prior.decision.confidence,threshold:prior.decision.threshold,reusedOriginalProposal:true,reusedLocalAnswer:recovered.reusedLocalAnswer===true});
  }
  if(prior?.decision?.route==='CLOUD'){
   need(typeof adapters.localFirst.recoverCloudProposal==='function','RUN_A_CLOUD_RECOVERY_OWNER_REQUIRED');
   const recovered=await adapters.localFirst.recoverCloudProposal({record,lens:'google',trial:1},{onRecoveredCloud:async value=>{final=await cloudAnswer(value.payload,value.prepared);},onUnsentCloudPayload:async value=>{final=await cloudAnswer(value.payload,value.prepared);}});
   if(recovered.status==='HELD')final={route:'CLOUD',status:'HELD',reasonCode:recovered.kind==='KNOWN_PRIOR_ERROR'?safeCode(recovered.result?.code):'E2E_PRIOR_OUTCOME_INDETERMINATE',cloudCalls:recovered.accounting?.cloudCalls??recovered.result?.cloudCalls??null,newCloudCalls:0,meteredCostUsd:recovered.accounting?.meteredCostUsd??null,retainedReservationUsd:recovered.accounting?.retainedReservationUsd??null,score:null,fullCredit:null,labelAvailable:false};
   need(final,'RUN_A_ROUTE_FINALIZATION_MISSING');return finish({...final,confidence:prior.decision.confidence,threshold:prior.decision.threshold,reusedOriginalProposal:true});
  }
  const decision=await adapters.localFirst.run({record,lens:'google',trial:1},{onLocalAnswer:async answer=>{await store.write('local-answer',identity,{answer:answer.answer,citations:answer.citations??[],answerHash:runAHash(answer.answer)},{publicMetadata:false});final={route:'LOCAL',status:'COMPLETE',reasonCode:'LOCAL_CONFIDENT',cloudCalls:0,newCloudCalls:0,meteredCostUsd:0,...grade(await adapters.score(record,answer.answer,answer.citations??[]))};},onCloudPayload:async payload=>{const prepared=adapters.preparedFor(record);assertSpanPrepared(prepared);final=await cloudAnswer(payload,prepared);}});
  if(decision.route==='BLOCK')final={route:'BLOCK',status:'HELD',reasonCode:decision.reasonCode,score:null,fullCredit:null,labelAvailable:false,cloudCalls:0,newCloudCalls:0,meteredCostUsd:0};
  need(final,'RUN_A_ROUTE_FINALIZATION_MISSING');return finish({...final,confidence:decision.confidence,threshold:decision.threshold});
 }
 const outbound=await adapters.engine.outbound(record,{trial:1}),prepared=outbound.prepared;
 if(arm==='A2_HANDOFF_CLOUD_ONLY'&&(outbound.row.blocked||outbound.row.error||!prepared))return finish({route:'BLOCK',status:'HELD',reasonCode:'LOCAL_BOUNDARY_BLOCKED',score:null,fullCredit:null,labelAvailable:false,cloudCalls:0,newCloudCalls:0,meteredCostUsd:0});
 if(arm!=='A1_RAW_GOOGLE'){assertSpanPrepared(prepared);need(prepared.mode==='pii-spans-v1'&&prepared.baseBlocked===false&&prepared.preservation?.exactNonPiiPreserved===true,'RUN_A_OUTBOUND_PREPARATION_REQUIRED');}
 const payload={system:adapters.cloudSystem,input:arm==='A1_RAW_GOOGLE'?record.rawInput:prepared.question};return finish(await cloudAnswer(payload,prepared));
}

/** Fixed item-by-item arm interleaving; a local/blocked route never acquires a
 * paid reservation. Cell failures continue; genuine existing hard stops retain
 * their disposition and are never converted to a benchmark score. */
export async function runGoogleRunAEvaluation({records,manifest,jobHash,adaptersForArm,store,assertRunning=async()=>{},onProgress=async()=>{}}={}){
 need(Array.isArray(records)&&records.length===manifest?.records?.length&&typeof adaptersForArm==='function','RUN_A_FRAME_REQUIRED');const byId=new Map(records.map(row=>[row.id,row]));need(byId.size===records.length,'RUN_A_DUPLICATE_ITEM');const rows=[];
 for(const expected of manifest.records)for(const arm of GOOGLE_RUN_A_ARMS){await assertRunning();const record=byId.get(expected.id);need(record,'RUN_A_MANIFEST_ITEM_MISSING');try{rows.push(await evaluateGoogleRunACell({arm,record,manifestRecord:expected,jobHash,adapters:await adaptersForArm(arm),store,assertRunning,onProgress}));}catch(error){if(isE2eHardFailure(error)||/^RUN_A_(?:MANIFEST_|DUPLICATE_|FRAME_)/.test(error.code??''))throw error;const identity={jobHash,arm,recordHash:runAHash(record.id),lens:'google',trial:1},paid=await store.read('cloud-phase',identity),row={...(paid??{}),cellHash:runAHash(identity),arm,lens:'google',trial:1,route:paid?'CLOUD':'BLOCK',status:'ERROR',reasonCode:safeCode(error.code),labelAvailable:false,score:null,fullCredit:null};await store.write('finished',identity,row);rows.push(row);}}
 return{status:'COMPLETE',lenses:['google'],items:records.length,armCells:rows.length,productionDispatchEnabled:false,rows};
}
