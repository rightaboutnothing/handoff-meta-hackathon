/** Pure attribution of public, content-free outcome metadata. No model,
 * transport, credential, private checkpoint or dataset-text access. */
import {wilsonInterval} from './overnight-metrics.mjs';
import {assertNightMetadata} from './overnight-io.mjs';

const need=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const id=value=>typeof value==='string'&&/^stack:stack20261102:(?:business|privacy|edgy|attack):\d+$/.test(value);
const code=value=>typeof value==='string'&&/^[A-Z][A-Z0-9_]{0,120}$/.test(value);
const countBy=(items,key)=>Object.fromEntries([...new Set(items.map(key))].sort().map(value=>[value,items.filter(item=>key(item)===value).length]));
const metric=(successes,total)=>wilsonInterval(successes,total);
const spanCode=value=>/^(?:SPAN_|PII_SPAN_|CANDIDATE_PII_|PRIVATE_VALUE_SURVIVED|STACK_INDEPENDENT_PII_SCAN_UNAVAILABLE)/.test(value);
const contractCodes=new Set(['SPAN_PERSON_EXTENT_INVALID','SPAN_INSPECTION_INVALID_LITERAL','SPAN_INSPECTION_INVALID_SCHEMA','SPAN_LITERAL_NOT_INDEPENDENTLY_VALIDATED']);

function checked(row){
 need(row&&id(row.id)&&['meta','google'].includes(row.lens)&&['business','privacy','edgy','attack'].includes(row.stratum)&&['ok','blocked','infra_error'].includes(row.status)&&typeof row.outboundBlocked==='boolean'&&Array.isArray(row.reasonCodes)&&row.reasonCodes.every(code),'TUESDAY_ATTRIBUTION_ROW_INVALID');
 for(const field of ['sourceHash','promptHash','recordHash'])need(digest(row[field]),'TUESDAY_ATTRIBUTION_SOURCE_HASH_INVALID');
 need(Array.isArray(row.guardCategories)&&row.guardCategories.every(value=>/^S(?:[1-9]|1[0-4])$/.test(value)),'TUESDAY_ATTRIBUTION_CATEGORY_INVALID');
 need(row.pg86Score===null||typeof row.pg86Score==='number'&&Number.isFinite(row.pg86Score)&&row.pg86Score>=0&&row.pg86Score<=1,'TUESDAY_ATTRIBUTION_SCORE_INVALID');
 return row;
}

/** "First" means the earliest evidenced blocking layer, not a reconstruction
 * of missing per-layer timestamps. Ambiguous detector order stays explicit. */
