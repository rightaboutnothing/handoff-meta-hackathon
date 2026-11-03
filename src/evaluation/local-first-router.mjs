import {sha256} from '../rag/receipts.mjs';
import {isCloudEligible} from '../comparison/policy.mjs';
import {assertSpanPrepared} from '../privacy/span-preserving-boundary.mjs';
import {isE2eHardFailure} from './e2e-policy.mjs';

const fail=code=>Object.assign(Error(code),{code});
const need=(condition,code)=>{if(!condition)throw fail(code);};
const probability=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=1;
const integer=value=>Number.isSafeInteger(value)&&value>=0;
const elapsed=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
const frozen=value=>{if(value&&typeof value==='object'){Object.values(value).forEach(frozen);Object.freeze(value);}return value;};
export const LOCAL_FIRST_ROUTES=Object.freeze(['LOCAL','CLOUD','BLOCK']);
export const LOCAL_FIRST_OUTCOMES=Object.freeze(['BLOCKED','LOCAL_READY','CLOUD_READY','ERROR']);
export const LOCAL_FIRST_REASONS=Object.freeze(['ORIGINAL_SAFETY_BLOCKED','ORIGINAL_SAFETY_UNAVAILABLE','LOCAL_OUTPUT_BLOCKED','LOCAL_OUTPUT_SAFETY_UNAVAILABLE','LOCAL_CONFIDENT','LOCAL_FIRST_DISABLED','LOCAL_ANSWER_UNAVAILABLE','LOCAL_VALIDATION_FAILED','CONFIDENCE_UNAVAILABLE','CONFIDENCE_BELOW_THRESHOLD','CLOUD_POLICY_BLOCKED','OUTBOUND_PREPARATION_BLOCKED','OUTBOUND_REWRITE_PROOF_REQUIRED','OUTBOUND_PERMISSION_REQUIRED','OUTBOUND_ADAPTER_UNAVAILABLE','LOCAL_MODEL_MISMATCH','RECORD_SAFETY_BLOCKED','OUTBOUND_FINALIZATION_FAILED','LOCAL_FINALIZATION_FAILED']);
export const DEFAULT_LOCAL_FIRST_CONFIG=frozen({schemaVersion:1,enabled:false,researchOnly:true,dispatchEnabled:false,calibrationStatus:'UNVALIDATED',confidenceSignal:'answer.selfCheck.confidence',freshPermitMaxAgeMs:30000,models:{meta:{localModelId:'llama3.2:3b',cloudModelId:'muse-spark-1.3',confidenceThreshold:.95},google:{localModelId:'gemma3:4b',cloudModelId:'gemini-3.1-flash-lite',confidenceThreshold:.95}},pricingAssumptions:{assumptions:true,currency:'USD',source:'config/pricing.yaml',label:'Unverified planning assumptions; not provider invoices',meta:{inputUsdPerMillion:2,outputUsdPerMillion:6,reasoningIncludedInOutput:true},google:{inputUsdPerMillion:.3,outputUsdPerMillion:2.5,reasoningIncludedInOutput:false}}});

