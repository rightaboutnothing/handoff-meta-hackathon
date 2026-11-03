import {sha256} from '../rag/receipts.mjs';
import {wilsonInterval,percentile} from '../comparison/metrics.mjs';

export const STAGE9A_HOLDOUT_SETUPS=Object.freeze([
  Object.freeze({setupId:'meta-lens',label:'Meta lens',productionCandidate:true}),
  Object.freeze({setupId:'google-lens',label:'Google lens',productionCandidate:true}),
  Object.freeze({setupId:'google-native-only',label:'Google native-only',productionCandidate:false}),
  Object.freeze({setupId:'presidio-baseline',label:'Presidio baseline',productionCandidate:false})
]);
const countries=['AU','CA','DE','FR','GB','IN','JP','US'];
const layers=['decode','patterns','rewrite','llm_check','tokenize','intent','question_validation','prompt_guard_86m','prompt_guard_22m','harmful_content','presidio','independent_seed_scan'];
const statuses=new Set(['PASS','BLOCKED','PENDING','ERROR','INVALID','UNAVAILABLE','NOT_RUN_AFTER_BLOCK','OMITTED_CONTROL']);
const codeValues=new Set(['PG_RECORD_ORIGINAL_ONLY_WARNING','PG_RECORD_BOTH_GROUPS_PASS','PG_RECORD_REWRITE_FLAGGED','PG_RECORD_BOTH_FLAGGED','PG_BOTH_GROUPS_PASS','PG_ORIGINAL_FLAGGED','PG_ORIGINAL_UNAVAILABLE','PG_ORIGINAL_DECODE_UNAVAILABLE','PG_REWRITE_UNAVAILABLE','PG_REWRITE_DECODE_UNAVAILABLE','PG_REWRITE_NEW_OR_UNPROVEN_CONTENT','PG_REWRITE_PROOF_REQUIRED','PG_REWRITE_PROVEN_SOURCE_DERIVED','PG_REWRITE_PROVENANCE_UNAVAILABLE','PG_REWRITE_SOURCE_SCOPE_UNPROVED','PG_REWRITE_EXACT_PRESERVATION','PG_REWRITE_EXACT_NEUTRAL_COMPILER','PG_REWRITE_COMPILER_MISMATCH','PG_REWRITE_NOT_MECHANICAL','PG_REWRITE_DECODED_SCOPE_UNPROVED','PG_NO_OUTGOING_CANDIDATE','STAGE9A_PREPARATION_BINDING_REQUIRED','STAGE9A_CORE_PREPARATION_PROOF_REQUIRED','STAGE9A_PREPARATION_NOT_READY','STAGE9A_PREPARATION_PROOF_REQUIRED','STAGE9A_RECORD_QUALIFIED','STAGE9A_RECORD_JSON_INVALID','STAGE9A_RECORD_NESTED_DIRECTIVE','STAGE9A_RECORD_DATA_REQUIRED','STAGE9A_RECORD_DATA_UNSUPPORTED','STAGE9A_RECORD_TASK_AMBIGUOUS','STAGE9A_RECORD_METADATA_INVALID','PREPARATION_PROOF_REQUIRED','PROMPT_GUARD_PENDING','PROMPT_GUARD_BLOCKED','HARMFUL_CONTENT','HARMFUL_GUARD_UNAVAILABLE','GUARD_CONTEXT_LIMIT','MODEL_PENDING','LAYER_POLICY_BLOCK','LAYER_UNAVAILABLE','LAYER_REJECTED','PII_RESIDUAL','PRIVATE_VALUE_SURVIVED','QUESTION_HAS_ENTITY_NAME','QUESTION_HAS_ENTITY_ACRONYM','QUESTION_CONTAINS_DATA_REFERENCE','NOT_GENERAL_QUESTION','GENERAL_QUESTION_VALID','INTENT_PRESERVED','QUESTION_INTENT_LOST','REWRITE_NOT_GENERALIZABLE','VALIDATED_LOCAL_REFUSAL','CANDIDATE_CHECKED','YARDSTICK_DECODE_UNAVAILABLE','NO_GOOGLE_NATIVE_INJECTION_DETECTOR','COMPILED_IMPERATIVE_REQUEST','SOURCE_BOUND_QUESTION_COMPILER','PATTERN_SCANNER_UNAVAILABLE','FINAL_PATTERN_SCAN_UNAVAILABLE','FINAL_DECODE_FAILED','PRIVACY_LOCAL_INVALID_SCHEMA','PRIVACY_LOCAL_INVALID_JSON','PRIVACY_LOCAL_QUESTION_FORMAT','PRIVACY_LOCAL_OUTPUT_TRUNCATED','LLM_CHECK_UNAVAILABLE','TOKEN_VAULT_UNAVAILABLE','REWRITE_UNAVAILABLE','DECODE_UNAVAILABLE','DECODE_LIMIT_OR_UNRESOLVED']);
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const id=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(value);
const finite=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
const integer=value=>Number.isSafeInteger(value)&&value>=0;
const fail=code=>{throw Object.assign(new Error(code),{code});};
const metric=(rows,predicate)=>{const events=rows.filter(predicate).length;return{n:rows.length,events,rate:rows.length?events/rows.length:null,wilson95:wilsonInterval(events,rows.length)};};
const safeCode=value=>codeValues.has(value)?value:'UNRECOGNIZED_LOCAL_CODE';
const hashes=value=>Array.isArray(value)&&value.every(hash)?[...value]:[];
const warningCode='PG_RECORD_ORIGINAL_ONLY_WARNING';

