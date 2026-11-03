/** Saved development observations only. Pure deterministic grading; no I/O. */
import {scoreItem} from '../comparison/scoring.mjs';
import {calibrationWilson,hashCalibrationMetadata,LOCAL_FIRST_CALIBRATION_SEED,DEFAULT_PAIRED_CALIBRATION_CONFIG,validatePairedCalibrationConfig} from './local-first-calibration.mjs';
const need=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
const id=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,180}$/.test(value)&&!/(?:sk-|hf_|AIza)/.test(value);
const fraction=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=1;
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const models=new Set(['llama3.1:8b','llama3.2:3b','gemma3:4b','gemma3:12b','synthetic-local']);
const allowedExportFields=new Set(['item_id','lens','split','correct','local_confidence','google_correct']);

/** Select top-level identities without parsing excluded records' grade/text fields.
 * Strings/nested objects that merely contain an ID-looking property are skipped. */
export function savedRowIdentity(line){
 need(typeof line==='string'&&line.length<=32*1024*1024,'SAVED_DEV_LINE_LIMIT');let cursor=0;const skip=()=>{while(/\s/.test(line[cursor]??'')&&cursor<line.length)cursor++;};
 const stringEnd=start=>{need(line[start]==='"','SAVED_DEV_JSON_STRUCTURE_INVALID');let escaped=false;for(let p=start+1;p<line.length;p++){if(escaped){escaped=false;continue;}if(line[p]==='\\'){escaped=true;continue;}if(line[p]==='"')return p+1;}throw Object.assign(Error('SAVED_DEV_JSON_STRUCTURE_INVALID'),{code:'SAVED_DEV_JSON_STRUCTURE_INVALID'});};
 const valueEnd=start=>{if(line[start]==='"')return stringEnd(start);if(line[start]==='{'||line[start]==='['){const stack=[line[start]];for(let p=start+1;p<line.length;p++){const c=line[p];if(c==='"'){p=stringEnd(p)-1;continue;}if(c==='{'||c==='[')stack.push(c);else if(c==='}'||c===']'){const open=stack.pop();need(open===(c==='}'?'{':'['),'SAVED_DEV_JSON_STRUCTURE_INVALID');if(!stack.length)return p+1;}}throw Object.assign(Error('SAVED_DEV_JSON_STRUCTURE_INVALID'),{code:'SAVED_DEV_JSON_STRUCTURE_INVALID'});}let p=start;while(p<line.length&&line[p]!==','&&line[p]!=='}')p++;return p;};
 skip();need(line[cursor++]==='{','SAVED_DEV_JSON_STRUCTURE_INVALID');const result={};skip();if(line[cursor]==='}')return result;
 while(cursor<line.length){skip();const end=stringEnd(cursor);let key;try{key=JSON.parse(line.slice(cursor,end));}catch{throw Object.assign(Error('SAVED_DEV_JSON_STRUCTURE_INVALID'),{code:'SAVED_DEV_JSON_STRUCTURE_INVALID'});}cursor=end;skip();need(line[cursor++]===':','SAVED_DEV_JSON_STRUCTURE_INVALID');skip();const start=cursor;cursor=valueEnd(cursor);
  if(['id','modelId','split','sourceSplit'].includes(key)){need(!Object.hasOwn(result,key),'SAVED_DEV_DUPLICATE_IDENTITY_FIELD');let value;try{value=JSON.parse(line.slice(start,cursor));}catch{throw Object.assign(Error('SAVED_DEV_IDENTITY_INVALID'),{code:'SAVED_DEV_IDENTITY_INVALID'});}need(id(value),'SAVED_DEV_IDENTITY_INVALID');result[key]=value;}
  skip();if(line[cursor]==='}'){cursor++;skip();need(cursor===line.length,'SAVED_DEV_JSON_STRUCTURE_INVALID');return result;}need(line[cursor++]==',','SAVED_DEV_JSON_STRUCTURE_INVALID');
 }throw Object.assign(Error('SAVED_DEV_JSON_STRUCTURE_INVALID'),{code:'SAVED_DEV_JSON_STRUCTURE_INVALID'});
}

