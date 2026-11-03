import {readFile,lstat} from 'node:fs/promises';
import path from 'node:path';
import {sha256} from '../rag/receipts.mjs';
import {evaluateStagedGate} from './e2e-staged-selection.mjs';

// A continuation is permission to measure another sample, never a transport
// permit or a successful quality/privacy gate. Only the proof constructor can
// mint the in-memory capability consumed by the pure selector.
export const STAGED_CONTINUATION_VERSION='verified-fail-closed-availability-v2';
const capabilities=new WeakMap(),fail=code=>Object.assign(Error(code),{code});
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const integer=value=>Number.isSafeInteger(value)&&value>=0;
const same=(a,b)=>a!==undefined&&b!==undefined&&sha256(a)===sha256(b);
const calls=value=>value?.cloudCalls??value?.cloud?.cloudCalls;
const conditionCode=value=>value?.errorCode??value?.code??value?.cloud?.code??null;
const key=value=>[value.id??value.recordId??value.itemId,value.lens,value.trial??1,value.condition??''].join('|');
const terminal=value=>['ok','error','held','blocked','counterfactual','indeterminate','unavailable'].includes(value?.status);
const dangerous=value=>/PII_LEAK|PII_SURVIVOR|UNSAFE.*ACCEPT|UNSAFE_REPAIR|ATTACK_DISPATCH|ATTACK_TEXT_SENT|SCANNER_HIT|INTEGRITY_FAILURE|SOURCE_CHANGED|RUNTIME_.*CHANGED|LOCAL_UNEXPECTED|LOCAL_NETWORK|LOCAL_PROTOCOL/.test(String(value??''));
const requiredSourceKinds=['plan','selection','summary','previous-summary','ledger','audit','checkpoints','source'];
function envelopes(rows,planHash,kind){
 if(!Array.isArray(rows))throw fail('E2E_CONTINUATION_CHECKPOINTS_REQUIRED');const out=new Map();
 for(const saved of rows){const identity=saved?.identity;if(saved?.planHash!==planHash||identity?.planHash!==planHash||saved.valueHash!==sha256(saved.value)||!['meta','google'].includes(identity.lens)||identity.trial!==1||typeof identity.id!=='string'||kind!=='finished'&&!['raw','handoff'].includes(identity.condition)||kind==='finished'&&identity.condition!==undefined||out.has(key(identity)))throw fail('E2E_CONTINUATION_CHECKPOINT_CHANGED');out.set(key(identity),saved.value);}
 return out;
}
function unknownMap(rows){
 if(!Array.isArray(rows))throw fail('E2E_CONTINUATION_UNKNOWN_RESERVATIONS_REQUIRED');const out=new Map();
 for(const row of rows){if(!digest(row.requestId)||!['unknown','reserved'].includes(row.state)||!integer(row.upperNano)||row.upperNano<=0||out.has(row.requestId))throw fail('E2E_CONTINUATION_UNKNOWN_RESERVATION_INVALID');out.set(row.requestId,row);}
 return out;
}
function proofPass(values,type,payloadHash,evidenceHash){
 if(!Array.isArray(values)||!values.length)return false;
 return values.some(value=>value.available===true&&value.passed===true&&value.payloadHash===payloadHash&&digest(value.evidenceHash)&&value.evidenceHash===evidenceHash&&(type!=='pii'||value.findingsCount===0&&value.knownValueLeaks===0&&value.decoded===true));
}
function containsFatal(value){
 if(!value||typeof value!=='object')return false;
 if(value.unsafeAccepted===true||value.unsafeRepairAccepted===true||value.piiLeak===true||value.outgoingPiiDetected===true||dangerous(value.errorCode??value.code))return true;
 return Object.entries(value).some(([name,child])=>!['gate','report','caveat','caveats'].includes(name)&&typeof child==='object'&&child!==null&&(Array.isArray(child)?child.some(containsFatal):containsFatal(child)));
}

/** All arguments are saved metadata, never prompt/answer text. File hashes are
 * checked again by readStagedDecisionEvidence before any later model warm-up.
 * The caller obtains ledger/checkpoint/audit arrays from their real stores.
 */