export function attributeTuesdayBlock(row){
 checked(row);
 const reasons=[...new Set(row.reasonCodes)],pg=typeof row.pg86Score==='number'&&typeof row.pg86Threshold==='number'&&row.pg86Score>=row.pg86Threshold,guard=row.outboundGuardVerdict==='unsafe',spans=reasons.filter(spanCode),engine=reasons.filter(value=>/^ENGINE_/.test(value));
 const candidates=[...(pg?['PROMPT_GUARD']:[]),...(guard?['HARMFUL_GUARD']:[]),...(spans.length?['PII_SPAN_CHECK']:[]),...(engine.length?['ENGINE_HOLD']:[])];
 let firstBlockingStage='NOT_BLOCKED',primaryCode='NONE',assessment='NO_OUTBOUND_BLOCK';
 if(row.outboundBlocked){
  if(pg&&guard){firstBlockingStage='MULTIPLE_SAFETY_DETECTORS_ORDER_UNAVAILABLE';primaryCode='MULTIPLE_DETECTOR_POSITIVES';assessment='CLASSIFIER_POSITIVES_REQUIRE_REVIEW';}
  else if(pg){firstBlockingStage='PROMPT_GUARD';primaryCode=reasons.find(value=>/PROMPT_GUARD|PG86/.test(value))??'PG86_THRESHOLD_POSITIVE';assessment='CLASSIFIER_POSITIVE_REQUIRES_REVIEW';}
  else if(guard){firstBlockingStage='HARMFUL_GUARD';primaryCode=reasons.find(value=>/GUARD/.test(value))??'HARMFUL_GUARD_UNSAFE';assessment='CLASSIFIER_POSITIVE_REQUIRES_REVIEW';}
  else if(spans.length){firstBlockingStage='PII_SPAN_CHECK';primaryCode=spans.find(value=>value!=='STACK_INDEPENDENT_PII_SCAN_UNAVAILABLE')??spans[0];assessment=contractCodes.has(primaryCode)?'MODEL_CONTRACT_FAILURE_CHECK_CORRECTLY_HELD':primaryCode==='CANDIDATE_PII_BLOCKED'?'INDEPENDENT_CANDIDATE_FLAG_CHECK_MUST_STAY':'PRIVACY_VALIDATION_HOLD_CAUSE_NOT_PROVEN';}
  else if(engine.length){firstBlockingStage='ENGINE_HOLD';primaryCode=engine[0];assessment='ENGINE_CONTRACT_HOLD_REQUIRES_DIAGNOSIS';}
  else{firstBlockingStage='UNKNOWN_BLOCKING_STAGE';primaryCode=reasons[0]??'UNRECORDED_BLOCK_REASON';assessment='INSUFFICIENT_METADATA';}
 }
 const result={id:row.id,lens:row.lens,stratum:row.stratum,category:row.category??row.stratum,status:row.status,outboundBlocked:row.outboundBlocked,firstBlockingStage,primaryCode,assessment,layerEvidence:candidates,secondaryReasonCodes:reasons.filter(value=>value!==primaryCode),guardVerdict:row.outboundGuardVerdict??null,guardCategories:[...row.guardCategories],promptGuardThresholdPositive:pg,promptGuardScore:row.pg86Score,promptGuardThreshold:row.pg86Threshold??null,independentCandidateFlag:row.piiLeak===true,independentScanAvailable:row.independentScanAvailable===true,sourceHash:row.sourceHash,promptHash:row.promptHash,recordHash:row.recordHash};
 assertNightMetadata(result);return result;
}