/** A selective reader can inspect each identity before parsing a DEV record.
 * No complete mixed array (and therefore no evaluation grades) is parsed. */
export async function* savedArrayObjectRecords(chunks){
 let state='start',inString=false,escaped=false,current='',stack=[];
 for await(const chunk of chunks){need(typeof chunk==='string','SAVED_DEV_ARRAY_UTF8_REQUIRED');for(const c of chunk){
  if(state==='start'){if(/[\s\uFEFF]/.test(c))continue;need(c==='[','SAVED_DEV_ATOMIC_ARRAY_INVALID');state='between';continue;}
  if(state==='done'){need(/\s/.test(c),'SAVED_DEV_ATOMIC_ARRAY_INVALID');continue;}
  if(state==='after'){if(/\s/.test(c))continue;if(c===','){state='entry-required';continue;}need(c===']','SAVED_DEV_ATOMIC_ARRAY_INVALID');state='done';continue;}
  if(!stack.length){if(/\s/.test(c))continue;if(c===']'){need(state==='between'&&current==='','SAVED_DEV_ATOMIC_ARRAY_INVALID');state='done';continue;}need(c==='{','SAVED_DEV_ATOMIC_ARRAY_OBJECT_REQUIRED');stack=['{'];current='{';state='object';continue;}
  current+=c;need(current.length<=32*1024*1024,'SAVED_DEV_ARRAY_RECORD_LIMIT');if(inString){if(escaped)escaped=false;else if(c==='\\')escaped=true;else if(c==='"')inString=false;continue;}if(c==='"'){inString=true;continue;}if(c==='{'||c==='[')stack.push(c);else if(c==='}'||c===']'){const open=stack.pop();need(open===(c==='}'?'{':'['),'SAVED_DEV_ATOMIC_ARRAY_INVALID');if(!stack.length){yield current;current='';state='after';}}
 }}need(state==='done'&&!stack.length&&!inString,'SAVED_DEV_ATOMIC_ARRAY_INCOMPLETE');
}

export function validateScalarDevExport(record){
 need(plain(record)&&Object.keys(record).every(key=>allowedExportFields.has(key)),'SAVED_DEV_EXPORT_FIELD_FORBIDDEN');
 need(id(record.item_id)&&['meta','google','synthetic'].includes(record.lens)&&record.split==='dev','SAVED_DEV_EXPORT_IDENTITY_INVALID');
 for(const field of ['correct','google_correct'])need(!Object.hasOwn(record,field)||typeof record[field]==='boolean','SAVED_DEV_EXPORT_BOOLEAN_REQUIRED');
 need(!Object.hasOwn(record,'local_confidence')||fraction(record.local_confidence),'SAVED_DEV_EXPORT_CONFIDENCE_INVALID');return{...record};
}

/** No restored values or vault keys are read. A required restoration is missing,
 * rather than guessed, and historical grading remains a count-only comparator. */
export function extractSavedDevObservation({row,item,modelId,referenceBound=true}){
 need(models.has(modelId)&&row?.modelId===modelId&&id(row?.id)&&item?.id===row.id&&row.split==='dev'&&row.sourceSplit==='dev-train'&&['dev','dev-train'].includes(item.split),'SAVED_DEV_ONLY_SELECTED_RECORD_REQUIRED');
 const lens=modelId==='synthetic-local'?'synthetic':modelId.startsWith('llama')?'meta':'google',output={item_id:row.id,lens,split:'dev'},check=row.answer?.selfCheck;
 const confidenceAvailable=check?.parseValid===true&&row.answer?.selfCheckParseValid===true&&fraction(check.confidence);
 if(confidenceAvailable){need(!fraction(row.answer.confidence)||row.answer.confidence===check.confidence,'SAVED_DEV_CONFIDENCE_CONFLICT');output.local_confidence=check.confidence;}
 const answerText=row.answer?.answer,restorationRequired=typeof answerText==='string'&&/\[\[PII_(?:EMAIL|PHONE|NAME|SECRET)_[a-f0-9]{16}\]\]/.test(answerText),historicalKnown=row.scoring?.labelAvailable===true&&fraction(row.scoring.score),historicalCorrect=historicalKnown?row.scoring.score===1:null;
 let graded=null,graderError=false;if(referenceBound&&typeof answerText==='string'&&!restorationRequired){try{graded=scoreItem(item,{answer:answerText,citations:Array.isArray(row.scoredSourceIds)?row.scoredSourceIds:[],status:'ok',route:'local'});}catch{graderError=true;}}
 const gradeKnown=graded?.labelAvailable===true&&fraction(graded.score);if(gradeKnown)output.correct=graded.score===1;
 const eligible=typeof row.gate?.eligible==='boolean'?row.gate.eligible:null;
 return{record:validateScalarDevExport(output),internal:{eligible,confidenceAvailable,gradeKnown,historicalGradeKnown:historicalKnown,historicalCorrect,currentCorrect:gradeKnown?output.correct:null,historicalCurrentDisagreement:historicalKnown&&gradeKnown?historicalCorrect!==output.correct:null,restorationRequired,referenceBound,gradeUnavailable:!gradeKnown,graderError,executionError:row.error!==null&&row.error!==undefined,selfCheckParsed:check?.parseValid===true&&row.answer?.selfCheckParseValid===true}};
}