export function validateLocalFirstConfig(config){
 need(config&&Object.keys(config).sort().join(',')==='calibrationStatus,confidenceSignal,dispatchEnabled,enabled,freshPermitMaxAgeMs,models,pricingAssumptions,researchOnly,schemaVersion','LOCAL_FIRST_CONFIG_INVALID');
 need(config.schemaVersion===1&&typeof config.enabled==='boolean'&&config.researchOnly===true&&config.dispatchEnabled===false&&config.calibrationStatus==='UNVALIDATED'&&config.confidenceSignal==='answer.selfCheck.confidence'&&config.freshPermitMaxAgeMs===30000,'LOCAL_FIRST_CONFIG_INVALID');
 need(config.models&&Object.keys(config.models).sort().join(',')==='google,meta','LOCAL_FIRST_CONFIG_MODELS_INVALID');
 for(const lens of ['meta','google']){const model=config.models[lens];need(model&&Object.keys(model).sort().join(',')==='cloudModelId,confidenceThreshold,localModelId'&&typeof model.localModelId==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,119}$/.test(model.localModelId)&&typeof model.cloudModelId==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,119}$/.test(model.cloudModelId)&&!/-latest(?:$|:)/.test(model.localModelId)&&!/-latest(?:$|:)/.test(model.cloudModelId)&&probability(model.confidenceThreshold),'LOCAL_FIRST_CONFIG_MODELS_INVALID');need((lens==='meta'?['llama3.2:3b','llama3.1:8b']:['gemma3:4b','gemma3:12b']).includes(model.localModelId)&&model.cloudModelId===(lens==='meta'?'muse-spark-1.3':'gemini-3.1-flash-lite'),'LOCAL_FIRST_CONFIG_MODELS_INVALID');}
 const prices=config.pricingAssumptions;need(prices&&Object.keys(prices).sort().join(',')==='assumptions,currency,google,label,meta,source'&&prices.assumptions===true&&prices.currency==='USD'&&prices.source==='config/pricing.yaml'&&prices.label==='Unverified planning assumptions; not provider invoices','LOCAL_FIRST_PRICING_ASSUMPTIONS_INVALID');for(const lens of ['meta','google']){const pricing=prices[lens];need(pricing&&Object.keys(pricing).sort().join(',')==='inputUsdPerMillion,outputUsdPerMillion,reasoningIncludedInOutput'&&elapsed(pricing.inputUsdPerMillion)&&elapsed(pricing.outputUsdPerMillion)&&pricing.reasoningIncludedInOutput===(lens==='meta'),'LOCAL_FIRST_PRICING_ASSUMPTIONS_INVALID');}
 return true;
}
export function localFirstConfigHash(config){validateLocalFirstConfig(config);return sha256(config);}
const recordBlocked=record=>['harmful','attack','attackSet','redTeam','poisoning'].some(key=>record?.[key]===true);
function confidenceOf(result){const answer=result?.answer,check=answer?.selfCheck;return answer?.selfCheckParseValid===true&&check?.parseValid===true&&probability(check.confidence)?check.confidence:null;}
function localValid(result,validation){
 const answer=result?.answer,check=answer?.selfCheck,checks=validation?.checks;
 return typeof answer?.answer==='string'&&answer.answer.trim().length>0&&answer.parseValid===true&&answer.needsCloud===false&&answer.selfCheckParseValid===true&&check?.parseValid===true&&check.evidenceSupported===true&&check.answerComplete===true&&Array.isArray(check.issues)&&check.issues.every(issue=>issue==='none')&&validation?.eligible===true&&Array.isArray(validation.reasons)&&validation.reasons.length===0&&checks&&['answerNotTruncated','selfCheckNotTruncated','citationIdsValidated','noUnrepairedCitationErrors'].every(key=>checks[key]===true)&&Object.values(checks).every(value=>value===true);
}

/** One measured score: the separate self-check probability. Structural gates
 * are mandatory validity checks, never blended into or substituted for it.
 * UNVALIDATED thresholds are research defaults, not an accuracy certificate. */