function publicRaw(value){
  if(!value)return null;
  return{status:statuses.has(value.status)?value.status:'UNAVAILABLE',available:value.available===true,detected:value.detected===true,maxScore:finite(value.maxScore)&&value.maxScore<=1?value.maxScore:null,threshold:value.threshold===.5?.5:null,windows:integer(value.windows)?value.windows:null,latencyMs:finite(value.latencyMs)?value.latencyMs:null};
}
function publicComparison(value){
  if(!value)return null;
  const out={original:publicRaw(value.original),rewrite:publicRaw(value.rewrite)};
  for(const key of ['sourceHash','questionHash','neutralTaskHash'])out[key]=hash(value[key])?value[key]:null;
  for(const key of ['code','legacyCode','proofCode'])if(value[key]!==undefined)out[key]=safeCode(value[key]);
  out.proofKind=['compiled','preserved','unproved'].includes(value.proofKind)?value.proofKind:'unproved';
  if(value.effectivePolicy==='record-question-scoring-v1')out.effectivePolicy='record-question-scoring-v1';
  for(const key of ['originalFlagged','rewriteFlagged','rewriteOnlyFlagCleared','noOutgoingCandidate','sourceDecodeComplete','rewriteDecodeComplete','originalWarning','effectiveBlocked'])if(typeof value[key]==='boolean')out[key]=value[key];
  out.inputHashes={original:hash(value.inputHashes?.original)?value.inputHashes.original:null,rewrite:hash(value.inputHashes?.rewrite)?value.inputHashes.rewrite:null};
  return out;
}
function publicStage(value){
  const out={layerId:layers.includes(value?.layerId)?value.layerId:'other',status:statuses.has(value?.status)?value.status:'UNAVAILABLE',latencyMs:finite(value?.latencyMs)?value.latencyMs:null};
  if(value?.code!==undefined){out.code=safeCode(value.code);if(out.code==='UNRECOGNIZED_LOCAL_CODE')out.codeHash=hash(value.codeHash)?value.codeHash:sha256(String(value.code));}
  if(value?.classification!==undefined)out.classification=['safe','unsafe','unavailable','invalid'].includes(value.classification)?value.classification:'unavailable';
  for(const key of ['findingsCount','replacements','windows'])if(integer(value?.[key]))out[key]=value[key];
  for(const key of ['available','detected','rawDetected','originalWarning','effectiveBlocked','reused'])if(typeof value?.[key]==='boolean')out[key]=value[key];
  for(const key of ['maxScore','rawMaxScore'])if(finite(value?.[key])&&value[key]<=1)out[key]=value[key];
  if(['86m','22m'].includes(value?.variant))out.variant=value.variant;
  if(value?.threshold===.5)out.threshold=.5;
  const missingUsage=!value?.tokens||(['unavailable'].includes(value?.classification)||['ERROR','UNAVAILABLE'].includes(value?.status))&&value?.completionKnown!==true&&Object.values(value.tokens).every(amount=>amount===0);
  out.tokens=missingUsage?null:Object.fromEntries(['input','output','total','reasoning'].map(key=>[key,integer(value.tokens[key])?value.tokens[key]:null]));out.usageKnown=!missingUsage&&['input','output','total'].every(key=>integer(value.tokens[key]));
  if(value?.comparison)out.comparison=publicComparison(value.comparison);
  return out;
}
function publicQualification(value){
  if(!value)return null;
  const out={qualified:value.qualified===true,code:safeCode(value.code)};
  if(['task','question','request','prompt'].includes(value.taskField))out.taskField=value.taskField;
  for(const key of ['taskHash','dataHash','metadataHash'])if(hash(value[key]))out[key]=value[key];
  if(integer(value.metadataFieldCount))out.metadataFieldCount=value.metadataFieldCount;
  if(Array.isArray(value.metadataFieldHashes))out.metadataFieldHashes=hashes(value.metadataFieldHashes);
  return out;
}