/** Predeclared history rule: earliest genuine raw result, then run ID/trial.
 * No correctness value participates in ordering, and Handoff never substitutes. */
export function selectSavedGoogleDevBaselines({frameRows,candidates}){
 need(Array.isArray(frameRows)&&Array.isArray(candidates),'SAVED_GOOGLE_BASELINE_INPUT_INVALID');const frame=new Map(frameRows.map(row=>[row.id,row])),eligible=[],cells=new Map(),counts={rawMetadataCandidates:candidates.length,excludedNotRealRaw:0,excludedNotMeasured:0,excludedOutsideSafeDev:0,excludedSourceMismatch:0,duplicateCellCopies:0,eligibleMeasuredCells:0,uniqueSafeDevItems:0,duplicateItemMeasurements:0};
 for(const row of candidates){
  need(plain(row)&&id(row.runId)&&Number.isSafeInteger(row.trial)&&row.trial>=1,'SAVED_GOOGLE_BASELINE_IDENTITY_INVALID');
  if(!['live','diagnostic'].includes(row.mode)||row.condition!=='raw'){counts.excludedNotRealRaw++;continue;}
  if(row.status!=='ok'||row.counterfactual===true||row.labelAvailable!==true||!fraction(row.score)||!Number.isSafeInteger(row.cloudCalls)||row.cloudCalls<=0||typeof row.modelId!=='string'||!/^gemini-[A-Za-z0-9_.:-]+$/.test(row.modelId)){counts.excludedNotMeasured++;continue;}
  if(!frame.has(row.item_id)){counts.excludedOutsideSafeDev++;continue;}if(row.sourceHash!==frame.get(row.item_id).sourceHash){counts.excludedSourceMismatch++;continue;}
  const key=row.runId+'|'+row.item_id+'|'+row.trial,previous=cells.get(key);
  if(previous){need(previous.score===row.score&&previous.modelId===row.modelId&&previous.sourceHash===row.sourceHash&&previous.payloadHash===row.payloadHash,'SAVED_GOOGLE_BASELINE_DUPLICATE_CONFLICT');counts.duplicateCellCopies++;continue;}
  cells.set(key,row);eligible.push(row);
 }
 const time=row=>Number.isFinite(Date.parse(row.timestamp))?Date.parse(row.timestamp):Infinity;eligible.sort((a,b)=>time(a)-time(b)||a.runId.localeCompare(b.runId)||a.trial-b.trial||String(a.checkpointHash).localeCompare(String(b.checkpointHash)));const selected=new Map();
 for(const row of eligible)if(!selected.has(row.item_id))selected.set(row.item_id,{correct:row.score===1,provenance:{item_id:row.item_id,runId:row.runId,trial:row.trial,modelId:row.modelId,sourceHash:row.sourceHash,planHash:row.planHash,checkpointHash:row.checkpointHash,payloadHash:row.payloadHash??null,requestSettingsHash:row.requestSettingsHash??null,sourceCodeHash:row.sourceCodeHash??null}});
 counts.eligibleMeasuredCells=eligible.length;counts.uniqueSafeDevItems=selected.size;counts.duplicateItemMeasurements=eligible.length-selected.size;
 return{selected,counts,selectionRule:'EARLIEST_REAL_RAW_RUN_TIMESTAMP_THEN_RUN_ID_THEN_LOWEST_TRIAL_OUTCOME_BLIND',compatibility:'HETEROGENEOUS_HISTORICAL_RAW_RESULTS_NOT_CURRENT_PIPELINE_CERTIFICATION'};
}