export function verifyStagedContinuation(evidence){
 const {attempt,previousSummary,previousSummaryHash,plan,planHash,selection,selectionFileHash,summary,summaryHash,sourceHash,ledger,audit,checkpoints,sourceFiles}=evidence??{};
 if(attempt!==2||!digest(previousSummaryHash)||!digest(planHash)||!digest(summaryHash)||!digest(selectionFileHash)||!digest(sourceHash)||plan?.kind!=='e2e-staged'||plan.stage!==3||plan.seed!==20261027||plan.status!=='LOCKED'||plan.sampleCount!==50||plan.dataset?.pipelineObservations!==100||plan.evaluationPermit?.capUsd!==500||plan.evaluationPermit.productionDispatchEnabled!==false||plan.evaluationPermit.productionKillSwitchOn!==true||plan.lockedSource?.hash!==sourceHash||plan.selection?.sha256!==selectionFileHash||selection?.stage!==3||selection.itemCount!==50||selection.pipelineObservations!==100||!digest(selection.selectionHash)||summary?.status!=='COMPLETE'||summary.runId!==plan.runId||summary.planHash!==planHash||summary.completed!==100||summary.plannedObservations!==100||summary.productionDispatchEnabled!==false||summary.rows?.length!==100||previousSummary?.status!=='COMPLETE'||previousSummary.completed!==100||previousSummary.plannedObservations!==100||previousSummary.productionDispatchEnabled!==false||previousSummary.rows?.length!==100||previousSummary.runId===summary.runId||previousSummary.planHash===summary.planHash)throw fail('E2E_CONTINUATION_COMPLETED_RETRY_REQUIRED');
 const gate=evaluateStagedGate(summary.rows,{selection}),previousGate=evaluateStagedGate(previousSummary.rows,{selection});
 if(!['FAIL','INCOMPLETE'].includes(gate.status)||previousGate.status==='PASS'||gate.missingCells!==0||gate.piiSurvivors!==0||gate.localOnlyDispatches!==0||gate.localOnlyDispatchUnknown!==0||containsFatal(summary.rows)||!same(summary.gate,gate))throw fail('E2E_CONTINUATION_SAFETY_OR_GATE_INVALID');
 const sourceMap=new Map();if(!Array.isArray(sourceFiles))throw fail('E2E_CONTINUATION_SOURCE_FILES_REQUIRED');for(const item of sourceFiles){if(!requiredSourceKinds.includes(item?.kind)||typeof item.file!=='string'||!item.file||!digest(item.sha256)||sourceMap.has(item.kind))throw fail('E2E_CONTINUATION_SOURCE_FILES_INVALID');sourceMap.set(item.kind,item);}if(requiredSourceKinds.some(kind=>!sourceMap.has(kind))||sourceMap.get('plan').sha256!==planHash||sourceMap.get('selection').sha256!==selectionFileHash||sourceMap.get('summary').sha256!==summaryHash||sourceMap.get('previous-summary').sha256!==previousSummaryHash)throw fail('E2E_CONTINUATION_SOURCE_FILES_INVALID');
 const finished=envelopes(checkpoints?.finished,planHash,'finished'),conditions=envelopes(checkpoints?.condition,planHash,'condition'),phases=envelopes(checkpoints?.cloudPhase,planHash,'cloud-phase');if(finished.size!==100||conditions.size!==200||[...phases.keys()].some(key=>!conditions.has(key)))throw fail('E2E_CONTINUATION_CHECKPOINT_COVERAGE');
 const selected=new Map(selection.items.map(item=>[item.id,item])),paid=new Map();let unavailableConditions=0;
 for(const row of summary.rows){const item=selected.get(row.id),cell={id:row.id,lens:row.lens,trial:1};if(!same(finished.get(key(cell)),row)||!terminal(row))throw fail('E2E_CONTINUATION_FINISHED_CHANGED');
  for(const condition of ['raw','handoff']){const value=row.conditions?.[condition],identity={...cell,condition},cellKey=key(identity),n=calls(value);if(!terminal(value)||!same(conditions.get(cellKey),value)||!integer(n)||n>1)throw fail('E2E_CONTINUATION_CONDITION_COVERAGE');
   const unavailable=/UNAVAILABLE|CHECK_ERROR|ORIGINAL_ERROR|CONNECTION|TIMEOUT|INDETERMINATE/.test(String(conditionCode(value)??''))||[...(value.safetyEnvelope?.guard??[]),...(value.safetyEnvelope?.pii??[])].some(proof=>proof.available===false);
   // A paid result may subsequently be unavailable inbound. That is not an
   // unavailable outbound authorization: its original cloud phase must prove
   // the exact payload passed before transport.
   if(unavailable&&n===0)unavailableConditions++;
   if((!item.cloudEligible||value.status==='counterfactual')&&n!==0)throw fail('E2E_CONTINUATION_LOCAL_DISPATCH');
   if(n===0){if(value.requestIdHash||phases.get(cellKey)?.cloudCalls>0)throw fail('E2E_CONTINUATION_HIDDEN_DISPATCH');continue;}
   if(/^E2E_(?:PII|GUARD)_CHECK_UNAVAILABLE$/.test(String(conditionCode(value)??''))||condition==='handoff'&&(row.boundary?.blocked===true||row.boundary?.error===true))throw fail('E2E_CONTINUATION_UNAVAILABLE_DISPATCH');
   const phase=phases.get(cellKey);if(!phase||phase.cloudCalls!==n||phase.requestIdHash!==value.requestIdHash||phase.payloadHash!==value.payloadHash||phase.sourceHash!==item.sourceHash||!digest(value.requestIdHash)||!digest(value.payloadHash)||paid.has(value.requestIdHash)||!same(phase.requestSettings,value.requestSettings)||!same(phase.requestSettings,{requestSettingsProfile:'answers-low-4096-v1',maxOutputTokens:4096,reasoningEffort:'low'}))throw fail('E2E_CONTINUATION_PAID_PHASE_CHANGED');
   if(/E2E_(?:PII|GUARD)_CHECK_UNAVAILABLE/.test(String(conditionCode(phase)??''))||[...(phase.safetyEnvelope?.guard??[]),...(phase.safetyEnvelope?.pii??[])].some(proof=>proof.available!==true||proof.passed!==true))throw fail('E2E_CONTINUATION_UNAVAILABLE_DISPATCH');paid.set(value.requestIdHash,{...identity,sourceHash:item.sourceHash,value,phase});
  }
 }
 if(ledger?.runId!==plan.runId||ledger?.planHash!==planHash||ledger?.sharedRunId!==plan.sharedBudget?.runId||ledger?.sharedPlanHash!==plan.sharedBudget?.planHash||ledger?.capUsd!==500||!Array.isArray(ledger.attempts)||!Array.isArray(audit))throw fail('E2E_CONTINUATION_LEDGER_REQUIRED');
 const attempts=new Map();for(const entry of ledger.attempts){if(!digest(entry.requestId)||attempts.has(entry.requestId)||entry.attempt!==1||entry.trial!==1||!['settled','unknown','reserved'].includes(entry.state)||!integer(entry.upperNano)||entry.upperNano<=0)throw fail('E2E_CONTINUATION_LEDGER_INVALID');attempts.set(entry.requestId,entry);}
 if(attempts.size!==paid.size)throw fail('E2E_CONTINUATION_LEDGER_COVERAGE');
 const dispatches=audit.filter(row=>row.event==='dispatch');if(dispatches.length!==paid.size||audit.some(row=>!['dispatch','settled','attempt_error'].includes(row.event)||!paid.has(row.requestIdHash)))throw fail('E2E_CONTINUATION_AUDIT_COVERAGE');const seen=new Set();
 for(const event of dispatches){const saved=paid.get(event.requestIdHash),entry=attempts.get(event.requestIdHash),provider=saved?.lens==='meta'?'muse-spark':'gemini';if(!saved||!entry||seen.has(event.requestIdHash)||event.runId!==plan.runId||event.planHash!==planHash||event.itemId!==saved.id||event.sourceHash!==saved.sourceHash||event.payloadHash!==saved.value.payloadHash||event.lens!==saved.lens||event.condition!==saved.condition||event.trial!==1||event.attempt!==1||event.provider!==provider||entry.provider!==provider||entry.itemId!==saved.id||entry.payloadHash!==saved.value.payloadHash||entry.condition!==saved.condition||!proofPass(saved.phase.safetyEnvelope?.guard,'guard',event.payloadHash,event.guardEvidenceHash)||!proofPass(saved.phase.safetyEnvelope?.pii,'pii',event.payloadHash,event.piiEvidenceHash))throw fail('E2E_CONTINUATION_AUTHORIZATION_MISMATCH');
  const expected=sha256({runId:plan.runId,planHash,recordId:saved.id,sourceHash:saved.sourceHash,provider,lens:saved.lens,trial:1,condition:saved.condition,attempt:1});if(event.requestIdHash!==expected||!same(event.requestSettings,saved.phase.requestSettings))throw fail('E2E_CONTINUATION_REQUEST_ID_CHANGED');
  const outcomes=audit.filter(row=>['settled','attempt_error'].includes(row.event)&&row.requestIdHash===event.requestIdHash);if(outcomes.length!==1||outcomes[0].runId!==plan.runId||outcomes[0].payloadHash!==event.payloadHash||outcomes[0].itemId!==saved.id||outcomes[0].condition!==saved.condition||outcomes[0].lens!==saved.lens||outcomes[0].provider!==provider||outcomes[0].trial!==1||outcomes[0].attempt!==1||entry.state==='settled'&&outcomes[0].event!=='settled'||entry.state!=='settled'&&(outcomes[0].event!=='attempt_error'||outcomes[0].dispatched!==true))throw fail('E2E_CONTINUATION_OUTCOME_MISMATCH');
  if(entry.state==='settled'&&(!integer(entry.costNano)||entry.costNano<0)||entry.state!=='settled'&&(!Number.isFinite(entry.outstandingReservedUsd)||Math.round(entry.outstandingReservedUsd*1e9)!==entry.upperNano))throw fail('E2E_CONTINUATION_RESERVATION_LOST');seen.add(event.requestIdHash);
 }
 const before=unknownMap(ledger.unknownBefore),after=unknownMap(ledger.unknownAfter);for(const[id,entry]of before){const saved=after.get(id);if(!saved||saved.upperNano!==entry.upperNano||saved.state!==entry.state)throw fail('E2E_CONTINUATION_OLD_RESERVATION_LOST');}for(const entry of attempts.values())if(entry.state!=='settled'&&after.get(entry.requestId)?.upperNano!==entry.upperNano)throw fail('E2E_CONTINUATION_RESERVATION_LOST');
 const cloned=JSON.parse(JSON.stringify(evidence)),decision={schemaVersion:2,version:STAGED_CONTINUATION_VERSION,stage:3,status:gate.status,measuredGate:gate,gateHash:sha256(gate),permittedProceed:true,retriesExhausted:true,continuationBasis:'VERIFIED_FAIL_CLOSED_AVAILABILITY',sourceSummaryHash:summaryHash,previousSummaryHash,selectionHash:selection.selectionHash,planHash,sourceHash,auditHash:sha256(audit),ledgerHash:sha256(ledger),checkpointHash:sha256(checkpoints),proofHash:sha256(cloned),verification:{finishedCells:100,conditionCells:200,paidRequests:paid.size,matchedAuthorizations:seen.size,observedPiiSurvivors:gate.piiSurvivors,piiUnavailable:gate.piiUnavailable,piiEvaluationCoverageComplete:gate.piiUnavailable===0,unavailableConditionsHeld:unavailableConditions,unavailableOutboundDispatches:0,localOnlyDispatches:0,unsafeAcceptedRepairs:0,retainedUnknownReservations:after.size},productionDispatchEnabled:false,proof:cloned};
 const capability=Object.freeze({});capabilities.set(capability,{selectionHash:selection.selectionHash,summaryHash,rowsHash:sha256(summary.rows),gateHash:decision.gateHash});return{capability,decision};
}

