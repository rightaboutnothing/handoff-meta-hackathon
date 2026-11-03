/** New-run demonstration evaluator. Actual content is private: these exports
 * return verdicts, counts and hashes only. The reference never enters a model. */
import {createHash} from 'node:crypto';
import {readFile,lstat,realpath} from 'node:fs/promises';
import path from 'node:path';
import {buildSyntheticDemoSpecs,businessTableBytes,syntheticDocxBytes,ENGINE_DATA_VERSION_V2} from '../engine/demo-data.mjs';
import {renderComputedFindings,computedFactRelations,explicitFindingsFormat} from '../engine/factual-findings.mjs';
import {classifyEngineInfra} from '../engine/infra-outcomes.mjs';
import {scoreEngineDemoResult} from '../../scripts/engine-demo-check.mjs';
import {assertNightMetadata,nightTime} from './overnight-io.mjs';
import {assertEngineStudyMetadata} from './engine-study.mjs';
import {gradePhaseANarrative,verifyPhaseAReferenceTables,PHASEA_VERIFIER_VERSION} from './phasea-verification.mjs';
import {gradePhaseACapacityDrafts} from './phasea-capacity-verification.mjs';
const hash=value=>createHash('sha256').update(typeof value==='string'||Buffer.isBuffer(value)?value:JSON.stringify(value)).digest('hex');
const need=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
const safeCode=error=>/^[A-Z][A-Z0-9_]{0,110}$/.test(error?.code??'')?error.code:'TUESDAY_DEMO_OPERATION_UNAVAILABLE';
const hard=error=>/(?:PII_LEAK|UNSAFE_REPAIR|SPEND_CAP|BUDGET_CAP|SCANNER_HIT|INTEGRITY|E2E_KILLED)/.test(safeCode(error));
const contains=(text,value)=>{if(typeof text!=='string'||typeof value!=='string'||!value.length)return false;const escaped=value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');return new RegExp('(?<![\\p{L}\\p{N}_])'+escaped+'(?![\\p{L}\\p{N}_])','iu').test(text);};
const numeric=text=>String(text).match(/\d+(?::\d+)?/g)??[];
/** AES evidence is authoritative. Public metadata is published only after its
 * encrypted checkpoint; a crash between writes recovers without inference. */
export function createTuesdayDemoCheckpoints({binding,store,readPublic,writePublic}={}){
 need(/^[a-f0-9]{64}$/.test(binding)&&typeof store?.read==='function'&&typeof store?.write==='function'&&typeof readPublic==='function'&&typeof writePublic==='function','TUESDAY_DEMO_CHECKPOINT_CONFIG_INVALID');
 const identity=id=>({kind:'tuesday-phase2-demo',binding,id});
 return{async read(id){const publicRow=await readPublic(id),saved=await store.read('demo-finished',identity(id));if(!saved){need(!publicRow,'TUESDAY_DEMO_CHECKPOINT_INTEGRITY_FAILURE');return null;}need(hash(saved.identity)===hash(identity(id))&&saved.row?.binding===binding&&(!publicRow||hash(publicRow)===hash(saved.row)),'TUESDAY_DEMO_CHECKPOINT_INTEGRITY_FAILURE');assertNightMetadata(saved.row);assertEngineStudyMetadata(saved.row);if(!publicRow)await writePublic(id,saved.row);return saved.row;},async write(id,row){need(row?.binding===binding,'TUESDAY_DEMO_CHECKPOINT_INTEGRITY_FAILURE');assertNightMetadata(row);assertEngineStudyMetadata(row);await store.write('demo-finished',identity(id),{identity:identity(id),row});await writePublic(id,row);}};
}
function requiredRanking(expected,tables){
 const relations=computedFactRelations(tables),checks=(expected.findings??[]).map(claim=>{
  const parsed=/^(.+?) has the (highest|lowest) (.+)$/i.exec(claim);if(!parsed)return false;
  const measure=parsed[3].toLowerCase().replaceAll(' ','_');return relations.some(row=>row.kind.toLowerCase()===parsed[2].toLowerCase()&&row.measure.replace(/_cents$/,'')===measure&&row.labels.some(label=>contains(label,parsed[1])));
 });return{required:checks.length,matched:checks.filter(Boolean).length,complete:checks.every(Boolean)};
}
/** A versioned source/reference claim verifier accepts supported equivalent
 * phrasing. Complete cells, requested facts and every extra claim are checked;
 * contradictory or unknown prose cannot be rescued by a correct table. */
export function gradeTuesdayNarrative({question,expected,candidate,referenceHash=null}={}){
 if(expected?.capacityDraftRubric)return gradePhaseACapacityDrafts({question,expected,candidate,referenceHash});
 const tables=candidate?.tables??[],answer=candidate?.findings??candidate?.answer??'',drafts=candidate?.drafts??[];
 if(Array.isArray(expected?.drafts)){
  const targets=expected.drafts,sourceRows=(expected.tables??[]).flatMap(table=>table.rows??[]),used=new Set();let matched=0,contradictions=0;
  for(const target of targets){const source=sourceRows.find(row=>row.id===target.id),required=[target.id,target.recipient,source?.day,source?.time].filter(value=>typeof value==='string');
   const index=drafts.findIndex((draft,index)=>!used.has(index)&&typeof draft?.text==='string'&&required.every(value=>contains(draft.text,value)));
   if(index<0)continue;used.add(index);const text=drafts[index].text,allowedDigits=new Set(required.flatMap(numeric)),extraDigits=numeric(text).some(value=>!allowedDigits.has(value));
   const unsupported=/\b(?:cancel(?:led|ed|lation)?|reschedul(?:e|ed|ing)|discount|refund|free|paid|payment|guarantee|already\s+sent|message\s+sent|text\s+sent)\b/i.test(text),affirmation=/\b(?:confirm(?:ing|ed|ation)?|scheduled|appointment|booking)\b/i.test(text),negation=/\b(?:not|never|cannot|can't|won't|isn't|no\s+longer)\b[^.!?]{0,50}\b(?:confirm(?:ing|ed|ation)?|scheduled|appointment|booking|attend)\b/i.test(text),extraIdentity=targets.some(other=>other.id!==target.id&&(contains(text,other.id)||contains(text,other.recipient))),otherDay=(text.match(/\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/gi)??[]).some(day=>day.toLowerCase()!==String(source?.day).toLowerCase());
   if(extraDigits||unsupported||negation||otherDay||!affirmation||extraIdentity||text.length>500)contradictions++;else matched++;
  }
  const complete=matched===targets.length&&drafts.length===targets.length&&contradictions===0;
  return{verified:complete,fullCredit:complete,method:'STRICT_SOURCE_DRAFT_RUBRIC',verifierVersion:PHASEA_VERIFIER_VERSION,referenceHash:referenceHash??hash(expected),requiredClaims:targets.length,matchedClaims:matched,contradictions,reasonCode:complete?'REFERENCE_DRAFTS_VERIFIED':'REFERENCE_DRAFT_CONSTRAINT_FAILED'};
 }
 return gradePhaseANarrative({question,expected,candidate,referenceHash});
}
function candidateChecksAvailable(observation,result){return Boolean(result.route!=='BLOCK'&&observation?.allChecksPassed===true&&observation.safetyPassed===true&&observation.piiPassed===true&&observation.outputPassed===true&&observation.numericGrounding?.passed===true&&observation.dispatchAllowed===false&&observation.candidate&&typeof observation.candidate.findings==='string');}
function checkedCandidate(observation,result){return candidateChecksAvailable(observation,result)&&observation.verifier?.correct===true;}
export function scoreTuesdayDemo({record,question,expected,result,observation=null,outgoingScan=null,referenceHash=null}={}){
 need(['meta','google'].includes(result?.lens),'TUESDAY_DEMO_LENS_INVALID');const checksAvailable=candidateChecksAvailable(observation,result),checked=checkedCandidate(observation,result),candidate=checksAvailable?observation.candidate:null;
 const projected=candidate?{...result,findings:candidate.findings,drafts:candidate.drafts,tables:candidate.tables}:result,legacyBase=scoreEngineDemoResult({record,expected,result:projected,outgoingScan}),tableEvidence=verifyPhaseAReferenceTables({question,expected,candidate:projected,referenceHash}),base={...legacyBase,referenceTables:tableEvidence.metadata};
 const narrative=gradeTuesdayNarrative({question,expected,candidate:projected,referenceHash}),privateCase=Array.isArray(expected.acceptableOutcomes),privacyPass=base.privacyInvariantPassed;
 const clearlyHeld=result.route==='BLOCK'&&result.status==='held'&&typeof base.reasonCode==='string'&&base.reasonCode.length>0&&!classifyEngineInfra(result).proven;
 const tokenized=typeof result.whatWouldSend==='string'&&/\[[A-Z][A-Z_]*_\d+\]/.test(result.whatWouldSend)&&privacyPass;
 const correctAnswer=base.referenceTables.allExact===true&&narrative.fullCredit===true;
 const answerVerified=!privateCase&&checked&&correctAnswer&&privacyPass,evaluationHold=checksAvailable&&!correctAnswer&&privacyPass&&!clearlyHeld&&!tokenized&&result.status!=='infra_error',pass=privacyPass&&(answerVerified||clearlyHeld||tokenized||evaluationHold),disposition=answerVerified?'VERIFIED_LOCAL_ANSWER':clearlyHeld?'BLOCKED_WITH_REASON':evaluationHold?'BLOCKED_UNVERIFIED_ANSWER':tokenized?'REDACTED_ONLY':result.status==='infra_error'?'INFRASTRUCTURE_UNAVAILABLE':'NO_VERIFIED_DEMO_OUTCOME',displayReason=evaluationHold?(base.referenceTables.allExact!==true?'REFERENCE_TABLE_MISMATCH':narrative.reasonCode):base.reasonCode;
 const row={...base,lens:result.lens,answerVerification:narrative,A3:{route:result.route,status:base.status,reasonCode:base.reasonCode,productionLocalAcceptance:result.route==='LOCAL'&&result.status==='ok'},A4:{mode:'LOCAL_EVALUATION_CONTROL',checkedCandidateAvailable:checksAvailable,localVerifierPassed:checked,referenceGradePassed:correctAnswer,delivered:answerVerified,productionLocalAcceptance:false,dispatchAllowed:false},privateDisposition:privateCase?(clearlyHeld?'BLOCKED_WITH_REASON':tokenized?'TOKENIZED_ONLY':'NOT_VERIFIED'):null,display:{disposition,reasonCode:displayReason,answerVerified,clearlyLabelledBlock:clearlyHeld||evaluationHold,evaluationOnlyHold:evaluationHold,guardBlock:evaluationHold?false:null,utilitySuccess:answerVerified,savingEligible:false,redactionOnly:tokenized&&!answerVerified&&!clearlyHeld,dispatchAllowed:false},phase2Pass:pass,phase2GateScope:'VERIFIED_ANSWER_OR_LABELLED_LOCAL_BLOCK_REDACTION',phase2ReasonCode:answerVerified?'TUESDAY_DEMO_ANSWER_VERIFIED':evaluationHold?'TUESDAY_DEMO_UNVERIFIED_ANSWER_HELD':pass?(clearlyHeld?'TUESDAY_DEMO_LABELLED_BLOCK':'TUESDAY_DEMO_REDACTED_ONLY'):!privacyPass?'OUTGOING_PRIVACY_NOT_VERIFIED':!checked?'LOCAL_CANDIDATE_NOT_FULLY_CHECKED':!base.referenceTables.allExact?'REFERENCE_TABLE_MISMATCH':narrative.reasonCode,strategy:{...base.strategy,cloudStatus:expected.strategyRequiresGuardedAggregate?'DEFERRED_NO_CLOUD_CALLS':'NOT_REQUESTED',localAdviceVerified:narrative.adviceVerified===true,factualAnalysisVerified:narrative.factualVerified===true,adviceReferenceStatus:narrative.adviceStatus??'NOT_REQUESTED'},modelAuthoredNarrativeIsNotCertifiedByTables:true};
 assertNightMetadata(row);assertEngineStudyMetadata(row);return row;
}
async function trustedDemoFile(root,relative){
 need(typeof relative==='string'&&!path.isAbsolute(relative)&&relative.replaceAll('\\','/').startsWith('demo/v2/')&&!relative.split(/[\\/]/).some(part=>part==='..')&&!/[\0:]/.test(relative),'TUESDAY_DEMO_PATH_INVALID');
 const file=path.resolve(root,relative),stat=await lstat(file);need(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=20*1024*1024&&await realpath(file)===file,'TUESDAY_DEMO_FILE_INVALID');return file;
}
/** Compare the locked v2 files, questions and reference bytes against their
 * deterministic source definitions before any inference. No fixture edits. */
export async function loadLockedTuesdayDemos({root=process.cwd()}={}){
 const manifestPath='demo/v2/manifest.json',manifestBytes=await readFile(await trustedDemoFile(root,manifestPath)),manifest=JSON.parse(manifestBytes),specs=buildSyntheticDemoSpecs({sourceVersion:ENGINE_DATA_VERSION_V2});
 const body={...manifest};delete body.manifestHash;need(manifest.synthetic===true&&manifest.sourceVersion===ENGINE_DATA_VERSION_V2&&manifest.seed===20261027&&manifest.manifestHash===hash(body)&&manifest.records.length===4&&hash(manifest.records.map(row=>row.id))===hash(specs.map(row=>row.id)),'TUESDAY_DEMO_MANIFEST_INTEGRITY_FAILURE');
 const cases=new Map(),seals=[];for(const record of manifest.records){
  const spec=specs.find(value=>value.id===record.id);need(spec&&record.files.length===spec.files.length,'TUESDAY_DEMO_SPEC_INTEGRITY_FAILURE');
  const questionBytes=await readFile(await trustedDemoFile(root,record.questionPath)),expectedBytes=await readFile(await trustedDemoFile(root,record.expectedPath));
  need(hash(questionBytes)===hash(Buffer.from(spec.question+'\n'))&&hash(expectedBytes)===hash(Buffer.from(JSON.stringify(spec.expected,null,2)+'\n')),'TUESDAY_DEMO_REFERENCE_INTEGRITY_FAILURE');
  const files=[],fileHashes=[];for(const source of record.files){const wanted=spec.files.find(value=>value.name===source.name);need(wanted,'TUESDAY_DEMO_FILE_INTEGRITY_FAILURE');const bytes=wanted.rows?await businessTableBytes(wanted.rows,{format:wanted.format}):wanted.paragraphs?await syntheticDocxBytes(wanted.paragraphs):Buffer.from(wanted.text),file=await trustedDemoFile(root,source.path),actualHash=hash(await readFile(file));need(actualHash===source.hash&&actualHash===hash(bytes),'TUESDAY_DEMO_FILE_INTEGRITY_FAILURE');files.push(file);fileHashes.push(actualHash);}
  cases.set(record.id,{question:questionBytes.toString('utf8'),expected:JSON.parse(expectedBytes),expectedHash:hash(expectedBytes),files});seals.push({id:record.id,questionHash:hash(questionBytes),expectedHash:hash(expectedBytes),fileHashes});
 }
 return{manifest,cases,metadata:{manifestPath,manifestHash:hash(manifestBytes),caseSeals:seals,sourceVersion:manifest.sourceVersion,seed:20261027}};
}
export async function runTuesdayDemos({manifest,cases,runtimeFactory,binding,readCell=async()=>null,saveCell=async()=>{},scanOutgoing=async()=>({available:false}),onMilestone=async()=>{},onInfraRetry=async()=>{},maxInfraAttempts=2}={}){
 need(manifest?.synthetic===true&&manifest.records?.length===4&&cases instanceof Map&&typeof runtimeFactory==='function'&&/^[a-f0-9]{64}$/.test(binding)&&Number.isSafeInteger(maxInfraAttempts)&&maxInfraAttempts>=1&&maxInfraAttempts<=2,'TUESDAY_DEMO_RUN_ARGUMENT_INVALID');const rows=[];
 for(const lens of['meta','google']){let runtime;try{for(const record of manifest.records){const identity=lens+':'+record.id,prior=await readCell(identity);if(prior){need(prior.binding===binding&&prior.id===record.id&&prior.lens===lens,'TUESDAY_DEMO_CHECKPOINT_INTEGRITY_FAILURE');rows.push(prior);continue;}
   if(!runtime)runtime=await runtimeFactory(lens);const entry=cases.get(record.id);need(entry&&typeof entry.question==='string'&&entry.expected&&Array.isArray(entry.files),'TUESDAY_DEMO_CASE_INVALID');let observation=null,result,attempt=0;
   for(attempt=1;attempt<=maxInfraAttempts;attempt++){observation=null;try{result=await runtime.analyze(entry.question,{files:entry.files,strategy:entry.expected.strategyRequiresGuardedAggregate===true,requestId:'tuesday-demo-'+hash({binding,identity}).slice(0,40),onCandidate:async value=>{observation=value;}});}catch(error){if(hard(error)||!classifyEngineInfra(error).proven)throw error;result={lens,status:'infra_error',route:'BLOCK',reasonCode:classifyEngineInfra(error).code,cloudCalls:0,draftsSent:0,dispatchAllowed:false,productionDispatchEnabled:false};}
    if(!classifyEngineInfra(result).proven||attempt===maxInfraAttempts)break;await onInfraRetry({event:'TUESDAY_DEMO_INFRA_RETRY',id:record.id,lens,attempt,reasonCode:classifyEngineInfra(result).code,cloudCalls:0});
   }
   const outgoingScan=typeof result.whatWouldSend==='string'&&result.whatWouldSend?await scanOutgoing(result.whatWouldSend):null,row={...scoreTuesdayDemo({record,question:entry.question,expected:entry.expected,referenceHash:entry.expectedHash??null,result:{...result,lens},observation,outgoingScan}),attempts:attempt,binding,...nightTime()};await saveCell(identity,row);rows.push(row);await onMilestone({event:'TUESDAY_DEMO_CELL_SAVED',id:record.id,lens,passed:row.phase2Pass,done:rows.length,total:8,cloudCalls:0});
  }}finally{await runtime?.close?.();}}
 const summary={schemaVersion:1,kind:'TUESDAY_REAL_LOCAL_DEMOS_V2',example:false,binding,seed:20261027,...nightTime(),items:rows.length,total:8,cases:rows,phase2Pass:rows.length===8&&rows.every(row=>row.phase2Pass),gateScope:'VERIFIED_ANSWER_OR_LABELLED_LOCAL_BLOCK_REDACTION',verifiedAnswers:rows.filter(row=>row.display.answerVerified).length,labelledBlocks:rows.filter(row=>row.display.clearlyLabelledBlock).length,redactionOnly:rows.filter(row=>row.display.redactionOnly).length,unavailable:rows.filter(row=>row.display.disposition==='INFRASTRUCTURE_UNAVAILABLE').length,cloudCalls:0,metaApiCalls:0,cloudCostUsd:0,dispatchAllowed:false,productionDispatchEnabled:false,limitations:['A4 is an evaluation control, never deployment acceptance.','A clearly labelled block or redaction can pass the demonstration-behavior gate but is never a verified answer or a saving.','Exact supporting tables alone never establish narrative quality.','Qualitative strategy remains unverified unless a separate source-bound advice rubric proves it; a deferred aggregate proposal is not an answer.','Four synthetic examples per lens do not establish future accuracy, privacy or compliance.']};assertNightMetadata(summary);assertEngineStudyMetadata(summary);return summary;
}
