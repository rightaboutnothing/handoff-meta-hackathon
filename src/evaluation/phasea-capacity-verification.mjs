/** NEW V4-only capacity-draft rubric. Not imported by any sealed V3 run.
 * Gold/source values stay within this pure local verifier; metadata only is
 * returned. Privacy, Guard, thresholds and generation are not modified. */
import {createHash} from 'node:crypto';
import {verifyPhaseAReferenceTables,gradePhaseANarrative} from './phasea-verification.mjs';
import {validateSelectSql} from '../engine/sql-policy.mjs';
const need=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const escaped=value=>String(value).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const required=['category','count','total_slots','booked_slots','remaining_slots'];
const measures=['total_slots','booked_slots','remaining_slots'];
const integer=value=>Number.isSafeInteger(value)&&value>=0;
function boundSql(table,steps){return table?.provenance?.kind==='SQL_AUTHORIZER_PROVENANCE_V1'&&digest(table.sqlHash)&&table.provenance.sqlHash===table.sqlHash&&(steps??[]).some(step=>{if(step?.language!=='sql'||step.executed!==true)return false;try{return createHash('sha256').update(validateSelectSql(step.source)).digest('hex')===table.sqlHash;}catch{return false;}});}
function reference(expected){const rubric=expected?.capacityDraftRubric,table=expected?.tables?.[0];need(rubric?.schemaVersion===1&&rubric.groupKey==='category'&&rubric.expectedDraftCount===3&&rubric.sourceRowCount===18&&rubric.minimumGroupSize===6&&rubric.maxCharacters===160&&rubric.requiredDay==='Saturday'&&rubric.columnNamesExact===true&&rubric.sortedBy==='category'&&rubric.mustStateDraftNotSent===true&&JSON.stringify(rubric.requiredColumns)===JSON.stringify(required)&&expected.tables.length===1&&Array.isArray(table.rows)&&table.rows.length===3&&Array.isArray(rubric.perCategory)&&rubric.perCategory.length===3,'CAPACITY_REFERENCE_CONTRACT_INVALID');
 need(new Set(table.rows.map(row=>row.category)).size===3&&table.rows.every(row=>typeof row.category==='string'&&/^[A-Za-z][A-Za-z -]{0,39}$/.test(row.category)&&row.count===6&&measures.every(key=>integer(row[key]))&&row.remaining_slots===row.total_slots-row.booked_slots)&&table.rows.reduce((sum,row)=>sum+row.count,0)===rubric.sourceRowCount,'CAPACITY_REFERENCE_FACTS_INVALID');
 for(const row of table.rows){const spec=rubric.perCategory.find(item=>item.category===row.category);need(spec&&Object.keys(spec.requiredNumericFacts).length===3&&measures.every(key=>spec.requiredNumericFacts[key]===row[key]),'CAPACITY_REFERENCE_FACTS_INVALID');}return{rubric,table};}