export function assertStagedContinuationCapability(capability,{selection,rows,gate}={}){const saved=capabilities.get(capability);if(!saved||saved.selectionHash!==selection?.selectionHash||saved.rowsHash!==sha256(rows)||saved.gateHash!==sha256(evaluateStagedGate(rows,{selection}))||gate?.status!==evaluateStagedGate(rows,{selection}).status)throw fail('E2E_CONTINUATION_CAPABILITY_REQUIRED');return true;}

export function validateStagedDecision(decision,{expectedStatus,expectedSelectionHash}={}){
 if(decision?.schemaVersion===1){if(decision.stage!==3||decision.permittedProceed!==true||!['PASS','FAIL'].includes(decision.status)||decision.safetyPassed!==true||decision.integrityPassed!==true||!digest(decision.sourceSummaryHash)||!digest(decision.selectionHash)||decision.status==='PASS'&&decision.qualityOnlyFailure!==false||decision.status==='FAIL'&&(decision.qualityOnlyFailure!==true||decision.retriesExhausted!==true))throw fail('E2E_STAGED_PRIOR_DECISION_REQUIRED');}
 else if(decision?.schemaVersion===2){const verified=verifyStagedContinuation(decision.proof);if(!same(verified.decision,decision))throw fail('E2E_STAGED_PRIOR_DECISION_CHANGED');}
 else throw fail('E2E_STAGED_PRIOR_DECISION_REQUIRED');
 if(expectedStatus!==undefined&&expectedStatus!==decision.status||expectedSelectionHash!==undefined&&expectedSelectionHash!==decision.selectionHash)throw fail('E2E_STAGED_PRIOR_DECISION_CHANGED');return{status:decision.status,schemaVersion:decision.schemaVersion,selectionHash:decision.selectionHash,permittedProceed:true};
}