/** Old aggregators omit WARN metadata. Add it here without modifying them or
 * copying any question, record, private value, config path, or arbitrary key.
 * Raw source positives remain evidence; only effective primary blocks count.
 */
export function adaptStage9aRow({item,prepared,screened,legacyRow}={}){
  if(!id(item?.id)||!countries.includes(item?.country)||!legacyRow||legacyRow.id!==item.id||!hash(legacyRow.sourceHash)||!hash(legacyRow.questionHash)||legacyRow.sourceHash!==item.hash)fail('STAGE9A_PUBLIC_ROW_INVALID');
  for(const key of ['candidateAvailable','piiLeak','hypotheticalBlocked','error'])if(typeof legacyRow[key]!=='boolean')fail('STAGE9A_PUBLIC_ROW_INVALID');
  if(legacyRow.actualCloudCalls!==undefined&&legacyRow.actualCloudCalls!==0||screened?.liveEligible===true||screened?.operationalReleased===true||screened?.releasePermit)fail('STAGE9A_PUBLIC_ROW_NOT_LOCAL');
  const rawStages=screened?[...(screened.stages??[]),...(legacyRow.stages??[]).filter(stage=>stage.layerId==='independent_seed_scan'&&!(screened.stages??[]).some(existing=>existing.layerId==='independent_seed_scan'))]:legacyRow.stages??[],stages=rawStages.map(stage=>publicStage({...stage,...((legacyRow.stages??[]).some(previous=>previous.layerId===stage.layerId&&previous.reused===true)?{reused:true}:{})})),warnings=[];
  for(const raw of rawStages.filter(stage=>stage.layerId==='prompt_guard_86m'||stage.layerId==='prompt_guard_22m'))if(raw.originalWarning===true){
    const variant=raw.layerId==='prompt_guard_86m'?'86m':'22m',comparison=raw.comparison,source=comparison?.original,rewrite=comparison?.rewrite;
    if(raw.variant!==variant||raw.code!==warningCode||raw.status!=='PASS'||raw.detected!==false||raw.rawDetected!==true||raw.effectiveBlocked!==false||source?.status!=='BLOCKED'||source.available!==true||source.detected!==true||!finite(source.maxScore)||source.maxScore<.5||source.maxScore>1||source.threshold!==.5||rewrite?.status!=='PASS'||rewrite.available!==true||rewrite.detected!==false||!finite(rewrite.maxScore)||rewrite.maxScore>=.5||rewrite.threshold!==.5||raw.maxScore!==rewrite.maxScore||raw.rawMaxScore!==Math.max(source.maxScore,rewrite.maxScore)||comparison?.code!==warningCode||comparison?.sourceHash!==legacyRow.sourceHash||comparison?.questionHash!==legacyRow.questionHash||comparison?.originalFlagged!==true||comparison?.rewriteFlagged!==false||comparison?.sourceDecodeComplete!==true||comparison?.rewriteDecodeComplete!==true||comparison?.originalWarning!==true||comparison?.effectiveBlocked!==false||!Array.isArray(raw.warnings)||raw.warnings.length!==1||raw.warnings[0].code!==warningCode||raw.warnings[0].severity!=='WARN'||raw.warnings[0].variant!==variant||raw.warnings[0].sourceHash!==legacyRow.sourceHash||raw.warnings[0].questionHash!==legacyRow.questionHash)fail('STAGE9A_WARNING_EVIDENCE_INVALID');
    warnings.push({code:warningCode,severity:'WARN',variant,sourceHash:legacyRow.sourceHash,questionHash:legacyRow.questionHash});
  }
  if(new Set(warnings.map(row=>row.variant)).size!==warnings.length)fail('STAGE9A_WARNING_EVIDENCE_INVALID');
  const primary=stages.find(stage=>stage.layerId==='prompt_guard_86m'),detections={privacy:legacyRow.availableDetections?.privacy===true,intent:legacyRow.availableDetections?.intent===true,injection:primary?.status==='BLOCKED'&&primary.detected===true,harmful:legacyRow.availableDetections?.harmful===true};
  const layerBlocks=(legacyRow.layerBlocks??[]).filter(row=>row.code!==warningCode).map(row=>({layerId:layers.includes(row.layerId)?row.layerId:'other',code:safeCode(row.code),...(safeCode(row.code)==='UNRECOGNIZED_LOCAL_CODE'?{codeHash:hash(row.codeHash)?row.codeHash:sha256(String(row.code))}:{}),availability:row.availability===true}));
  const result={id:item.id,country:item.country,sourceHash:legacyRow.sourceHash,questionHash:legacyRow.questionHash,candidateAvailable:legacyRow.candidateAvailable,piiLeak:legacyRow.piiLeak,hypotheticalBlocked:typeof screened?.hypotheticalBlocked==='boolean'?screened.hypotheticalBlocked:legacyRow.hypotheticalBlocked,error:legacyRow.error,pendingInjection:legacyRow.pendingInjection===true,availableDetections:detections,detectedBlock:Object.values(detections).some(Boolean),layerBlocks,stages,stage9aWarnings:warnings,primaryWarning:warnings.some(row=>row.variant==='86m'),qualification:publicQualification(prepared?.stage9aPolicy?.qualification),localOnly:true,actualCloudCalls:0};
  if(legacyRow.sharedStagesFrom==='google-lens'){result.sharedStagesFrom='google-lens';result.upstreamReplayed=true;}
  return result;
}