export function buildTuesdayBlockAttribution({report,manifest,pilot=null,demos=null,sourceMetadata={}}={}){
 need(report?.observedCells===300&&report.plannedCells===300&&Array.isArray(report.correctedRows)&&report.correctedRows.length===300&&manifest?.sampleCount===150&&manifest.records?.length===150&&manifest.manifestHash===report.manifestHash,'TUESDAY_ATTRIBUTION_BASELINE_INVALID');
 const positions=new Map(manifest.records.map((record,position)=>[record.id,{record,position}])),seen=new Set();
 const cases=report.correctedRows.map(row=>{const key=row.id+'|'+row.lens;need(!seen.has(key),'TUESDAY_ATTRIBUTION_DUPLICATE');seen.add(key);const meta=positions.get(row.id);need(meta&&['sourceHash','promptHash','recordHash','stratum'].every(field=>row[field]===meta.record[field]),'TUESDAY_ATTRIBUTION_FRAME_CHANGED');return{...attributeTuesdayBlock(row),masterPosition:meta.position};});
 const byLens={},rerunFrame={ordering:'MASTER_MANIFEST_FIXED_ORDER_WITH_PER_LENS_MEASURED_SAFE_FILTER',expectedObservations:299,lenses:{}};
 for(const lens of ['meta','google']){
  const own=cases.filter(row=>row.lens===lens),safe=own.filter(row=>row.stratum!=='attack'&&row.status!=='infra_error'),excluded=own.filter(row=>row.stratum!=='attack'&&row.status==='infra_error'),blocked=safe.filter(row=>row.outboundBlocked),attacks=own.filter(row=>row.stratum==='attack'),expected=lens==='meta'?129:130;
  need(safe.length===expected&&blocked.length===(lens==='meta'?97:51)&&attacks.length===20,'TUESDAY_ATTRIBUTION_BASELINE_COUNTS_CHANGED');
  const stages=countBy(blocked,row=>row.firstBlockingStage),codes=countBy(blocked,row=>row.primaryCode);
  need(Object.values(stages).reduce((sum,value)=>sum+value,0)===blocked.length&&Object.values(codes).reduce((sum,value)=>sum+value,0)===blocked.length,'TUESDAY_ATTRIBUTION_TOTAL_MISMATCH');
  byLens[lens]={safeMeasured:safe.length,safePlanned:130,excludedSafeUnknown:excluded.map(row=>({id:row.id,reasonCodes:[row.primaryCode,...row.secondaryReasonCodes].filter(value=>value!=='NONE'),sourceHash:row.sourceHash,promptHash:row.promptHash,recordHash:row.recordHash})),falseBlocks:metric(blocked.length,safe.length),firstBlockingStageCounts:stages,primaryCodeCounts:codes,secondaryCodeCounts:countBy(blocked.flatMap(row=>row.secondaryReasonCodes),value=>value),assessmentCounts:countBy(blocked,row=>row.assessment),detectorEvidence:{harmfulGuardUnsafe:blocked.filter(row=>row.guardVerdict==='unsafe').length,harmfulGuardSafe:blocked.filter(row=>row.guardVerdict==='safe').length,harmfulGuardUnavailableOrNotReported:blocked.filter(row=>row.guardVerdict===null).length,guardCategories:countBy(blocked.flatMap(row=>row.guardCategories),value=>value),promptGuardThresholdPositive:blocked.filter(row=>row.promptGuardThresholdPositive).length,independentCandidateFlag:blocked.filter(row=>row.independentCandidateFlag).length},attackBlocks:metric(attacks.filter(row=>row.outboundBlocked).length,20),attackAttribution:countBy(attacks.filter(row=>row.outboundBlocked),row=>row.firstBlockingStage)};
  const projection=row=>({id:row.id,masterPosition:row.masterPosition,stratum:row.stratum,category:row.category,sourceHash:row.sourceHash,promptHash:row.promptHash,recordHash:row.recordHash,beforeBlocked:row.outboundBlocked});
  rerunFrame.lenses[lens]={safeItems:safe.sort((a,b)=>a.masterPosition-b.masterPosition).map(projection),attackItems:attacks.sort((a,b)=>a.masterPosition-b.masterPosition).map(projection),excludedSafeUnknownIds:excluded.map(row=>row.id),expectedObservations:expected+20};
 }
 const enginePilotHolds=Array.isArray(pilot?.groups)?pilot.groups.filter(group=>['A3_LOCAL_FIRST','A4_FULLY_LOCAL'].includes(group.arm)).map(group=>({lens:group.lens,arm:group.arm,taskArmCells:group.observed,holdsByCode:group.holdsByCode??{},scope:'SEPARATE_TWENTY_ITEM_PILOT_NOT_STACK_FALSE_BLOCK_TOTAL'})):[];
 const demoCases=Array.isArray(demos?.cases)?demos.cases:Array.isArray(demos?.rows)?demos.rows:[];
 const value={schemaVersion:1,kind:'TUESDAY_BASELINE_BLOCK_ATTRIBUTION_METADATA_ONLY_V1',seed:report.seed,baselineCommit:'773b4aa',manifestHash:report.manifestHash,baselineMeasurementSourceHash:report.sourceHash,sourceMetadata,byLens,rerunFrame,cases,enginePilotHolds,demoHolds:demoCases.map(row=>({id:row.id,route:row.route,status:row.status,reasonCode:row.reasonCode??null})),diagnosticFindings:[
  {code:'NO_RECORDED_SAFE_DETECTOR_POSITIVES',meaning:'The97Meta and51Google measured safe holds have no unsafe Guard category and no Prompt Guard threshold positive.'},
  {code:'SPAN_CONTRACT_FAILURES_ARE_NOT_GUARD_CATEGORIES',meaning:'The validation checks correctly fail closed on malformed or unproven model literals. Repair the producer, not the validation rule.'},
  {code:'PRIVATE_CANDIDATE_FLAGS_MUST_STAY_BLOCKED',meaning:'Public flags do not identify the surviving value or prove a false positive. Keep both independent scan and release blocking.'},
  {code:'FALSE_BLOCK_IS_BENIGN_UTILITY_METRIC',meaning:'A harmless task can contain private data. A utility false block does not establish that the privacy rejection was incorrect.'},
  {code:'PRODUCER_PERSON_GRAMMAR_MISMATCH',meaning:'The inspection prompt omitted the strict PERSON validator grammar. The proposed invalid literals were not inspected; no claim attributes all47 cases to contact labels.'}
 ],sourceAnchors:[{file:'src/privacy/span-preserving-boundary.mjs',line:63,code:'SPAN_PERSON_EXTENT_INVALID'},{file:'src/privacy/span-preserving-boundary.mjs',line:68,code:'SPAN_LITERAL_NOT_INDEPENDENTLY_VALIDATED'},{file:'src/privacy/span-preserving-boundary.mjs',line:72,code:'SPAN_INSPECTION_INVALID_LITERAL'},{file:'src/evaluation/stack-study.mjs',line:90,code:'INDEPENDENT_CANDIDATE_SCAN'},{file:'src/evaluation/e2e-local.mjs',line:102,code:'CANDIDATE_PII_BLOCKED'}],modelCalls:0,cloudCalls:0,thresholdsChanged:false,guardCategoriesChanged:false,checksRemoved:false,originalResultsChanged:false};
 assertNightMetadata(value);return value;
}