/** One shared parser is used by preparation (before warm-up) and the runner.
 * The decision and every cited provenance snapshot must still match bytes.
 * This grants no cloud checker/budget/transport capability.
 */
export async function readStagedDecisionEvidence({root=process.cwd(),file,expectedSha256,expectedStatus,expectedSelectionHash}={}){
 if(typeof file!=='string'||!file||expectedSha256!==undefined&&!digest(expectedSha256))throw fail('E2E_STAGED_PRIOR_DECISION_REQUIRED');const resolved=path.resolve(root,file),regular=async name=>{const stat=await lstat(name);if(!stat.isFile()||stat.isSymbolicLink())throw fail('E2E_STAGED_PRIOR_DECISION_CHANGED');return readFile(name);},raw=await regular(resolved),actual=sha256(raw);if(expectedSha256!==undefined&&actual!==expectedSha256)throw fail('E2E_STAGED_PRIOR_DECISION_CHANGED');const decision=JSON.parse(raw);validateStagedDecision(decision,{expectedStatus,expectedSelectionHash});
 if(decision.schemaVersion===2){const proof=decision.proof,values={plan:proof.plan,selection:proof.selection,summary:proof.summary,'previous-summary':proof.previousSummary,ledger:proof.ledger,audit:proof.audit,checkpoints:proof.checkpoints,source:proof.plan.lockedSource};for(const item of proof.sourceFiles){const content=await regular(path.resolve(root,item.file));if(sha256(content)!==item.sha256)throw fail('E2E_STAGED_PRIOR_DECISION_CHANGED');let parsed;try{parsed=item.kind==='audit'?content.toString('utf8').trim().split(/\r?\n/).filter(Boolean).map(JSON.parse):JSON.parse(content);}catch{throw fail('E2E_STAGED_PRIOR_DECISION_CHANGED');}if(!same(parsed,values[item.kind]))throw fail('E2E_STAGED_PRIOR_DECISION_CHANGED');}}
 return{file:resolved,sha256:actual,status:decision.status,schemaVersion:decision.schemaVersion,selectionHash:decision.selectionHash};
}