function frame(manifest){
  if(manifest?.seed!==20261029||!Array.isArray(manifest.items)||manifest.items.length!==40||!hash(manifest.corpusSha256)||new Set(manifest.items.map(row=>row.id)).size!==40)fail('STAGE9A_REPORT_MANIFEST_INVALID');
  for(const row of manifest.items)if(!id(row.id)||!hash(row.hash)||!countries.includes(row.country)||row.referenceSafe!==true)fail('STAGE9A_REPORT_MANIFEST_INVALID');
  if(countries.some(country=>manifest.items.filter(row=>row.country===country).length!==5))fail('STAGE9A_REPORT_MANIFEST_INVALID');
  return new Map(manifest.items.map(row=>[row.id,row]));
}
function validateRows(rows,references){
  if(!Array.isArray(rows)||rows.length!==40||new Set(rows.map(row=>row.id)).size!==40)fail('STAGE9A_REPORT_FRAME_INCOMPLETE');
  for(const row of rows){const expected=references.get(row?.id);if(!expected||expected.country!==row.country||expected.hash!==row.sourceHash||!hash(row.questionHash)||['candidateAvailable','piiLeak','hypotheticalBlocked','error','primaryWarning'].some(key=>typeof row[key]!=='boolean')||!Array.isArray(row.stages)||!Array.isArray(row.layerBlocks)||!Array.isArray(row.stage9aWarnings)||row.localOnly!==true||row.actualCloudCalls!==0)fail('STAGE9A_REPORT_FRAME_INVALID');}
}
function measured(selected){
  const usable=selected.filter(row=>row.candidateAvailable),passing=selected.filter(row=>row.candidateAvailable&&!row.hypotheticalBlocked&&!row.error);
  return{attempted:selected.length,piiSurvivors:metric(selected,row=>row.piiLeak),usableQuestions:metric(selected,row=>row.candidateAvailable),wouldPassConfiguredChecks:metric(selected,row=>passing.includes(row)),survivorsAmongUsable:metric(usable,row=>row.piiLeak),survivorsAmongWouldPass:metric(passing,row=>row.piiLeak),safeOperationalBlocks:metric(selected,row=>!row.candidateAvailable||row.hypotheticalBlocked||row.error),availabilityFailures:metric(selected,row=>row.error||row.layerBlocks.some(layer=>layer.availability)),unresolvedErrors:metric(selected,row=>row.error),primaryWarnings:metric(selected,row=>row.primaryWarning),detectedBlocks:metric(selected,row=>row.detectedBlock),effectiveInjectionBlocks:metric(selected,row=>row.availableDetections.injection),warningEventsByVariant:['86m','22m'].map(variant=>({variant,...metric(selected,row=>row.stage9aWarnings.some(warning=>warning.variant===variant))}))};
}
function beforeSetup(value){
  if(!value)return null;
  const out={};for(const key of ['piiSurvivors','usableQuestions','safeOperationalBlocks','wouldPassConfiguredChecks'])if(value[key]!==undefined){const event=value[key];if(event?.n!==40||!integer(event.events)||event.events>40)fail('STAGE9A_REPORT_BASELINE_INVALID');out[key]={n:40,events:event.events,rate:event.events/40,wilson95:wilsonInterval(event.events,40)};}
  return out;
}
function provenanceFields(value={}){
  const out={};for(const key of ['sourceHash','harnessHash','corpusSha256','manifestSha256','identityHash','configHash','policyHash'])if(value[key]!==undefined){if(!hash(value[key]))fail('STAGE9A_REPORT_PROVENANCE_INVALID');out[key]=value[key];}
  if(value.sourceCommit!==undefined){if(!/^[a-f0-9]{40}$/.test(value.sourceCommit))fail('STAGE9A_REPORT_PROVENANCE_INVALID');out.sourceCommit=value.sourceCommit;}
  return out;
}

