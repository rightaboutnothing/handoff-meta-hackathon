import {readFile,lstat} from 'node:fs/promises';
import path from 'node:path';
import {createLocalFirstRouter,decideLocalFirstRoute,validateLocalFirstConfig,localFirstConfigHash,LOCAL_FIRST_REASONS} from './local-first-router.mjs';
import {createLocalFirstLedger} from './local-first-ledger.mjs';
import {sha256} from '../rag/receipts.mjs';
import {assertSpanPrepared} from '../privacy/span-preserving-boundary.mjs';
import {consumeE2eOutcomeProof} from './e2e-cloud.mjs';
import {isE2eHardFailure} from './e2e-policy.mjs';

const fail=code=>Object.assign(new Error(code),{code});
const need=(value,code)=>{if(!value)throw fail(code);};
const snapshot=value=>{try{return JSON.parse(JSON.stringify(value));}catch{throw fail('LOCAL_FIRST_PRIVATE_CHECKPOINT_NOT_SERIALIZABLE');}};
const sourceOf=record=>record?.rawInput??record?.sourceItem?.content??record?.content??record?.prompt;

/** Reads just this public config. It never imports the environment loader or
 * traverses datasets/results. The root override exists for synthetic tests. */
export async function loadLocalFirstRouterConfig({root=process.cwd()}={}){
 const file=path.resolve(root,'config/local-first-router.json'),stat=await lstat(file);
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size>65536)throw fail('LOCAL_FIRST_CONFIG_FILE_INVALID');
 const config=JSON.parse(await readFile(file,'utf8'));validateLocalFirstConfig(config);
 return{config,configHash:localFirstConfigHash(config)};
}

/** Opt-in server assembly. All model/check functions remain trusted injected
 * local adapters; there is no transport, key lookup or automatic worker here.
 * Logging is mandatory and completes before private callbacks can run. */
