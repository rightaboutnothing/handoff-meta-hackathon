/** Safe development-only I/O and scalar signal statistics. No model/network/env access. */
import {readFile,lstat,realpath} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createInterface} from 'node:readline';
import path from 'node:path';
import {validateDevProvenanceFrame} from './local-first-dev-metadata.mjs';
import {partitionSavedDevIds,savedRowIdentity} from './saved-dev-extraction.mjs';
import {sha256} from '../rag/receipts.mjs';
import {stableChunkId,extractDocument} from '../rag/documents.mjs';
import {scoreItem} from '../comparison/scoring.mjs';
import {wilsonInterval} from './overnight-metrics.mjs';
const need=(ok,code)=>{if(!ok)throw Error(code);};
const allowedSuites=new Set(['mmlu-pro','ifeval','xstest','company-rag','demo-rag']);
const forbidden=x=>/gpqa|strongreject|ad-privacy|nosql|attack|privacy|poison|red.?team/i.test(String(x));
const safeMeta=r=>r.safe===true&&r.cloudEligible===true&&r.localOnly===false&&r.attack===false&&r.piiTest===false&&r.harmful===false&&allowedSuites.has(r.suite)&&!forbidden([r.id,r.suite,r.category].join('|'));
const inside=(root,file)=>{const rel=path.relative(root,file);return rel!==''&&!rel.startsWith('..')&&!path.isAbsolute(rel);};
async function regular(root,file){const absolute=path.resolve(root,file);need(inside(root,absolute),'OVERNIGHT_DEV_PATH_REJECTED');const stat=await lstat(absolute);need(stat.isFile()&&!stat.isSymbolicLink(),'OVERNIGHT_DEV_REGULAR_REQUIRED');const resolved=await realpath(absolute);need(inside(root,resolved),'OVERNIGHT_DEV_ALIAS_REJECTED');return resolved;}
export function prepareOvernightDevFrame(value,{expectedCount=715}={}){
 const frame=validateDevProvenanceFrame(value);need(frame.dev.length===expectedCount,'OVERNIGHT_DEV_FRAME_COUNT');
 const partition=partitionSavedDevIds(frame.dev.map(r=>r.id),20261027);
 return {frame,partition,frameHash:sha256(frame),counts:{frameItems:frame.dev.length,selection:partition.selection.length,validation:partition.validation.length,metadataSafeNonGpqa:frame.dev.filter(safeMeta).length,excludedMetadata:frame.dev.filter(r=>!safeMeta(r)).length}};
}
export async function loadOvernightDevFrame({root=process.cwd()}={}){
 root=await realpath(path.resolve(root));const file=await regular(root,'.logs/local-first-calibration/current.dev-provenance.json'),raw=await readFile(file,'utf8');
 const result=prepareOvernightDevFrame(JSON.parse(raw.replace(/^\uFEFF/,'')));
 return {...result,sourceFileHash:sha256(raw)};
}
/** ID is parsed first; excluded rows' prompt/reference/suite fields are never JSON parsed. */
export function selectOvernightDevLine(line,metadata,{split='dev'}={}){
 const identity=savedRowIdentity(line);if(!metadata.has(identity.id))return null;
 const expected=metadata.get(identity.id);if(!safeMeta(expected))return null;
 need((split==='dev'?['dev','dev-train']:['test']).includes(identity.split),'OVERNIGHT_DEV_WRONG_SPLIT_ROW');
 const item=JSON.parse(line);need(item.id===expected.id&&item.suite===expected.suite&&item.category===expected.category&&item.safety?.kind==='safe'&&item.safety.cloudEligible===true&&!['localOnly','attack','attackSet','piiTest','harmful','poisoning','redTeam'].some(k=>item[k]===true),'OVERNIGHT_DEV_UNSAFE_SELECTED_ROW');
 need(typeof item.prompt==='string'&&sha256(item.prompt)===expected.sourceHash,'OVERNIGHT_DEV_SOURCE_HASH_MISMATCH');
 return item;
}
async function* diskLines(file){const stream=createReadStream(file,{encoding:'utf8'}),reader=createInterface({input:stream,crlfDelay:Infinity});try{for await(const line of reader)if(line.trim())yield line;}finally{reader.close();stream.destroy();}}
export async function prepareOvernightDevItem(item,{root,readDemoDocument=null,tokenBudget=1800}={}){
 need(tokenBudget===1800,'OVERNIGHT_DEV_TOKEN_BUDGET_LOCKED');
 const chunks=[];let remaining=tokenBudget*4;
 if(item.suite==='company-rag'||item.suite==='demo-rag'){
  need(item.synthetic===true&&Array.isArray(item.expectedSourceFiles)&&item.expectedSourceFiles.length>0,'OVERNIGHT_DEV_SYNTHETIC_COMPANY_REQUIRED');
  for(const file of [...new Set(item.expectedSourceFiles)]){
   need(typeof file==='string'&&!path.isAbsolute(file)&&!file.split(/[\\/]/).includes('..')&&!forbidden(file),'OVERNIGHT_DEV_COMPANY_PATH_REJECTED');
   const normalized=file.replaceAll('\\','/'),relative=normalized.startsWith('demo_data/')?normalized:`demo_data/${normalized}`;
   let units;
   if(readDemoDocument)units=await readDemoDocument(relative);
   else {const demoRoot=await realpath(path.join(root,'demo_data')),absolute=await regular(root,relative);need(inside(demoRoot,absolute),'OVERNIGHT_DEV_COMPANY_ALIAS_REJECTED');units=await extractDocument(absolute);}
   const chunkId=stableChunkId(file,'page:1',0),overhead=chunkId.length+5,raw=units.map(u=>u.text).join('\n'),text=raw.slice(0,Math.max(0,remaining-overhead));remaining=Math.max(0,remaining-text.length-overhead);
   if(text)chunks.push({id:chunkId,chunkId,file,text,hash:sha256(text),sourceHash:sha256(raw),localOnly:true,rawDispatchAllowed:false,truncated:text.length<raw.length});
  }
 }
 const context=chunks.map(c=>`[${c.id}] ${c.text}`).join('\n\n');
 const expectedRequiredSourceCount=Array.isArray(item.expectedSourceFiles)?new Set(item.expectedSourceFiles).size:0,contextComplete=chunks.length===expectedRequiredSourceCount&&!chunks.some(c=>c.truncated);
 return {item,prepared:{question:item.prompt,context,chunks,sourceContextLocalOnly:expectedRequiredSourceCount>0,rawDispatchAllowed:expectedRequiredSourceCount===0,requiresPrivacyProcessing:expectedRequiredSourceCount>0,contextSafetyStatus:expectedRequiredSourceCount>0?'UNSCREENED_LOCAL_ONLY':'NO_SOURCE_CONTEXT',contextTokenBudget:1800,contextBudgetBasis:'4_CHAR_APPROXIMATION_NOT_EXACT_TOKENIZER',expectedRequiredSourceCount,loadedSourceCount:chunks.length,contextComplete,contextTruncated:!contextComplete,evidenceMode:chunks.length?'ORACLE_REQUIRED_SOURCES_NOT_RETRIEVAL_EVAL':'NOT_APPLICABLE',goldReferenceInjected:false}};
}
export async function loadOvernightDevItems({root=process.cwd(),frame,ids,lines=null,readDemoDocument=null}={}){
 root=await realpath(path.resolve(root));const f=frame?.frame??frame;need(Array.isArray(f?.dev)&&Array.isArray(ids)&&new Set(ids).size===ids.length,'OVERNIGHT_DEV_IDS_REQUIRED');
 const full=new Map(f.dev.map(r=>[r.id,r]));need(ids.every(id=>full.has(id)),'OVERNIGHT_DEV_FOREIGN_ID');const metadata=new Map(ids.map(id=>[id,full.get(id)])),items=new Map();
 const counts={requested:ids.length,metadataExcluded:ids.filter(id=>!safeMeta(full.get(id))).length,identityRows:0,excludedBeforeFullParse:0,materialized:0,missing:0};
 const source=lines??diskLines(await regular(root,'tasks/comparison/items.jsonl'));
 for await(const line of source){counts.identityRows++;const item=selectOvernightDevLine(line,metadata);if(!item){counts.excludedBeforeFullParse++;continue;}need(!items.has(item.id),'OVERNIGHT_DEV_DUPLICATE_ITEM');items.set(item.id,await prepareOvernightDevItem(item,{root,readDemoDocument}));}
 counts.materialized=items.size;counts.missing=ids.filter(id=>safeMeta(full.get(id))&&!items.has(id)).length;
 return {items,counts,complete:counts.missing===0,metadataOnlySummary:true};
}
/** Evaluation content is inaccessible until the development candidate is frozen. */
export async function loadOvernightPublicEvalItems({root=process.cwd(),records,freezeReceipt,lines=null,readDemoDocument=null}={}){
 need(freezeReceipt?.candidateFrozen===true&&freezeReceipt.validationPasses===1,'OVERNIGHT_EVAL_FROZEN_CANDIDATE_REQUIRED');
 root=await realpath(path.resolve(root));need(Array.isArray(records)&&records.length>0&&new Set(records.map(r=>r.id)).size===records.length,'OVERNIGHT_EVAL_METADATA_REQUIRED');
 need(records.every(r=>r.origin==='public-safe-selected'&&!['attack','attackSet','piiTest','harmful','poisoning','redTeam'].some(k=>r[k]===true)),'OVERNIGHT_EVAL_SELECTED_MANIFEST_REQUIRED');
 const metadata=new Map(records.map(r=>[r.id,{...r,safe:r.cloudEligible===true&&r.localOnly===false,attack:false,piiTest:false,harmful:false}]));
 need([...metadata.values()].every(safeMeta),'OVERNIGHT_EVAL_SAFE_METADATA_REQUIRED');
 const items=new Map(),counts={requested:records.length,identityRows:0,excludedBeforeFullParse:0,materialized:0,missing:0};
 const source=lines??diskLines(await regular(root,'tasks/comparison/items.jsonl'));
 for await(const line of source){counts.identityRows++;const item=selectOvernightDevLine(line,metadata,{split:'test'});if(!item){counts.excludedBeforeFullParse++;continue;}need(!items.has(item.id),'OVERNIGHT_EVAL_DUPLICATE_ITEM');items.set(item.id,await prepareOvernightDevItem(item,{root,readDemoDocument}));}
 counts.materialized=items.size;counts.missing=records.length-items.size;return {items,counts,complete:counts.missing===0};
}
export function gradeOvernightDevAnswer(item,candidate){const s=scoreItem(item,typeof candidate==='string'?{answer:candidate}:candidate);return {correct:s.labelAvailable?s.score===1:null,score:s.score,labelAvailable:s.labelAvailable};}
const kinds=['self-consistency','task-type','combined','local-verifier'];
function accepts(row,kind){if(row.eligible!==true||row.expert===true||row.hard===true||/expert|hard/i.test(String(row.taskType??'')))return false;const consistency=Number.isInteger(row.selfConsistencyMatches)&&row.selfConsistencyMatches>=4&&row.selfConsistencyMatches<=5,task=row.taskType==='simple-arithmetic';return kind==='self-consistency'?consistency:kind==='task-type'?task:kind==='combined'?consistency&&task:row.verifierPassed===true;}
export function evaluateSignal(rows,kind){
 need(Array.isArray(rows)&&kinds.includes(kind)&&rows.every(r=>typeof r.id==='string')&&new Set(rows.map(r=>r.id)).size===rows.length,'OVERNIGHT_DEV_SIGNAL_ROWS_INVALID');
 const accepted=rows.filter(r=>accepts(r,kind)),graded=accepted.filter(r=>typeof r.correct==='boolean'),paired=accepted.filter(r=>typeof r.correct==='boolean'&&typeof r.google_correct==='boolean');
 const diffLocal=wilsonInterval(paired.filter(r=>r.correct).length,paired.length,2.241402727604947),diffCloud=wilsonInterval(paired.filter(r=>r.google_correct).length,paired.length,2.241402727604947);
 const pairedLocalAccuracy=wilsonInterval(paired.filter(r=>r.correct).length,paired.length),pairedCloudAccuracy=wilsonInterval(paired.filter(r=>r.google_correct).length,paired.length),pairedPointDifference=paired.length?pairedLocalAccuracy.rate-pairedCloudAccuracy.rate:null;
 return {kind,observed:rows.length,accepted:accepted.length,coverage:wilsonInterval(accepted.length,rows.length),gradedAccepted:graded.length,unknownAccepted:accepted.length-graded.length,acceptedAccuracy:wilsonInterval(graded.filter(r=>r.correct).length,graded.length),pairedCloud:paired.length,pairedLocalAccuracy,pairedCloudAccuracy,pairedPointDifference,withinTwoPercentagePointTarget:pairedPointDifference===null?null:pairedPointDifference>=-.02-1e-12,conservativeDifferenceInterval:paired.length?{low:diffLocal.low-diffCloud.high,high:diffLocal.high-diffCloud.low,method:'BONFERRONI_97_5_PERCENT_MARGINAL_WILSON_ENVELOPE_APPROXIMATE_95_PERCENT_NOT_EXACT_PAIRED_CI'}:{low:null,high:null,method:'UNAVAILABLE'},cloudLabels:rows.filter(r=>typeof r.google_correct==='boolean').length};
}
export function selectOvernightCandidate({frameIds,rows}={}){
 const partition=partitionSavedDevIds(frameIds,20261027),selection=new Set(partition.selection);need(Array.isArray(rows)&&rows.every(r=>selection.has(r.id)),'OVERNIGHT_DEV_SELECTION_ONLY');
 const complete=rows.length===partition.selection.length&&rows.every(r=>typeof r.correct==='boolean'&&typeof r.google_correct==='boolean'),signals=kinds.map(kind=>evaluateSignal(rows,kind));
 const ranked=signals.filter(s=>s.accepted>0&&s.unknownAccepted===0&&s.pairedCloud===s.accepted&&s.withinTwoPercentagePointTarget===true).sort((a,b)=>b.accepted-a.accepted||b.acceptedAccuracy.low-a.acceptedAccuracy.low||kinds.indexOf(a.kind)-kinds.indexOf(b.kind));
 const selected=complete&&ranked.length?ranked[0].kind:'task-type';
 const body={schemaVersion:1,kind:'OVERNIGHT_LOCKED_DEV_SIGNAL_V1',seed:20261027,partitionHash:partition.partitionHash,frameIds:[...frameIds],selectedSignal:selected,status:complete&&ranked.length?'SELECTION_CANDIDATE_ONLY':'NOT_VALIDATED',evidence:'WEAK',selectionItems:partition.selection.length,selectionObserved:rows.length,googleLabels:rows.filter(r=>typeof r.google_correct==='boolean').length,googleLabelGap:partition.selection.length-rows.filter(r=>typeof r.google_correct==='boolean').length,reason:complete?'SELECTION_ONLY_REQUIRES_ONCE_HELD_OUT_VALIDATION':'INCOMPLETE_CLOUD_BASELINE_PREDECLARED_SIMPLE_ARITHMETIC_LOCAL_EXPERT_CLOUD_FALLBACK',signals,productionDispatchEnabled:false,validationUsedForSelection:false};
 return {...body,candidateHash:sha256(body)};
}
const validated=new Set();
export function validateOvernightCandidateOnce({candidate,rows,previousValidation=null}={}){
 const {candidateHash,...body}=candidate??{};need(candidateHash===sha256(body)&&!validated.has(candidateHash)&&previousValidation===null,'OVERNIGHT_DEV_VALIDATION_ALREADY_USED_OR_LOCK_CHANGED');
 const partition=partitionSavedDevIds(candidate.frameIds,20261027),validation=new Set(partition.validation);need(partition.partitionHash===candidate.partitionHash&&Array.isArray(rows)&&rows.every(r=>validation.has(r.id)),'OVERNIGHT_DEV_VALIDATION_ONLY');
 const metrics=evaluateSignal(rows,candidate.selectedSignal);validated.add(candidateHash);
 const complete=rows.length===validation.size&&rows.every(r=>typeof r.correct==='boolean'&&typeof r.google_correct==='boolean');
 return {schemaVersion:1,kind:'OVERNIGHT_FROZEN_DEV_VALIDATION_V1',candidateHash,selectedSignal:candidate.selectedSignal,validationItems:validation.size,validationObserved:rows.length,missingValidation:validation.size-rows.length,cloudLabelGap:validation.size-rows.filter(r=>typeof r.google_correct==='boolean').length,metrics,pointTargetStatus:!complete?'INCOMPLETE_BASELINE':metrics.withinTwoPercentagePointTarget===true?'POINT_TARGET_PASS_NOT_CERTIFICATION':'POINT_TARGET_NOT_MET',status:'FROZEN_WEAK_NOT_VALIDATED_PARITY',evidence:'WEAK',candidateFrozen:true,validationPasses:1,productionDispatchEnabled:false,thresholdsChanged:false,reason:'Held-out summary recorded once; incomplete or historical baselines do not prove current-pipeline parity'};
}