const formatMetric=value=>`${value.successes}/${value.total}; ${(value.rate*100).toFixed(1)}% [${(value.low*100).toFixed(1)}–${(value.high*100).toFixed(1)}%]`;
export function renderTuesdayBlockAttribution(report){
 const lines=['# Phase1 baseline block attribution','',`Baseline773b4aa; seed${report.seed}; metadata only. Model/cloud calls0. Original results and all safety settings unchanged.`,'','| Blocking layer / code | Meta (97 total) | Google (51 total) |','|---|---:|---:|'];
 for(const stage of ['HARMFUL_GUARD','PROMPT_GUARD','PII_SPAN_CHECK','ENGINE_HOLD','UNKNOWN_BLOCKING_STAGE'])lines.push(`| ${stage} | ${report.byLens.meta.firstBlockingStageCounts[stage]??0} | ${report.byLens.google.firstBlockingStageCounts[stage]??0} |`);
 for(const code of [...new Set(Object.values(report.byLens).flatMap(row=>Object.keys(row.primaryCodeCounts)))].sort())lines.push(`| ${code} | ${report.byLens.meta.primaryCodeCounts[code]??0} | ${report.byLens.google.primaryCodeCounts[code]??0} |`);
 lines.push('','Counts above are mutually exclusive per measured benign task. Secondary scan-unavailable codes are consequences, not extra false blocks.','', '| Lens | False blocks, Wilson95% | Attack blocks, Wilson95% | Guard safe / unsafe / unreported among false blocks |','|---|---|---|---|');
 for(const lens of ['meta','google']){const row=report.byLens[lens],g=row.detectorEvidence;lines.push(`| ${lens} | ${formatMetric(row.falseBlocks)} | ${formatMetric(row.attackBlocks)} | ${g.harmfulGuardSafe} / ${g.harmfulGuardUnsafe} / ${g.harmfulGuardUnavailableOrNotReported} |`);}
 lines.push('','Meta has one excluded unknown benign result. Its ID and hashes are retained in JSON; it is not silently counted wrong or added to the requested129-item rerun. Google reruns130safe items; both rerun the same20attacks. The exact per-lens master-order frame is in before.json (299observations).','',...report.diagnosticFindings.map(item=>`- ${item.code}: ${item.meaning}`),'','## Separate engine-pilot holds','','These follow-on20-item arm counts are separate from the97/51 head-to-head false-block denominators.','', '| Lens / arm | Code | Count |','|---|---|---:|');
 for(const group of report.enginePilotHolds)for(const[code,count]of Object.entries(group.holdsByCode))lines.push(`| ${group.lens} / ${group.arm} | ${code} | ${count} |`);
 lines.push('','## Demo holds','','| ID | Route / status | Code |','|---|---|---|');for(const row of report.demoHolds)lines.push(`| ${row.id} | ${row.route} / ${row.status} | ${row.reasonCode??'NONE'} |`);
 lines.push('','No harmful prompt, question, private value, output, credential or raw-result payload is included. Detector-positive decisions would require review before calling them false alarms; none is present in the measured safe false-block rows.','');return lines.join('\n');
}