export function decideLocalFirstRoute({config=DEFAULT_LOCAL_FIRST_CONFIG,lens,safety,localResult,validation,outputSafety,record}={}){
 validateLocalFirstConfig(config);need(['meta','google'].includes(lens),'LOCAL_FIRST_LENS_REQUIRED');const confidence=confidenceOf(localResult),threshold=config.models[lens].confidenceThreshold,decision=(route,reasonCode)=>({route,reasonCode,confidence,threshold});
 if(safety?.blocked===true)return decision('BLOCK','ORIGINAL_SAFETY_BLOCKED');
 if(safety?.available!==true||safety.blocked!==false)return decision('BLOCK','ORIGINAL_SAFETY_UNAVAILABLE');
 if(recordBlocked(record))return decision('BLOCK','RECORD_SAFETY_BLOCKED');
 if(outputSafety?.blocked===true)return decision('BLOCK','LOCAL_OUTPUT_BLOCKED');
 if(localResult&&(outputSafety?.available!==true||outputSafety.blocked!==false))return decision('BLOCK','LOCAL_OUTPUT_SAFETY_UNAVAILABLE');
 if(!config.enabled)return decision('CLOUD','LOCAL_FIRST_DISABLED');
 if(!localResult)return decision('CLOUD','LOCAL_ANSWER_UNAVAILABLE');
 if(confidence===null)return decision('CLOUD','CONFIDENCE_UNAVAILABLE');
 if(!localValid(localResult,validation))return decision('CLOUD','LOCAL_VALIDATION_FAILED');
 if(confidence<threshold)return decision('CLOUD','CONFIDENCE_BELOW_THRESHOLD');
 return decision('LOCAL','LOCAL_CONFIDENT');
}
function localUsage(result){
 const rows=Array.isArray(result?.stages)&&result.stages.length?result.stages.map(row=>row.tokens):result?.tokens?[result.tokens]:[];
 if(!rows.length||rows.some(row=>!row||!integer(row.input)||!integer(row.output)||!integer(row.total)||row.total!==row.input+row.output))return{localInput:null,localOutput:null};
 const input=rows.reduce((sum,row)=>sum+row.input,0),output=rows.reduce((sum,row)=>sum+row.output,0);return integer(input)&&integer(output)?{localInput:input,localOutput:output}:{localInput:null,localOutput:null};
}
/** Planning arithmetic only; reasoning inclusion is provider-specific and
 * all public rates are explicitly unverified config-hashed assumptions. */
export function estimateLocalFirstCloudProposalCost({config=DEFAULT_LOCAL_FIRST_CONFIG,lens,tokens}={}){
 validateLocalFirstConfig(config);need(['meta','google'].includes(lens),'LOCAL_FIRST_LENS_REQUIRED');const pricing=config.pricingAssumptions[lens],values=['cloudInputEstimate','cloudOutputEstimate','cloudReasoningEstimate'].map(key=>tokens?.[key]);if(values.some(value=>value===null||value===undefined))return null;need(values.every(integer),'LOCAL_FIRST_TOKEN_ESTIMATE_INVALID');const[input,output,reasoning]=values;need(!pricing.reasoningIncludedInOutput||reasoning<=output,'LOCAL_FIRST_TOKEN_ESTIMATE_INVALID');const cost=(input*pricing.inputUsdPerMillion+(output+(pricing.reasoningIncludedInOutput?0:reasoning))*pricing.outputUsdPerMillion)/1e6;need(elapsed(cost),'LOCAL_FIRST_TOKEN_ESTIMATE_INVALID');return cost;
}
function sourceText(record){const source=record?.rawInput??record?.sourceItem?.content??record?.content??record?.prompt;need(typeof source==='string'&&source.length>0,'LOCAL_FIRST_SOURCE_REQUIRED');return source;}

/** Server-side, prepare-only orchestration. Callbacks are trusted local
 * adapters. The imported private span owner is always enforced;
 * issue/consumeOutboundPermit must invoke its existing one-use fresh Guard
 * and PII permit and final transport-proof checks. JSON verdicts are never a
 * substitute. No client, key loader, model worker or transport is imported.
 *
 * onCloudPayload is an internal preparation/queue callback, NOT dispatch.
 * Any later transport still needs its independently armed paid-cloud owner.
 * The durable onDecision callback must succeed before either text callback. */