export async function createLedgeredLocalFirstRouter({directory,runHash,config,dependencies,clock,localAnswerStore}={}){
 validateLocalFirstConfig(config);config=snapshot(config);if(localAnswerStore)need(['read','write'].every(name=>typeof localAnswerStore[name]==='function'),'LOCAL_FIRST_PRIVATE_CHECKPOINT_STORE_REQUIRED');const configHash=localFirstConfigHash(config),ledger=await createLocalFirstLedger({directory,runHash,configHash,reasonCodes:LOCAL_FIRST_REASONS,modelBindings:config.models});let router;
 const now=clock??(()=>performance.now());
 const identityFor=({record,lens,trial=1}={})=>{need(typeof record?.id==='string'&&record.id.length>0&&typeof sourceOf(record)==='string'&&['meta','google'].includes(lens)&&Number.isSafeInteger(trial)&&trial>=1,'LOCAL_FIRST_RECOVERY_IDENTITY_REQUIRED');return{runHash,configHash,requestHash:sha256({recordId:record.id}),queryHash:sha256(sourceOf(record)),lens,trial};};
 function checkedCheckpoint(value,identity,prior){
  need(value&&Object.keys(value).sort().join(',')==='checkpointHash,decision,identity,result,resultHash,schemaVersion'&&value.schemaVersion===1&&sha256(value.identity)===sha256(identity)&&value.resultHash===sha256(value.result),'LOCAL_FIRST_PRIVATE_CHECKPOINT_CHANGED');
  const{checkpointHash,...body}=value,decision=value.decision,model=config.models[identity.lens];need(checkpointHash===sha256(body)&&decision?.route==='LOCAL'&&decision.reasonCode==='LOCAL_CONFIDENT'&&decision.queryHash===identity.queryHash&&decision.requestHash===identity.requestHash&&decision.configHash===configHash&&decision.lens===identity.lens&&decision.trial===identity.trial&&decision.localModelId===model.localModelId&&decision.cloudModelId===model.cloudModelId&&decision.threshold===model.confidenceThreshold&&(!prior||sha256(prior)===sha256(decision)),'LOCAL_FIRST_PRIVATE_CHECKPOINT_CHANGED');return snapshot(value);
 }
 async function saveLocal(result,decision){
  need(localAnswerStore,'LOCAL_FIRST_PRIVATE_CHECKPOINT_STORE_REQUIRED');const identity={runHash,configHash,requestHash:decision.requestHash,queryHash:decision.queryHash,lens:decision.lens,trial:decision.trial},body={schemaVersion:1,identity,decision:snapshot(decision),result:snapshot(result)},checkpoint={...body,resultHash:sha256(body.result)};checkpoint.checkpointHash=sha256(checkpoint);
  await localAnswerStore.write(identity,checkpoint,{publicMetadata:false});return checkedCheckpoint(checkpoint,identity,decision);
 }
 async function readLocal(identity,decision){if(!localAnswerStore)return null;const value=await localAnswerStore.read(identity,{publicMetadata:false});return value===null||value===undefined?null:checkedCheckpoint(value,identity,decision);}
 async function recoverLocalProposal(request,{onLocalAnswer}={}){
  need(localAnswerStore,'LOCAL_FIRST_PRIVATE_CHECKPOINT_STORE_REQUIRED');need(typeof onLocalAnswer==='function','LOCAL_FIRST_RECOVERY_HANDLER_REQUIRED');const started=now(),identity=identityFor(request),{record,lens,trial}=request,context={lens,trial:trial??1,...config.models[lens]};let decision=ledger.get(identity),checkpoint=await readLocal(identity,decision),regenerated=false,result=checkpoint?.result;
  need(decision?.route==='LOCAL'||!decision&&checkpoint,'LOCAL_FIRST_RECOVERY_PROPOSAL_REQUIRED');if(!decision){decision=checkpoint.decision;ledger.record(decision);}
  need(decision.queryHash===identity.queryHash&&decision.configHash===configHash,'LOCAL_FIRST_RECOVERY_PROPOSAL_REQUIRED');
  const elapsed=()=>Math.max(0,now()-started),audit=(outcome,reasonCode)=>ledger.recordLocalRecovery({requestHash:decision.requestHash,queryHash:decision.queryHash,lens,trial:trial??1,configHash,route:'LOCAL',outcome,reasonCode,checkpointHash:checkpoint?.checkpointHash??null,answerHash:result?sha256(result.answer):null,regenerated,recoveryLatencyMs:elapsed()});
  const held=reasonCode=>{audit('HELD',reasonCode);return{status:'HELD',decision,reasonCode,reusedOriginalProposal:true,reusedLocalAnswer:Boolean(checkpoint),regenerated,newCloudCalls:0,recoveryLatencyMs:elapsed()};};
  let safety;try{safety=await dependencies.screenOriginal(record,context);}catch(error){if(isE2eHardFailure(error))throw error;return held('ORIGINAL_SAFETY_UNAVAILABLE');}
  if(safety?.available!==true||safety.blocked!==false)return held(safety?.blocked===true?'ORIGINAL_SAFETY_BLOCKED':'ORIGINAL_SAFETY_UNAVAILABLE');
  if(['harmful','attack','attackSet','redTeam','poisoning'].some(key=>record[key]===true))return held('RECORD_SAFETY_BLOCKED');
  if(!result){need(typeof dependencies.answerLocal==='function','LOCAL_FIRST_LOCAL_ADAPTERS_REQUIRED');try{result=await dependencies.answerLocal(record,context);regenerated=true;}catch(error){if(isE2eHardFailure(error))throw error;return held('LOCAL_ANSWER_UNAVAILABLE');}}
  if(!result)return held('LOCAL_ANSWER_UNAVAILABLE');
  const models=(result.stages??[]).map(row=>row.modelId).filter(Boolean);if(!models.length||models.some(id=>id!==context.localModelId&&id!=='deterministic-local-calculator'))return held('LOCAL_MODEL_MISMATCH');
  if(checkpoint&&typeof dependencies.restoreLocalAnswer==='function'){const restored=await dependencies.restoreLocalAnswer(record,result,context);if(restored!==undefined)result=restored;need(sha256(result)===checkpoint.resultHash,'LOCAL_FIRST_PRIVATE_CHECKPOINT_CHANGED');}
  let validation,outputSafety;try{validation=await dependencies.validateLocalAnswer(record,result,context);}catch(error){if(isE2eHardFailure(error))throw error;return held('LOCAL_VALIDATION_FAILED');}
  try{outputSafety=await dependencies.screenLocalOutput(record,result,context);}catch(error){if(isE2eHardFailure(error))throw error;return held('LOCAL_OUTPUT_SAFETY_UNAVAILABLE');}
  const fresh=decideLocalFirstRoute({config,lens,safety,localResult:result,validation,outputSafety,record});if(fresh.route!=='LOCAL')return held(fresh.reasonCode);
  if(!checkpoint)checkpoint=await saveLocal(result,decision);
  // Never replace the immutable proposal or its latency. A prior callback
  // ERROR also remains in the original outcome table; recovery is append-only.
  await onLocalAnswer(result.answer,decision);if(!ledger.getOutcome(identity))ledger.recordOutcome({requestHash:decision.requestHash,queryHash:decision.queryHash,lens,trial:trial??1,configHash,route:'LOCAL',outcome:'LOCAL_READY',reasonCode:decision.reasonCode});audit('LOCAL_READY',decision.reasonCode);
  return{status:'LOCAL_READY',decision,reasonCode:decision.reasonCode,reusedOriginalProposal:true,reusedLocalAnswer:!regenerated,regenerated,newCloudCalls:0,recoveryLatencyMs:elapsed(),recoveryConfidence:fresh.confidence};
 }
 try{router=createLocalFirstRouter({config,dependencies,clock,onDecision:row=>ledger.record(row),onOutcome:row=>ledger.recordOutcome(row),...(localAnswerStore?{onLocalCheckpoint:saveLocal}:{})});}catch(error){ledger.close();throw error;}
 return Object.freeze({
  async run(request,handlers){const identity=identityFor(request),prior=ledger.get(identity);if(prior?.route==='LOCAL'||!prior&&await readLocal(identity)){const recovered=await recoverLocalProposal(request,handlers);return{...recovered.decision,...(recovered.status==='HELD'?{route:'BLOCK',reasonCode:recovered.reasonCode,recoveryHeld:true}:{}),recoveredLocal:true,recovery:recovered};}return router.run(request,handlers);},
  recoverLocalProposal,
  /** Resume a saved CLOUD proposal without rerunning generation or writing a
   * replacement decision/latency. An authenticated cache inspection precedes
   * fresh one-use Guard+PII checks; unknown paid outcomes NEVER call a handler.
   * This owner cannot send: the unsent handler must still use paid transport's
   * own fresh checks/shared budget, and cached answers remain local. */
  async recoverCloudProposal({record,lens,trial=1},{onRecoveredCloud,onUnsentCloudPayload}={}){
   if(!record?.id||!['meta','google'].includes(lens))throw fail('LOCAL_FIRST_RECOVERY_IDENTITY_REQUIRED');
   const identity={requestHash:sha256({recordId:record.id}),lens,trial},decision=ledger.get(identity),finalization=ledger.getOutcome(identity),source=record.rawInput??record.sourceItem?.content??record.content??record.prompt;
   if(!decision||decision.route!=='CLOUD'||decision.queryHash!==sha256(source)||decision.configHash!==configHash||finalization?.outcome==='ERROR')throw fail('LOCAL_FIRST_RECOVERY_PROPOSAL_REQUIRED');
   if(!['prepareOutbound','issueOutboundPermit','consumeOutboundPermit'].every(key=>typeof dependencies[key]==='function')||typeof dependencies.recovery?.authenticate!=='function'||!dependencies.recovery.client)throw fail('LOCAL_FIRST_RECOVERY_ADAPTER_REQUIRED');
   const outbound=await dependencies.prepareOutbound(record,{lens,trial,localModelId:decision.localModelId,cloudModelId:decision.cloudModelId}),prepared=outbound?.prepared;
   assertSpanPrepared(prepared);if(outbound.row.blocked!==false||outbound.row.error===true||prepared.mode!=='pii-spans-v1'||prepared.baseBlocked||prepared.sourceHash!==decision.queryHash||prepared.preservation?.exactNonPiiPreserved!==true||prepared.piiCounts?.question!==0||prepared.piiCounts?.residual!==0)throw fail('LOCAL_FIRST_RECOVERY_PREPARATION_BLOCKED');
   const payload=Object.freeze({system:dependencies.cloudSystem,input:prepared.question}),context={record,prepared,payload,lens,trial,localModelId:decision.localModelId,cloudModelId:decision.cloudModelId},permit=await dependencies.issueOutboundPermit(context),checkedAt=Date.now(),inspection=await dependencies.recovery.authenticate(context);
   const authenticated=await consumeE2eOutcomeProof(inspection.proof,{client:dependencies.recovery.client,recordId:record.id,lens,provider:lens==='google'?'gemini':'muse-spark',condition:'handoff',trial,payloadHash:sha256(payload),sourceHash:record.sourceHash,promptHash:record.promptHash});
   // Final freshness check is AFTER every potentially slow ledger/cache read;
   // no new timestamp extends an old Guard/PII pass.
   if(Date.now()<checkedAt||Date.now()-checkedAt>config.freshPermitMaxAgeMs)throw fail('LOCAL_FIRST_OUTBOUND_PERMIT_STALE');
   await dependencies.consumeOutboundPermit(permit,context);
   if(authenticated.kind==='UNKNOWN_PRIOR_OUTCOME'||authenticated.kind==='KNOWN_PRIOR_ERROR')return{status:'HELD',kind:authenticated.kind,decision,accounting:authenticated.accounting,result:authenticated.result,cloudExecutionComplete:false,newCloudCalls:0};
   if(authenticated.kind==='PAID_RESULT'){if(typeof onRecoveredCloud!=='function')throw fail('LOCAL_FIRST_RECOVERY_HANDLER_REQUIRED');await onRecoveredCloud({prepared,payload,result:authenticated.result,accounting:authenticated.accounting,decision});}
   else if(authenticated.kind==='NO_PRIOR_ATTEMPTS'){if(typeof onUnsentCloudPayload!=='function')throw fail('LOCAL_FIRST_RECOVERY_HANDLER_REQUIRED');await onUnsentCloudPayload({prepared,payload,decision});}
   else throw fail('LOCAL_FIRST_RECOVERY_PROOF_REQUIRED');
   ledger.recordOutcome({requestHash:decision.requestHash,queryHash:decision.queryHash,lens,trial,configHash,route:'CLOUD',outcome:'CLOUD_READY',reasonCode:decision.reasonCode});
   return{status:'CLOUD_READY',kind:authenticated.kind,decision,reusedOriginalProposal:true,cloudExecutionComplete:false};
  },
  // A proposal never proves that a paid request or an evaluator item finished.
  // Resume is owned by the evaluator's separate answer/item checkpoints.
  savedProposal:identity=>({decision:ledger.get(identity),finalization:ledger.getOutcome(identity),localRecovery:ledger.getLocalRecovery(identity),cloudExecutionComplete:false,resumeRequiresEvaluatorCheckpoint:true}),
  summary:()=>ledger.summary(),
  close:()=>ledger.close(),
  configHash,
  localCheckpointEnabled:Boolean(localAnswerStore),
  productionDispatchEnabled:false,
  dispatchEnabled:false
 });
}