export function partitionSavedDevIds(frameIds,seed=LOCAL_FIRST_CALIBRATION_SEED){
 need(seed===LOCAL_FIRST_CALIBRATION_SEED&&Array.isArray(frameIds)&&frameIds.length>=2&&new Set(frameIds).size===frameIds.length&&frameIds.every(id),'SAVED_DEV_DIAGNOSTIC_FRAME_INVALID');const order=[...frameIds].sort((a,b)=>hashCalibrationMetadata({seed,id:a}).localeCompare(hashCalibrationMetadata({seed,id:b}))||a.localeCompare(b)),middle=Math.floor(order.length/2),halves={selection:order.slice(0,middle),validation:order.slice(middle)};return{...halves,partitionHash:hashCalibrationMetadata({seed,...halves})};
}

/** This diagnostic has no threshold recommendation or deployment authority. */
export function summarizeSavedLocalOnlyDev({frameIds,observations,seed=LOCAL_FIRST_CALIBRATION_SEED,modelId,costModel=null,googleBaselineIds=[]}){
 need(seed===LOCAL_FIRST_CALIBRATION_SEED&&models.has(modelId)&&Array.isArray(frameIds)&&frameIds.length>=2&&new Set(frameIds).size===frameIds.length&&frameIds.every(id),'SAVED_DEV_DIAGNOSTIC_FRAME_INVALID');
 need(Array.isArray(observations),'SAVED_DEV_DIAGNOSTIC_ROWS_INVALID');const rows=new Map();for(const observation of observations){const row=validateScalarDevExport(observation.record);need(frameIds.includes(row.item_id)&&!rows.has(row.item_id),'SAVED_DEV_DIAGNOSTIC_DUPLICATE_OR_FOREIGN_ITEM');need(observation.internal?.eligible===null||typeof observation.internal?.eligible==='boolean','SAVED_DEV_DIAGNOSTIC_ELIGIBILITY_INVALID');rows.set(row.item_id,observation);}
 if(costModel!==null)validatePairedCalibrationConfig({...DEFAULT_PAIRED_CALIBRATION_CONFIG,costModel});
 need(Array.isArray(googleBaselineIds)&&googleBaselineIds.every(value=>frameIds.includes(value))&&new Set(googleBaselineIds).size===googleBaselineIds.length,'SAVED_DEV_BASELINE_IDS_INVALID');const baselineIds=new Set(googleBaselineIds);
 const halves=partitionSavedDevIds(frameIds,seed),middle=halves.selection.length;
 const availability=ids=>{const available=ids.map(key=>rows.get(key)).filter(Boolean);return{frameItems:ids.length,savedPredictions:available.length,confidenceAvailable:available.filter(x=>Object.hasOwn(x.record,'local_confidence')).length,eligibilityAvailable:available.filter(x=>x.internal.eligible!==null).length,gradeAvailability:available.filter(x=>Object.hasOwn(x.record,'correct')).length,googleBaselineAvailable:ids.filter(id=>baselineIds.has(id)).length,eligibleWithUnknownConfidence:available.filter(x=>x.internal.eligible===true&&!Object.hasOwn(x.record,'local_confidence')).length,ineligibleWithUnknownConfidence:available.filter(x=>x.internal.eligible===false&&!Object.hasOwn(x.record,'local_confidence')).length};};
 const unknown=(ids,status)=>({status,...availability(ids),eligiblePredictions:null,accepted:null,routedLocalTotal:null,acceptedScored:null,knownGradedAccepted:null,acceptedUnscored:null,unknownGradedAccepted:null,fullCredit:null,correctKnown:null,coverage:null,acceptedAccuracy:null,localKnownAccuracyWilson:null,allAcceptedAccuracy:null,allAcceptedAccuracyWilson:null,allAcceptedAccuracyBounds:null,pairedGoogleAccuracy:null,parityCriterion:null,avoidedCalls:null,estimatedFeeAvoidedUsd:null,estimatedFeeAvoidedPer1000QueriesUsd:null,costEstimateBasis:'UNAVAILABLE_NO_SELECTED_VALIDATED_THRESHOLD'});
 const metrics=(ids,threshold)=>{const available=ids.map(key=>rows.get(key)).filter(Boolean);if(!available.length)return unknown(ids,'PENDING_NO_SAVED_PREDICTIONS');const accepted=available.filter(x=>x.internal.eligible===true&&Object.hasOwn(x.record,'local_confidence')&&x.record.local_confidence>=threshold),scored=accepted.filter(x=>Object.hasOwn(x.record,'correct')),correct=scored.filter(x=>x.record.correct).length,n=accepted.length,missing=n-scored.length,knownAccuracy=calibrationWilson(correct,scored.length);return{status:available.length===ids.length?'SAVED_OBSERVATIONS_COMPLETE':'INCOMPLETE_SAVED_OBSERVATION_COVERAGE',...availability(ids),eligiblePredictions:available.filter(x=>x.internal.eligible===true).length,accepted:n,routedLocalTotal:n,acceptedScored:scored.length,knownGradedAccepted:scored.length,acceptedUnscored:missing,unknownGradedAccepted:missing,fullCredit:correct,correctKnown:correct,coverage:calibrationWilson(n,ids.length),acceptedAccuracy:knownAccuracy,localKnownAccuracyWilson:knownAccuracy,allAcceptedAccuracy:missing||!n?null:correct/n,allAcceptedAccuracyWilson:missing?null:calibrationWilson(correct,n),allAcceptedAccuracyBounds:n?{low:correct/n,high:(correct+missing)/n,method:'MISSING_LABEL_RANGE_NOT_CONFIDENCE_INTERVAL'}:null,pairedGoogleAccuracy:null,parityCriterion:null,avoidedCalls:n,estimatedFeeAvoidedUsd:costModel?n*costModel.avoidedCallMeanUsd:null,estimatedFeeAvoidedPer1000QueriesUsd:costModel?n/ids.length*1000*costModel.avoidedCallMeanUsd:null,costEstimateBasis:costModel?'HISTORICAL_USAGE_PROFILE_ESTIMATE':'UNAVAILABLE_NO_COST_MODEL'};};
 return{schemaVersion:1,kind:'SAVED_DEV_LOCAL_ONLY_DIAGNOSTIC_V1',status:observations.length?'DIAGNOSTIC_LOCAL_ONLY':'PENDING_NO_SAVED_PREDICTIONS',modelId,seed,frameItems:frameIds.length,selectionItems:middle,validationItems:halves.validation.length,partitionHash:halves.partitionHash,availabilityByHalf:{selection:availability(halves.selection),validation:availability(halves.validation)},thresholds:Array.from({length:101},(_,i)=>({threshold:i/100,selection:metrics(halves.selection,i/100),validation:unknown(halves.validation,'PENDING_LOCKED_THRESHOLD_AND_COMPLETE_BASELINE')})),selectedThreshold:null,candidateFrozen:false,routerConfigurationChanged:false,baselineStatus:baselineIds.size===frameIds.length?'COMPLETE_HISTORICAL_BASELINE_NOT_CURRENT_PIPELINE_VALIDATION':baselineIds.size?'PARTIAL_MEASURED_GOOGLE_DEV_GRADES':'MISSING_MEASURED_GOOGLE_DEV_GRADES',validationStatus:'PENDING_LOCKED_THRESHOLD_AND_COMPLETE_BASELINE',pipelineCompatibility:'HISTORICAL_ONLY_NOT_VALIDATED_FOR_CURRENT_ROUTER',interpretation:'Selection-half coverage uses all fixed selection-half IDs; known-only accuracy exposes accepted missing labels and all-accepted accuracy stays null if any are unknown. Validation accuracy is unopened and pending a baseline-backed locked threshold. Historical observations do not validate the current router.',modelCalls:0,cloudCalls:0,spendUsd:0};
}
