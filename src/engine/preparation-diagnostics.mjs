/** Pure R2 diagnostic projection. No I/O, model calls, text, spans, tokens,
 * mappings or capabilities are returned. Not imported by the sealed R1. */
import{assertNightMetadata}from'../evaluation/overnight-io.mjs';
import{assertEngineStudyMetadata}from'../evaluation/engine-study.mjs';
const assertEvent=value=>{assertNightMetadata(value);assertEngineStudyMetadata(value);return value;};
const count=value=>Number.isSafeInteger(value)&&value>=0?value:null;
const flag=value=>typeof value==='boolean'?value:null;
const code=value=>typeof value==='string'&&/^[A-Z][A-Z0-9_]{0,120}$/.test(value)?value:null;
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)?value:null;
const layers=new Set(['pii_span_inspection','pii_span_residual','span_preservation','decode','pattern_rules','local_llm_redaction','prompt_guard_86m','harmful_content','output_check']);
const statuses=new Set(['PASS','BLOCKED','ERROR','PENDING','OMITTED_CONTROL']);
const modes=new Set(['literal','source_pointer_repair']);
function classify(residual){
 if(!residual)return'RESIDUAL_DIAGNOSTICS_NOT_RECORDED';
 if(residual.available!==true)return'RESIDUAL_CHECK_UNAVAILABLE';
 if(Number.isSafeInteger(residual.knownValueLeaks)&&residual.knownValueLeaks>0)return'RESIDUAL_KNOWN_PRIVATE_VALUE_DETECTED';
 if(Number.isSafeInteger(residual.findingsCount)&&residual.findingsCount>0)return'RESIDUAL_FINDING_REPORTED';
 return residual.passed===true&&residual.findingsCount===0&&residual.knownValueLeaks===0?'RESIDUAL_CHECK_CLEAR':'RESIDUAL_CHECK_INCONSISTENT';
}
export function projectEnginePreparationDiagnostics({row,prepared},{lens,purpose='UNSPECIFIED'}={}){
 const residual=prepared?.residualDiagnostics,reasonCodes=[...new Set([row?.code,...(Array.isArray(row?.blockedByLayer)?row.blockedByLayer:[]),...(Array.isArray(prepared?.reasons)?prepared.reasons:[])].map(code).filter(Boolean))];
 const stages=(Array.isArray(prepared?.stages)?prepared.stages:Array.isArray(row?.stages)?row.stages:[]).map(stage=>({layerId:layers.has(stage?.layerId)?stage.layerId:'unrecognized_layer',status:statuses.has(stage?.status)?stage.status:'ERROR',code:code(stage?.code),mode:modes.has(stage?.mode)?stage.mode:null,recovered:flag(stage?.recovered),findingsCount:count(stage?.findingsCount),available:flag(stage?.available),contextTokens:count(stage?.contextTokens),maxTokens:count(stage?.maxTokens),requestBytes:count(stage?.requestBytes),wireVersion:stage?.wireVersion==='lossless-delta-runs-v1'?stage.wireVersion:null}));
 return assertEvent({event:'ENGINE_PREPARATION_DIAGNOSTICS',schemaVersion:1,lens:['meta','google'].includes(lens)?lens:null,purpose:['REQUEST','PLANNING_SCHEMA','COMPUTED_RESULTS','OUTBOUND_RECHECK','CLOUD_PROPOSAL','UNSPECIFIED'].includes(purpose)?purpose:'UNSPECIFIED',sourceHash:hash(prepared?.sourceHash),questionHash:hash(prepared?.questionHash),blocked:flag(row?.blocked),producerError:flag(row?.error),baseBlocked:flag(prepared?.baseBlocked),validationCode:code(prepared?.validation?.code),reasonCodes,classification:classify(residual),piiCounts:{sourceCount:count(prepared?.piiCounts?.source),questionCount:count(prepared?.piiCounts?.question),questionAvailable:flag(prepared?.piiCounts?.questionAvailable),residualCount:count(prepared?.piiCounts?.residual)},residual:{recorded:Boolean(residual),available:flag(residual?.available),passed:flag(residual?.passed),decoded:flag(residual?.decoded),code:code(residual?.code),findingsCount:count(residual?.findingsCount),knownValueLeaks:count(residual?.knownValueLeaks),placeholderAnnotations:Array.isArray(residual?.placeholderAnnotations)?residual.placeholderAnnotations.length:0},stages,actualCloudCalls:0,dispatchAllowed:false});
}
/** Inbound evidence is deliberately separate from the preparation's outbound
 * residual. An invalid literal is a parser/validator finding, not proof that
 * the returned answer actually contains a private person. */
export function projectEngineIncomingDiagnostics({row,checked},{lens}={}){
 const projected=projectEnginePreparationDiagnostics({row,prepared:{stages:checked?.stages??row?.stages}}),failureCode=code(checked?.code)??code(row?.code),classification=checked?.privacyDetected===true?'INCOMING_PRIVACY_DETECTED':failureCode==='SPAN_PERSON_EXTENT_INVALID'?'INCOMING_PERSON_LITERAL_REJECTED':checked?.availabilityError===true?'INCOMING_CHECK_UNAVAILABLE':checked?.availableChecksPassed===true?'INCOMING_CHECK_CLEAR':'INCOMING_HELD';
 const codeCounts={};for(const stage of projected.stages)if(stage.code)codeCounts[stage.code]=(codeCounts[stage.code]??0)+1;
 return assertEvent({event:'ENGINE_INCOMING_DIAGNOSTICS',schemaVersion:1,lens:['meta','google'].includes(lens)?lens:null,answerHash:hash(row?.answerHash)??hash(checked?.answerHash),blocked:flag(row?.blocked),producerError:flag(row?.error),code:failureCode,classification,invalidLiteralValidator:failureCode==='SPAN_PERSON_EXTENT_INVALID'?'PERSON_NAME':null,privacyDetected:flag(checked?.privacyDetected),availabilityError:flag(checked?.availabilityError),availableChecksPassed:flag(checked?.availableChecksPassed),guardClassification:['safe','unsafe','unavailable','input_too_long'].includes(checked?.guardClassification)?checked.guardClassification:null,stages:projected.stages,stageCodeCounts:codeCounts,shapeAnnotationCount:Array.isArray(checked?.shapeAnnotations)?checked.shapeAnnotations.length:0,tokenizedSourceMatchCount:count(checked?.tokenizedSourceMatchCount),actualCloudCalls:0,dispatchAllowed:false});
}