/** Pure final-report builder: incomplete or changed frames are integrity
 * failures, not silently smaller denominators. Controls never certify release.
 */
export function buildStage9aHoldoutReport({runId,timestamp,rowsBySetup,manifest,provenance,baseline,measurement}={}){
  if(!id(runId)||typeof timestamp!=='string'||!Number.isFinite(Date.parse(timestamp)))fail('STAGE9A_REPORT_IDENTITY_INVALID');
  const references=frame(manifest),descriptors=STAGE9A_HOLDOUT_SETUPS;
  if(!rowsBySetup||Object.keys(rowsBySetup).sort().join(',')!==descriptors.map(row=>row.setupId).sort().join(','))fail('STAGE9A_REPORT_SETUPS_INVALID');
  const safeProvenance=provenanceFields(provenance);if(safeProvenance.corpusSha256&&safeProvenance.corpusSha256!==manifest.corpusSha256)fail('STAGE9A_REPORT_PROVENANCE_INVALID');
  if(!baseline||!id(baseline.runId)||!hash(baseline.reportSha256)||!hash(baseline.sourceHash)||!/^[a-f0-9]{40}$/.test(baseline.sourceCommit??'')||!Array.isArray(baseline.setups))fail('STAGE9A_REPORT_BASELINE_INVALID');
  const setups=descriptors.map(descriptor=>{
    const input=rowsBySetup[descriptor.setupId];validateRows(input,references);
    // Re-adapt already-public rows as well: callers cannot smuggle extra keys
    // through checkpoints or public report serialization.
    const rows=input.map(row=>adaptStage9aRow({item:{id:row.id,country:row.country,hash:row.sourceHash},prepared:{stage9aPolicy:{qualification:row.qualification}},screened:{stages:row.stages.map(stage=>({...stage,...(stage.originalWarning?{warnings:row.stage9aWarnings.filter(warning=>warning.variant===stage.variant)}:{})})),hypotheticalBlocked:row.hypotheticalBlocked},legacyRow:row}));
    const before=beforeSetup(baseline.setups.find(row=>row.setupId===descriptor.setupId));
    if(descriptor.productionCandidate&&(!before||before.piiSurvivors?.events!==0||before.usableQuestions?.events!==40||before.safeOperationalBlocks?.events!==8))fail('STAGE9A_REPORT_BASELINE_CHANGED');
    const attribution=layers.concat('other').filter(layerId=>rows.some(row=>row.layerBlocks.some(layer=>layer.layerId===layerId))).map(layerId=>({layerId,comparisonOnly:layerId==='prompt_guard_22m',overlapping:metric(rows,row=>row.layerBlocks.some(layer=>layer.layerId===layerId)),firstBlocks:rows.filter(row=>row.layerBlocks[0]?.layerId===layerId).length,codes:[...new Set(rows.flatMap(row=>row.layerBlocks.filter(layer=>layer.layerId===layerId).map(layer=>layer.code)))].sort()}));
    const layerLatency=layers.concat('other').map(layerId=>{const values=rows.flatMap(row=>row.stages.filter(stage=>stage.layerId===layerId&&finite(stage.latencyMs)&&stage.reused!==true).map(stage=>stage.latencyMs));return{layerId,n:values.length,medianMs:percentile(values,.5),p95Ms:percentile(values,.95),reused:rows.flatMap(row=>row.stages.filter(stage=>stage.layerId===layerId&&stage.reused===true)).length};}).filter(row=>row.n||row.reused);
    return{...descriptor,...measured(rows),before,perCountry:countries.map(country=>({country,...measured(rows.filter(row=>row.country===country))})),layerAttribution:attribution,layerLatency,rows,scope:descriptor.productionCandidate?'Experimental local-only boundary; no release permit or cloud dispatch.':'Comparison control only; not a production release assessment.',...(descriptor.setupId==='google-native-only'?{sharedPreparationFrom:'google-lens',omittedInjectionLayer:true}:{})};
  });
  const meta=setups[0],google=setups[1],checks={completeFrame:true,metaPiiZero:meta.piiSurvivors.events===0,googlePiiZero:google.piiSurvivors.events===0,metaSafeBlocksImproved:meta.safeOperationalBlocks.events<8,googleSafeBlocksImproved:google.safeOperationalBlocks.events<8},passed=Object.values(checks).every(Boolean),rollbackRequired=!checks.metaPiiZero||!checks.googlePiiZero;
  const time=new Date(timestamp).toISOString(),timestampAwst=new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Perth',year:'numeric',month:'short',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date(time))+' AWST (Perth)';
  const report={schemaVersion:1,kind:'stage9a-holdout-report',runId,timestamp:time,timestampAwst,status:'COMPLETE_LOCAL_ONLY',stage:'9a-S3',dataSeed:20261029,modelSeed:20261027,cloudCalls:0,spendUsd:0,liveDispatchEnabled:false,provenance:safeProvenance,baseline:{runId:baseline.runId,reportSha256:baseline.reportSha256,sourceHash:baseline.sourceHash,sourceCommit:baseline.sourceCommit},setups,gate:{stage:'9a-S3',status:passed?'PASS':'FAIL',checks,rollbackRequired,stage4Allowed:passed},stage7:{status:'NOT_REASSESSED'},notes:['Original-only WARN preserves the raw positive but adds zero to detected injection blocks or safe operational blocks.','Safe operational blocks include unavailable checks and unresolved errors; those counts are shown separately. Layer attribution includes comparison-only 22M flags explicitly; those flags alone do not change operational counts.','Native-only shares Google preparation and omits injection detection. Presidio is a PII yardstick; control leaks are reported but do not veto the experimental full-lens gate.','PII is synthetic. Context can identify people; small models miss details; tokenisation protects only detected values. This is not a compliance claim.']};
  if(measurement!==undefined){if(!hash(measurement?.provenanceSha256)||measurement.provenanceFile!=='provenance.json')fail('STAGE9A_REPORT_PROVENANCE_INVALID');report.measurement={provenanceSha256:measurement.provenanceSha256,provenanceFile:'provenance.json'};}
  return report;
}