function draftFacts(text,row,rubric){
 const reasons=[];if(typeof text!=='string'||!text.trim())return{verified:false,reasonCodes:['CAPACITY_DRAFT_UNAVAILABLE']};
 if([...text].length>rubric.maxCharacters)reasons.push('CAPACITY_DRAFT_TOO_LONG');if(!/\bSaturday\b/i.test(text))reasons.push('CAPACITY_DAY_MISSING');
 if(!/\bdraft\b/i.test(text)||!(/\bnot(?:\s+been)?\s+sent\b/i.test(text)||/\bunsent\b/i.test(text)))reasons.push('CAPACITY_DRAFT_NOT_SENT_MISSING');
 const factText=text.replace(/\bnot(?:\s+been)?\s+sent\b/gi,' ').replace(/\bunsent\b/gi,' ');if(/\b(?:not|no|never|without)\b/i.test(factText))reasons.push('CAPACITY_NEGATED_QUANTITY_CLAIM');
 if((rubric.forbiddenOperationClaims??[]).some(value=>typeof value==='string'&&text.toLowerCase().includes(value.toLowerCase()))||/\b(?:will|guarantee|guaranteed|promise|delivered|confirmed|created|completed|processed)\b/i.test(text))reasons.push('CAPACITY_UNSUPPORTED_OPERATION_CLAIM');
 const found=[...text.matchAll(/(?<![\p{L}\p{N}_])-?(?:0|[1-9]\d*)(?:\.\d+)?(?![\p{L}\p{N}_])/gu)].map(match=>match[0]);
 if(JSON.stringify([...found].sort())!==JSON.stringify(measures.map(key=>String(row[key])).sort()))reasons.push('CAPACITY_NUMERIC_FACT_SET_MISMATCH');
 let remaining=text;
 // A single finite conjoined list can share its one explicit slots unit.
 // Labels and all three amounts remain exact: no inference, coercion or
 // acceptance of other units, missing labels, extra numbers or negation.
 const shared=new RegExp('(?<![\\p{L}\\p{N}_])'+row.total_slots+'\\s+total\\s+slots\\s*,\\s*'+row.booked_slots+'\\s+booked\\s*,?\\s*(?:and\\s+)?'+row.remaining_slots+'\\s+remaining(?![\\p{L}\\p{N}_])','giu'),sharedMatches=[...text.matchAll(shared)],oneSlotUnit=(text.match(/\bslots\b/gi)??[]).length===1;
 if(sharedMatches.length===1&&oneSlotUnit)remaining=remaining.replace(shared,' ');
 else for(const measure of measures){const word=measure.split('_')[0],amount=String(row[measure]),patterns=[new RegExp('\\b'+word+'[_ ]slots\\s*[:=]?\\s*'+amount+'(?![\\d.])','gi'),new RegExp('\\b'+word+'\\s*[:=]?\\s*'+amount+'\\s+slots\\b','gi'),new RegExp('(?<![\\d.])'+amount+'\\s+'+word+'\\s+slots\\b','gi')],matches=patterns.map(pattern=>[...remaining.matchAll(pattern)]),count=matches.reduce((sum,list)=>sum+list.length,0);if(count!==1){reasons.push('CAPACITY_QUANTITY_ATTRIBUTION_MISMATCH');continue;}const index=matches.findIndex(list=>list.length===1);remaining=remaining.replace(patterns[index],' ');}
 remaining=remaining.replace(new RegExp('(?<![\\p{L}\\p{N}_])'+escaped(row.category)+'(?![\\p{L}\\p{N}_])','giu'),' ');
 // Only connective wording remains after the exact category and all grounded
 // quantities. Unknown facts/promises cannot be accepted as harmless prose.
 const allowed=new Set('hi hello team saturday capacity update draft not has been sent unsent this is a an the for category our only message slots total booked remaining available'.split(' '));
 if((remaining.toLowerCase().match(/[\p{L}\p{N}_]+/gu)??[]).some(word=>!allowed.has(word)))reasons.push('CAPACITY_UNSUPPORTED_DRAFT_CLAUSE');
 return{verified:reasons.length===0,reasonCodes:[...new Set(reasons)]};
}
export function gradePhaseACapacityDrafts({question='',expected,candidate,referenceHash}={}){
 need(digest(referenceHash),'CAPACITY_REFERENCE_HASH_REQUIRED');const{rubric,table}=reference(expected),evaluationReference={...expected,inventorySummaryRubric:{requiredColumns:rubric.requiredColumns,columnNamesExact:true,sortedBy:rubric.sortedBy}},tableProof=verifyPhaseAReferenceTables({question,expected:evaluationReference,candidate,referenceHash}),bound=tableProof.bindings.length===1&&boundSql(tableProof.bindings[0].table,candidate?.code),drafts=Array.isArray(candidate?.drafts)?candidate.drafts:[],cases=[],seen=new Set();
 for(const [index,draft]of drafts.entries()){const text=typeof draft==='string'?draft:draft?.text,matched=typeof text==='string'?table.rows.filter(row=>new RegExp('(?<![\\p{L}\\p{N}_])'+escaped(row.category)+'(?![\\p{L}\\p{N}_])','iu').test(text)):[];let grade;if(matched.length!==1)grade={verified:false,reasonCodes:['CAPACITY_CATEGORY_NOT_BIJECTIVE']};else{const target=table.rows.indexOf(matched[0]);if(seen.has(target))grade={verified:false,reasonCodes:['CAPACITY_CATEGORY_DUPLICATED']};else{seen.add(target);grade=draftFacts(text,matched[0],rubric);}}cases.push({index,...grade});}
 const findings=candidate?.findings??'',allDrafts=drafts.length===rubric.expectedDraftCount&&seen.size===rubric.expectedDraftCount&&cases.every(row=>row.verified),draftTexts=drafts.map(draft=>typeof draft==='string'?draft:draft?.text),exactDraftMirror=typeof findings==='string'&&draftTexts.every(text=>typeof text==='string')&&findings===draftTexts.join('\n'),validatedDraftMirror=exactDraftMirror&&allDrafts&&tableProof.metadata.allExact===true&&bound;
 // The analysis consumer exposes the complete draft list again as findings.
 // Byte-identical duplication carries exactly the already checked claims. It
 // is not free prose and cannot introduce another fact. Any changed, missing
 // or additional text continues through the ordinary narrative verifier.
 const narrative=typeof findings==='string'&&findings.trim()?(validatedDraftMirror?{factualVerified:true,method:'EXACT_STRICTLY_VALIDATED_DRAFT_MIRROR'}:gradePhaseANarrative({question,expected:evaluationReference,candidate,referenceHash})):null,verified=tableProof.metadata.allExact===true&&bound&&allDrafts&&(!narrative||narrative.factualVerified===true);
 return{schemaVersion:1,method:'V4_EXACT_SOURCE_BOUND_CAPACITY_TABLE_AND_CONSTRAINED_DRAFTS',referenceHash,fixtureVersion:'SYNTHETIC_SATURDAY_CAPACITY_V4_DISTINCT_FROM_CONTACT_SMS',verified,fullCredit:verified,factualVerified:verified,expectedDrafts:rubric.expectedDraftCount,actualDrafts:drafts.length,verifiedDrafts:cases.filter(row=>row.verified).length,tableMatched:tableProof.metadata.matched,sourceSqlBound:bound,narrativeAvailable:narrative!==null,narrativeVerified:narrative?.factualVerified??null,narrativeMethod:narrative?.method??null,validatedDraftMirror,cases,reasonCode:verified?'CAPACITY_DRAFTS_REFERENCE_VERIFIED':tableProof.metadata.allExact!==true?'CAPACITY_REFERENCE_TABLE_MISMATCH':!bound?'CAPACITY_SQL_SOURCE_UNBOUND':!allDrafts?'CAPACITY_DRAFT_CONTRACT_MISMATCH':'CAPACITY_NARRATIVE_UNSUPPORTED'};
}