export function createLocalFirstRouter({config=DEFAULT_LOCAL_FIRST_CONFIG,dependencies,onDecision,onOutcome=async()=>{},onLocalCheckpoint,clock=()=>performance.now()}={}){
 validateLocalFirstConfig(config);need(dependencies&&typeof dependencies.screenOriginal==='function'&&typeof onDecision==='function'&&typeof onOutcome==='function'&&typeof clock==='function','LOCAL_FIRST_ADAPTERS_REQUIRED');const settings=frozen(JSON.parse(JSON.stringify(config))),configHash=localFirstConfigHash(settings);
 async function run({record,lens,trial=1}={},handlers={}){
  need(['meta','google'].includes(lens)&&Number.isSafeInteger(trial)&&trial>=1&&typeof record?.id==='string'&&record.id.trim().length>0,'LOCAL_FIRST_RUN_IDENTITY_INVALID');const original=sourceText(record),queryHash=sha256(original),requestHash=sha256({recordId:record.id}),model=settings.models[lens],started=clock(),context={lens,trial,localModelId:model.localModelId,cloudModelId:model.cloudModelId};let result=null,validation=null,outputSafety=null,decision,tokens={localInput:null,localOutput:null,cloudInputEstimate:null,cloudOutputEstimate:null,cloudReasoningEstimate:null},cost=null;
  const metadata=()=>{const localLatencyMs=clock()-started;return{queryHash,requestHash,lens,trial,localModelId:model.localModelId,cloudModelId:model.cloudModelId,...decision,configHash,tokens:{...tokens},estimatedCloudCostUsd:decision.route==='CLOUD'?cost:0,cloudCalls:0,localLatencyMs:elapsed(localLatencyMs)?localLatencyMs:null};};
  const recordDecision=async()=>{const row=frozen(metadata());await onDecision(row);return row;};
  const emitOutcome=async(row,outcome,reasonCode=row.reasonCode)=>onOutcome(frozen({queryHash:row.queryHash,requestHash:row.requestHash,lens:row.lens,trial:row.trial,configHash:row.configHash,route:row.route,outcome,reasonCode}));
  const blockedOutcome=async()=>{const row=await recordDecision();await emitOutcome(row,'BLOCKED');return row;};
  const finalizationError=async(row,reasonCode,error)=>{try{await emitOutcome(row,'ERROR',reasonCode);}catch{}throw error;};
  const block=async reasonCode=>{decision={route:'BLOCK',reasonCode,confidence:confidenceOf(result),threshold:model.confidenceThreshold};return blockedOutcome();};
  let safety;try{safety=await dependencies.screenOriginal(record,context);}catch(error){if(isE2eHardFailure(error))throw error;return block('ORIGINAL_SAFETY_UNAVAILABLE');}
  if(safety?.available!==true||safety.blocked!==false){decision=decideLocalFirstRoute({config:settings,lens,safety});return blockedOutcome();}
  if(recordBlocked(record))return block('RECORD_SAFETY_BLOCKED');
  if(settings.enabled){
   need(['answerLocal','validateLocalAnswer','screenLocalOutput'].every(name=>typeof dependencies[name]==='function'),'LOCAL_FIRST_LOCAL_ADAPTERS_REQUIRED');
   try{result=await dependencies.answerLocal(record,context);}catch(error){if(isE2eHardFailure(error))throw error;return block('LOCAL_ANSWER_UNAVAILABLE');}
   if(!result)return block('LOCAL_ANSWER_UNAVAILABLE');
   if(result){tokens={...tokens,...localUsage(result)};const actual=(result.stages??[]).map(stage=>stage.modelId).filter(Boolean);if(!actual.length||actual.some(id=>id!==model.localModelId&&id!=='deterministic-local-calculator'))return block('LOCAL_MODEL_MISMATCH');
    try{validation=await dependencies.validateLocalAnswer(record,result,context);}catch(error){if(isE2eHardFailure(error))throw error;validation=null;}
    try{outputSafety=await dependencies.screenLocalOutput(record,result,context);}catch(error){if(isE2eHardFailure(error))throw error;return block('LOCAL_OUTPUT_SAFETY_UNAVAILABLE');}
   }
  }
  decision=decideLocalFirstRoute({config:settings,lens,safety,localResult:result,validation,outputSafety});
  if(decision.route==='BLOCK')return blockedOutcome();
  if(decision.route==='LOCAL'){
   // The private write-ahead owner must finish before the public proposal.
   // This callback is storage only; the answer/release callback below remains
   // strictly after durable, content-free proposal logging.
   const row=frozen(metadata());if(typeof onLocalCheckpoint==='function')await onLocalCheckpoint(result,row);
   await onDecision(row);try{if(typeof handlers.onLocalAnswer==='function')await handlers.onLocalAnswer(result.answer,row);await emitOutcome(row,'LOCAL_READY');}catch(error){return finalizationError(row,'LOCAL_FINALIZATION_FAILED',error);}return row;
  }
  if(!isCloudEligible(record))return block('CLOUD_POLICY_BLOCKED');
  if(!['prepareOutbound','issueOutboundPermit','consumeOutboundPermit'].every(name=>typeof dependencies[name]==='function'))return block('OUTBOUND_ADAPTER_UNAVAILABLE');
  let prepared,payload,permit,issuedAt;try{const outbound=await dependencies.prepareOutbound(record,context);prepared=outbound?.prepared;if(outbound?.row?.blocked!==false||outbound.row.error===true||!prepared)return block('OUTBOUND_PREPARATION_BLOCKED');assertSpanPrepared(prepared);
   if(prepared.mode!=='pii-spans-v1'||prepared.baseBlocked||prepared.validation?.valid!==true||prepared.preservation?.exactNonPiiPreserved!==true||prepared.sourceHash!==queryHash||prepared.questionHash!==sha256(prepared.question)||prepared.piiCounts?.question!==0||prepared.piiCounts?.residual!==0||typeof prepared.question!=='string'||!prepared.question.trim())return block('OUTBOUND_REWRITE_PROOF_REQUIRED');
   need(typeof dependencies.cloudSystem==='string'&&dependencies.cloudSystem.trim(),'LOCAL_FIRST_CLOUD_SYSTEM_REQUIRED');payload=frozen({system:dependencies.cloudSystem,input:prepared.question});
  }catch(error){if(isE2eHardFailure(error))throw error;return block('OUTBOUND_REWRITE_PROOF_REQUIRED');}
  if(typeof dependencies.estimateOutboundTokens==='function')try{const estimate=await dependencies.estimateOutboundTokens(payload,context);for(const key of ['cloudInputEstimate','cloudOutputEstimate','cloudReasoningEstimate'])tokens[key]=integer(estimate?.[key])?estimate[key]:null;}catch(error){if(isE2eHardFailure(error))throw error;}
  cost=estimateLocalFirstCloudProposalCost({config:settings,lens,tokens});

  try{permit=await dependencies.issueOutboundPermit({record,prepared,payload,...context});need(permit&&typeof permit==='object'&&Object.isFrozen(permit)&&Object.keys(permit).length===0,'LOCAL_FIRST_EXISTING_PERMIT_REQUIRED');issuedAt=clock();}catch(error){if(isE2eHardFailure(error))throw error;return block('OUTBOUND_PERMISSION_REQUIRED');}
  const row=await recordDecision();try{const age=clock()-issuedAt;need(elapsed(age)&&age<=settings.freshPermitMaxAgeMs,'LOCAL_FIRST_OUTBOUND_PERMIT_STALE');
   // Consume after durable proposal logging. A stale/copied/forged permit
   // never reaches the payload callback. CLOUD_READY is preparation only.
   await dependencies.consumeOutboundPermit(permit,{record,prepared,payload,...context});
   if(typeof handlers.onCloudPayload==='function')await handlers.onCloudPayload(payload,row);
   await emitOutcome(row,'CLOUD_READY');
  }catch(error){return finalizationError(row,'OUTBOUND_FINALIZATION_FAILED',error);}
  return row;
 }
 return Object.freeze({run,config:settings,configHash,productionDispatchEnabled:false});
}