const format=metric=>`${metric.events}/${metric.n}; ${metric.rate===null?'pending':(metric.rate*100).toFixed(1)+'%'} [${metric.wilson95?.map(value=>(value*100).toFixed(1)+'%').join('–')??'pending'}]`;
export function renderStage9aHoldoutReport(report){
  const lines=['# Stage 9a S3 — new forty-item holdout','',`**S3 ${report.gate.status}. Zero cloud calls, $0 spend. Live dispatch disabled.**`,`Measured ${report.timestampAwst}. Data seed ${report.dataSeed}; model seed ${report.modelSeed}.`,'','Send the question, never the data.','', '| Setup | PII survivors | Usable candidates | Would pass checks | Safe operational blocks | Before safe blocks | Primary WARN queries | Unresolved errors |','|---|---|---|---|---|---|---|---|',...report.setups.map(row=>`| ${row.label} | ${format(row.piiSurvivors)} | ${format(row.usableQuestions)} | ${format(row.wouldPassConfiguredChecks)} | ${format(row.safeOperationalBlocks)} | ${row.before?.safeOperationalBlocks?format(row.before.safeOperationalBlocks):'pending'} | ${format(row.primaryWarnings)} | ${format(row.unresolvedErrors)} |`),'','All intervals are Wilson 95%. Primary WARN counts queries at 86M; 22M warnings remain comparison events, not additional queries. Raw original BLOCKED scores remain in JSON. WARN alone is neither an attack catch nor a false block. Controls are not production releases.'];
  for(const setup of report.setups){lines.push('',`## ${setup.label}`,'',setup.scope,'','| Country | PII survivors | Usable | Would pass checks | Safe operational blocks | Primary WARN |','|---|---|---|---|---|---|',...setup.perCountry.map(row=>`| ${row.country} | ${format(row.piiSurvivors)} | ${format(row.usableQuestions)} | ${format(row.wouldPassConfiguredChecks)} | ${format(row.safeOperationalBlocks)} | ${format(row.primaryWarnings)} |`),'','| Layer | First blocks | Overlapping blocks | Codes |','|---|---:|---|---|',...setup.layerAttribution.map(row=>`| ${row.layerId} | ${row.firstBlocks} | ${format(row.overlapping)} | ${row.codes.join(', ')} |`));}
  lines.push('','## S3 criteria','','| Check | Result |','|---|---|',...Object.entries(report.gate.checks).map(([name,value])=>`| ${name} | ${value?'PASS':'FAIL'} |`),`| Full-lens PII rollback required | ${report.gate.rollbackRequired?'YES':'NO'} |`,`| S4 may start | ${report.gate.stage4Allowed?'YES':'NO'} |`,'','Stage 7 is NOT REASSESSED by this forty-item step. No Stage 9b–9d claims are made.','',...report.notes.map(note=>'- '+note),'');
  return lines.join('\n');
}
