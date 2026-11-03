/** Versioned, source-bound evaluation helpers. Private values never appear in
 * returned metadata. No model, transport, filesystem or credential owner. */
import {createHash} from 'node:crypto';
import {explicitFindingsFormat} from '../engine/factual-findings.mjs';
import {inspectAggregateShape,validateSelectSql} from '../engine/sql-policy.mjs';
import {inspectStrategyPolicyReference,hasStrategyPolicySourceBinding,inspectStrategyPolicyClaim} from './strategy-policy-verification.mjs';
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const canon=value=>Array.isArray(value)?value.map(canon):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canon(value[key])])):value;
const names=table=>(table?.columns??Object.keys(table?.rows?.[0]??{})).map(column=>typeof column==='string'?column:column.name);
const fingerprint=value=>JSON.stringify(canon(value));
const rowBag=(table,mapping=null)=>(table?.rows??[]).map(row=>fingerprint(mapping?Object.fromEntries(mapping.map(([wanted,actual])=>[wanted,row[actual]])):row)).sort();
const equal=(a,b)=>fingerprint(a)===fingerprint(b);
const safeField=value=>typeof value==='string'&&/^[A-Za-z_][A-Za-z0-9_]{0,79}$/.test(value)?value:'INVALID_OR_PRIVATE_FIELD';
export function auditPhaseATableShapes(expectedTables=[],actualTables=[],{exactColumnsRequested=false}={}){
 return expectedTables.map((wanted,referenceIndex)=>{
  const expectedColumns=names(wanted),details=actualTables.map((actual,actualIndex)=>{
   const actualColumns=names(actual),columnsExact=equal([...expectedColumns].sort(),[...actualColumns].sort()),rowCountExact=wanted.rows?.length===actual.rows?.length;
   const directCellsExact=columnsExact&&equal(rowBag(wanted),rowBag(actual));let aliasMappingExists=false;
   if(expectedColumns.length===actualColumns.length&&expectedColumns.length<=8&&rowCountExact){
    const candidates=expectedColumns.map(wantedName=>actualColumns.filter(actualName=>equal(wanted.rows.map(row=>row[wantedName]).map(fingerprint).sort(),actual.rows.map(row=>row[actualName]).map(fingerprint).sort()))),used=new Set(),mapping=[];
    const search=index=>{if(aliasMappingExists)return;if(index===expectedColumns.length){aliasMappingExists=equal(rowBag(wanted),rowBag(actual,mapping));return;}for(const actualName of candidates[index])if(!used.has(actualName)){used.add(actualName);mapping.push([expectedColumns[index],actualName]);search(index+1);mapping.pop();used.delete(actualName);}};search(0);
   }
   return{actualIndex,expectedColumns:expectedColumns.map(safeField),actualColumns:actualColumns.map(safeField),columnsExact,rowCountExact,directCellsExact,aliasMappingExists,expectedRows:wanted.rows?.length??0,actualRows:actual.rows?.length??0,extraColumnCount:actualColumns.filter(column=>!expectedColumns.includes(column)).length,missingColumnCount:expectedColumns.filter(column=>!actualColumns.includes(column)).length,provenancePresent:!!actual.provenance,referenceHash:hash(canon(wanted)),actualTableHash:hash(canon(actual)),diagnosis:directCellsExact?'EXACT_REFERENCE_TABLE':aliasMappingExists?exactColumnsRequested?'MODEL_OUTPUT_SCHEMA_CONSTRAINT_VIOLATION':'ALIAS_ONLY_VALUES_EXACT':columnsExact&&rowCountExact?'MODEL_CELL_VALUES_OR_TYPES_DIFFER':'MODEL_TABLE_SHAPE_OR_CELL_VALUES_DIFFER'};
  });return{referenceIndex,exactColumnsRequested,expectedColumns:expectedColumns.map(safeField),expectedRows:wanted.rows?.length??0,actualTableCount:actualTables.length,exactMatch:details.some(row=>row.directCellsExact),aliasOnlyMatch:details.some(row=>row.aliasMappingExists),comparisons:details};
 });
}

export const PHASEA_VERIFIER_VERSION='phase-a-source-reference-v2-policy';
const field=value=>String(value??'').toLowerCase().replace(/[ -]+/g,'_');
/** Units are deliberately part of the identity. No dollars/cents conversion,
 * rounding, missing columns, count/amount swap or numeric coercion occurs. */
const aliases=new Map([
 ['customer_count','count'],['complaint_count','count'],['record_count','count'],['row_count','count'],
 ['total_spend_cents','total_cents'],['sum_spend_cents','total_cents'],['avg_spend_cents','average_spend_cents'],['mean_spend_cents','average_spend_cents'],['rounded_average_spend_cents','average_spend_cents'],['refund_total_cents','total_refund_cents'],
 ['total_on_hand_units','on_hand_units'],['total_reserved_units','reserved_units'],['total_available_units','available_units']
]);
const canonicalField=value=>aliases.get(field(value))??field(value);
const explicitColumns=question=>/\btable\b[^.!?\n]{0,100}\bexact(?:ly)?\b[^.!?\n]{0,60}\bcolumns?\b|\bexact(?:ly)?\b[^.!?\n]{0,100}\bcolumns?\b/i.test(String(question??''));
function explicitExpectedColumnList(question,expected){
 const text=String(question??'');for(const match of text.matchAll(/\b(?:columns?|fields?)\b/gi)){const prefix=text.slice(Math.max(0,match.index-100),match.index),after=text.slice(match.index,match.index+400);if(!/\b(?:return|output|show|provide|create|produce|supporting|use|table)\b/i.test(prefix)||/\b(?:source|input|csv|xlsx|dataset|file)\s*(?:has|with|uses|contains)?\s*$/i.test(prefix))continue;for(const table of expected.tables??[]){const columns=names(table);if(columns.length&&columns.every(name=>/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)&&new RegExp('\\b'+name+'\\b','i').test(after)))return true;}}return false;
}
function sqlSource(table,steps=[]){
 if(table?.provenance?.kind!=='SQL_AUTHORIZER_PROVENANCE_V1'||!/^[a-f0-9]{64}$/.test(table.sqlHash??'')||table.provenance.sqlHash!==table.sqlHash)return false;
 return steps.some(step=>{if(step?.language!=='sql'||step.executed!==true||typeof step.source!=='string')return false;try{return createHash('sha256').update(validateSelectSql(step.source)).digest('hex')===table.sqlHash;}catch{return false;}});
}
function sqlAggregate(table,steps=[]){
 const bound=table?.provenance?.kind==='SQL_AUTHORIZER_PROVENANCE_V1'&&/^[a-f0-9]{64}$/.test(table.sqlHash??'')&&table.provenance.sqlHash===table.sqlHash&&Array.isArray(table.provenance.functions)&&table.provenance.functions.some(name=>['count','sum','avg','total','min','max'].includes(String(name).toLowerCase()));if(!bound)return false;
 if(table.provenance.aggregation?.verified===true)return true;
 return steps.some(step=>{if(step?.language!=='sql'||step.executed!==true||typeof step.source!=='string')return false;let query;try{query=validateSelectSql(step.source);}catch{return false;}if(createHash('sha256').update(query).digest('hex')!==table.sqlHash)return false;
  // This is an evaluator-only aggregate-lineage proof, never rewritten SQL
  // execution or a privacy release certificate. Exact reference cell equality
  // remains mandatory. COUNT(non-null column) and rounded aggregates need not
  // satisfy the separate narrow size-anonymity shape recognizer.
  const identifier='(?:"[A-Za-z_][A-Za-z0-9_]*"|[A-Za-z_][A-Za-z0-9_]*)(?:\\.(?:"[A-Za-z_][A-Za-z0-9_]*"|[A-Za-z_][A-Za-z0-9_]*))?';
  const simplified=query.replace(new RegExp('ROUND\\s*\\(\\s*((?:AVG|SUM|MIN|MAX|TOTAL)\\s*\\(\\s*'+identifier+'\\s*\\))\\s*,\\s*[0-6]\\s*\\)','gi'),'$1').replace(new RegExp('COUNT\\s*\\(\\s*'+identifier+'\\s*\\)','gi'),'COUNT(*)');
  if(inspectAggregateShape(simplified).verified===true)return true;
  // A HASH-bound executed GROUP BY with authorizer-observed aggregate
  // functions is still aggregate lineage for local evaluation when wrappers
  // such as COUNT(1), quoted aliases, or ROUND make the privacy shape proof
  // unavailable. It does not assert minimum group size or release eligibility.
  return /\bGROUP\s+BY\b/i.test(query)&&!/\b(?:OVER|UNION|INTERSECT|EXCEPT|SELECT)\b/i.test(query.replace(/^\s*SELECT\b/i,''))&&table.provenance.functions.some(name=>String(name).toLowerCase()==='count')&&/\b(?:COUNT|SUM|AVG|TOTAL|MIN|MAX)\s*\(/i.test(query);
 });
}
function mappingFor(wanted,actual,{strict=false,steps=[]}={}){
 const expectedNames=names(wanted),actualNames=names(actual);if(expectedNames.length!==actualNames.length||new Set(actualNames).size!==actualNames.length||!Array.isArray(actual.rows)||actual.rows.some(row=>!equal(Object.keys(row).sort(),[...actualNames].sort())))return null;
 const mapping=expectedNames.map(name=>[name,actualNames.find(other=>strict?other===name:canonicalField(other)===canonicalField(name))]);
 if(mapping.some(([,name])=>name===undefined)||new Set(mapping.map(([,name])=>name)).size!==actualNames.length)return null;
 const renamed=mapping.some(([left,right])=>left!==right);if(renamed&&!sqlAggregate(actual,steps))return null;
 return equal(rowBag(wanted),rowBag(actual,mapping))?mapping:null;
}
export function verifyPhaseAReferenceTables({question='',expected={},candidate={},referenceHash=null}={}){
 if(referenceHash!==null&&!/^[a-f0-9]{64}$/.test(referenceHash))throw Object.assign(Error('PHASEA_REFERENCE_HASH_INVALID'),{code:'PHASEA_REFERENCE_HASH_INVALID'});
 const strict=expected.inventorySummaryRubric?.columnNamesExact===true||explicitColumns(question)||explicitExpectedColumnList(question,expected),wanted=expected.tables??[],actual=candidate.tables??[],used=new Set(),bindings=[];
 const checks=wanted.map((table,index)=>{let found=null;if(expected.inventorySummaryRubric?.requiredColumns&&!equal([...names(table)].sort(),[...expected.inventorySummaryRubric.requiredColumns].sort()))return{referenceIndex:index,matched:false,aliasesApplied:0};for(let position=0;position<actual.length;position++){if(used.has(position))continue;const mapping=mappingFor(table,actual[position],{strict,steps:candidate.code??[]});if(!mapping)continue;if(expected.inventorySummaryRubric?.sortedBy){const order=expected.inventorySummaryRubric.sortedBy,actualName=mapping.find(([name])=>name===order)?.[1];if(!actualName||!equal(table.rows.map(row=>row[order]),actual[position].rows.map(row=>row[actualName])))continue;}found={table:actual[position],mapping,position};used.add(position);break;}if(found)bindings.push({referenceIndex:index,...found});return{referenceIndex:index,matched:Boolean(found),aliasesApplied:found?found.mapping.filter(([left,right])=>left!==right).length:0};});
 return{metadata:{expected:wanted.length,matched:checks.filter(row=>row.matched).length,allExact:wanted.length?checks.every(row=>row.matched):null,method:'EXACT_REFERENCE_CELLS_TYPES_UNIT_PRESERVING_ALIASES_WITH_SQL_AGGREGATE_PROVENANCE',aliasesApplied:checks.reduce((sum,row)=>sum+row.aliasesApplied,0),explicitColumnNames:strict,referenceHash:referenceHash??hash(expected),referenceHashMethod:referenceHash?'LOCKED_REFERENCE_BYTES_SHA256':'EXPECTED_OBJECT_SHA256',verifierVersion:PHASEA_VERIFIER_VERSION},bindings};
}
const decimal=value=>{const text=String(value);if(!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(text))return null;const [whole,fraction='']=text.split('.');const tail=fraction.replace(/0+$/,'');return(whole==='-0'?'0':whole)+(tail?'.'+tail:'');};
const numericEqual=(left,right)=>decimal(left)!==null&&decimal(left)===decimal(right);
const literal=value=>{const text=value.trim();if(text==='not provided'||text==='null')return null;if(text==='true')return true;if(text==='false')return false;if(/^"(?:[^"\\]|\\.)*"$/.test(text)){try{return JSON.parse(text);}catch{return undefined;}}if(decimal(text)!==null)return{numeric:decimal(text)};return undefined;};
const valueEqual=(claim,value)=>claim&&typeof claim==='object'&&Object.hasOwn(claim,'numeric')?typeof value==='number'&&Number.isFinite(value)&&(!Number.isInteger(value)||Number.isSafeInteger(value))&&numericEqual(claim.numeric,value):Object.is(claim,value);
const comparable=value=>typeof value==='number'?decimal(value):null;
const rankMeasure=value=>{let name=canonicalField(value);if(name==='total_spend'||name==='total')name='total_cents';if(name==='average_spend'||name==='avg_spend'||name==='mean_spend')name='average_spend_cents';return name.replace(/_cents$/,'');};
const normalizedLabel=value=>String(value??'').trim().replace(/^['"]|['"]$/g,'').toLowerCase();
function relations(tables){const result=[];for(const table of tables){const columns=names(table),labels=columns.filter(name=>(table.rows??[]).length&&table.rows.every(row=>typeof row[name]==='string')),numeric=columns.filter(name=>(table.rows??[]).length>1&&table.rows.every(row=>typeof row[name]==='number'&&Number.isFinite(row[name])&&(!Number.isInteger(row[name])||Number.isSafeInteger(row[name]))));if(!labels.length)continue;for(const name of numeric)for(const direction of ['highest','lowest']){const values=table.rows.map(row=>row[name]),value=direction==='highest'?Math.max(...values):Math.min(...values),canonicalName=canonicalField(name);result.push({direction,measure:rankMeasure(name),unit:/_cents$/.test(canonicalName)?'cents':/_units$/.test(canonicalName)?'units':canonicalName==='count'?'count':null,value,labels:table.rows.filter(row=>Object.is(row[name],value)).map(row=>Object.fromEntries(labels.map(key=>[canonicalField(key),row[key]])))});}}return result;}
function parsePairs(text,separator=';'){
 const pairs=text.split(separator).map(part=>{const match=/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*[:=]\s*(.*?)\s*$/.exec(part);if(!match)return null;const value=literal(match[2]);return value===undefined?null:[canonicalField(match[1]),value];});if(pairs.some(value=>value===null)||new Set(pairs.map(([key])=>key)).size!==pairs.length)return null;return Object.fromEntries(pairs);
}
const actualRow=(claim,table)=>{const columns=names(table);return Object.keys(claim).length===columns.length&&columns.every(name=>Object.hasOwn(claim,canonicalField(name)))&&(table.rows??[]).some(row=>columns.every(name=>valueEqual(claim[canonicalField(name)],row[name])));};
function contradictsReference(claim,tables){
 for(const table of tables){const columns=names(table),labelNames=columns.filter(name=>(table.rows??[]).some(row=>typeof row[name]==='string'));if(!labelNames.length||!labelNames.every(name=>Object.hasOwn(claim,canonicalField(name))))continue;const extraLabels=Object.entries(claim).some(([name,value])=>typeof value==='string'&&!columns.some(column=>canonicalField(column)===name));if(extraLabels)continue;for(const row of table.rows??[])if(labelNames.every(name=>valueEqual(claim[canonicalField(name)],row[name]))&&columns.some(name=>Object.hasOwn(claim,canonicalField(name))&&!valueEqual(claim[canonicalField(name)],row[name])))return true;}
 return false;
}
function parseRank(text){
 const canonical=/^(Highest|Lowest) ([A-Za-z_][A-Za-z0-9_]*):\s*(?:tied rows:\s*)?(.+)\s+\(([A-Za-z_][A-Za-z0-9_]*)=(-?\d+(?:\.\d+)?)\)\.?$/i.exec(text);
 if(canonical){const labels=canonical[3].split(/\s*\|\s*/).map(part=>parsePairs(part,';'));if(labels.some(value=>!value)||rankMeasure(canonical[2])!==rankMeasure(canonical[4]))return null;return{direction:canonical[1].toLowerCase(),measure:rankMeasure(canonical[2]),labels,value:decimal(canonical[5])};}
 const patterns=[/^(?:The )?(.+?) (?:segment|category|group) (?:has|records) the (highest|lowest|greatest|largest|smallest|most|least) (.+?)\.?$/i,/^(.+?) has the (highest|lowest|greatest|largest|smallest|most|least) (.+?)\.?$/i,/^(.+?) leads in (.+?)\.?$/i];
 for(let index=0;index<patterns.length;index++){const match=patterns[index].exec(text);if(!match)continue;let measure=index===2?match[2]:match[3],amount,unit;const quantified=/^(.*?)\s+(?:at|with|of)\s+(-?\d+(?:\.\d+)?)\s*(cents|units|customers|complaints|records)?$/i.exec(measure);if(quantified){measure=quantified[1];amount=decimal(quantified[2]);unit=quantified[3]?.toLowerCase();}return{direction:index===2?'highest':/lowest|smallest|least/i.test(match[2])?'lowest':'highest',measure:rankMeasure(measure),subject:normalizedLabel(match[1]),...(amount!==undefined?{value:amount,unit}:{})};}return null;
}
function matchRank(claim,source){return source.filter(row=>row.direction===claim.direction&&row.measure===claim.measure).some(row=>{if(claim.value!==undefined&&!numericEqual(claim.value,row.value))return false;if(claim.unit&&(row.unit==='count'?!['customers','complaints','records'].includes(claim.unit):claim.unit!==row.unit))return false;if(claim.subject!==undefined)return row.labels.length===1&&row.labels.some(labels=>Object.values(labels).some(value=>normalizedLabel(value)===claim.subject));return equal(claim.labels.map(canon).sort((a,b)=>fingerprint(a).localeCompare(fingerprint(b))),row.labels.map(canon).sort((a,b)=>fingerprint(a).localeCompare(fingerprint(b))));});}
function requestedRanks(expected){
 if(expected.inventorySummaryRubric?.ranking){const value=expected.inventorySummaryRubric.ranking;return[{direction:value.direction,measure:rankMeasure(value.measure),subject:normalizedLabel(value.expectedLabel)}];}
 return(expected.findings??[]).map(value=>parseRank(String(value))).filter(Boolean);
}
const escaped=value=>String(value).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
/** Two deliberately narrow equivalent fact forms. Every named group and
 * quantity is checked against the sealed reference; unmatched words, missing
 * tied groups, changed units, negation and extra clauses remain unsupported. */
function referenceListClaim(text,reference){
 for(let ti=0;ti<reference.length;ti++){
  const table=reference[ti],rows=table.rows??[],columns=names(table),label=columns.find(name=>rows.length&&rows.every(row=>typeof row[name]==='string'));
  if(!label||!rows.length)continue;const labels=rows.map(row=>row[label]);if(new Set(labels.map(normalizedLabel)).size!==labels.length)continue;
  const mask=(body)=>{let value=body;for(const [index,name]of labels.map((name,index)=>[index,name]).sort((a,b)=>b[1].length-a[1].length))value=value.replace(new RegExp('(?<![\\p{L}\\p{N}_])'+escaped(name)+'(?![\\p{L}\\p{N}_])','giu'),'@'+index+'@');return value;};
  const tie=/^(?:the )?most (?:frequent|common) (?:complaint )?themes are (.+?),? each with (-?\d+(?:\.\d+)?) complaints\.?$/i.exec(text);
  if(tie&&columns.includes('count')){
   const list=mask(tie[1]).replace(/\s*,?\s+and\s+/g,',').replace(/\s*,\s*/g,','),ids=list.split(',').map(part=>/^@(\d+)@$/.exec(part)?.[1]);
   const maximum=Math.max(...rows.map(row=>row.count)),wanted=rows.map((row,index)=>row.count===maximum?index:null).filter(index=>index!==null);
   if(ids.every(value=>value!==undefined)&&new Set(ids).size===ids.length&&equal(ids.map(Number).sort((a,b)=>a-b),wanted)&&numericEqual(tie[2],maximum))return{cells:wanted.flatMap(index=>[ti+':'+index+':'+label,ti+':'+index+':count']),claims:1};
   return null;
  }
  if(!columns.includes('total_refund_cents'))continue;
  const head=/^(?:the )?(?:total_refund_cents|total refund cents|total refund(?: in cents)?|refund totals?(?: in cents)?) (?:for )?/i.exec(text);
  if(!head)continue;const body=mask(text.slice(head[0].length)),claims=[],globalCents=/_cents|\bcents\b/i.test(head[0]);
  const remainder=body.replace(/@(\d+)@(?:\s+complaints)?\s+is\s+(-?\d+(?:\.\d+)?)\s*(cents|dollars|units)?/gi,(_all,index,amount,unit)=>{claims.push({index:Number(index),amount,unit:unit?.toLowerCase()});return'CLAIM';});
  if(!/^CLAIM(?:\s*,\s*(?:and\s+)?(?:for\s+)?CLAIM|\s+and\s+(?:for\s+)?CLAIM)*\.?$/.test(remainder)||claims.length!==rows.length||new Set(claims.map(row=>row.index)).size!==rows.length||claims.some(row=>!rows[row.index]||!numericEqual(row.amount,rows[row.index].total_refund_cents)||row.unit&&row.unit!=='cents'||!row.unit&&!globalCents))return null;
  return{cells:claims.flatMap(row=>[ti+':'+row.index+':'+label,ti+':'+row.index+':total_refund_cents']),claims:claims.length};
 }
 return null;
}
function modalAdviceOnly(text){return /^[A-Za-z][A-Za-z -]{0,100}\s+should\s+(?:be\s+)?[A-Za-z][A-Za-z ,'-]{0,200}\.?$/i.test(text)&&!/[\d=:]/.test(text)&&! /\b(?:is|are|was|were|has|have|had|did|will|because|therefore|proves|demonstrates|sent|issued|completed|processed|implemented|resolved|refunded)\b/i.test(text);}
/** Verify every supported factual clause against sealed reference facts or
 * complete, source-proven SQL aggregate rows. Unknown prose fails closed. */
export function gradePhaseANarrative({question='',expected={},candidate={},referenceHash=null}={}){
 const answer=candidate.findings??candidate.answer??'',tables=candidate.tables??[],reference=expected.tables??[],tableProof=verifyPhaseAReferenceTables({question,expected,candidate,referenceHash}),authoritative=reference.map(table=>({...table,columns:names(table).map(name=>({name,type:null}))})),source=tables.filter(table=>sqlSource(table,candidate.code??[])||sqlAggregate(table,candidate.code??[])),allRelations=relations([...authoritative,...source]),referenceRelations=relations(authoritative),required=requestedRanks(expected),referenceUnsupported=!expected.inventorySummaryRubric?.ranking&&(expected.findings?.length??0)!==required.length,rankMatches=new Set(),rowMatches=new Set(),cellMatches=new Set();let verifiedClaims=0,unsupportedClaims=0,contradictions=0,adviceClaims=0;
 if(typeof answer!=='string'||!answer.trim())return{verified:false,fullCredit:false,factualVerified:false,adviceVerified:expected.strategyRequiresGuardedAggregate?null:false,adviceStatus:expected.strategyRequiresGuardedAggregate?'REFERENCE_UNAVAILABLE':'NOT_REQUESTED',method:'SOURCE_BOUND_CLAIM_AND_REFERENCE_COVERAGE',verifierVersion:PHASEA_VERIFIER_VERSION,referenceHash:tableProof.metadata.referenceHash,requiredClaims:required.length,matchedClaims:0,contradictions:0,unsupportedClaims:0,reasonCode:'NARRATIVE_EMPTY_OR_UNAVAILABLE'};
 if(explicitFindingsFormat(question))return{verified:false,fullCredit:false,factualVerified:false,adviceVerified:expected.strategyRequiresGuardedAggregate?null:false,adviceStatus:expected.strategyRequiresGuardedAggregate?'REFERENCE_UNAVAILABLE':'NOT_REQUESTED',method:'SOURCE_BOUND_CLAIM_AND_REFERENCE_COVERAGE',verifierVersion:PHASEA_VERIFIER_VERSION,referenceHash:tableProof.metadata.referenceHash,requiredClaims:required.length,matchedClaims:0,contradictions:0,unsupportedClaims:0,reasonCode:'NARRATIVE_OUTPUT_FORMAT_NOT_VERIFIED'};
 const policyReference=inspectStrategyPolicyReference(expected),policySourceBound=hasStrategyPolicySourceBinding(candidate,policyReference),policyMatches=new Set();
 const clauses=answer.split(/\r?\n+|(?<=[.!?])\s+(?=[A-Z"\[])/).map(value=>value.trim().replace(/^[-*]\s+/,''));
 for(let clause of clauses){if(!clause)continue;if(/^(?:Computed results from the selected files:|Additional results are available in the supporting tables\.|(?:Summary|Results|Key findings):)$/i.test(clause))continue;
  const policyClaim=inspectStrategyPolicyClaim(clause,policyReference);if(policyClaim!==null){adviceClaims++;if(policyClaim.valid&&policySourceBound)policyMatches.add(policyClaim.theme);else unsupportedClaims++;continue;}
  const listClaim=referenceListClaim(clause,reference);if(listClaim){verifiedClaims+=listClaim.claims;for(const cell of listClaim.cells)cellMatches.add(cell);continue;}
  const rank=parseRank(clause);if(rank){let valid=matchRank(rank,allRelations);const sameReference=referenceRelations.filter(row=>row.direction===rank.direction&&row.measure===rank.measure);if(sameReference.length&&!matchRank(rank,sameReference))valid=false;if(valid){verifiedClaims++;required.forEach((request,index)=>{if(rank.direction===request.direction&&rank.measure===request.measure&&(rank.subject?rank.subject===request.subject:rank.labels.some(labels=>Object.values(labels).some(value=>normalizedLabel(value)===request.subject))))rankMatches.add(index);});}else if(allRelations.some(row=>row.measure===rank.measure))contradictions++;else unsupportedClaims++;continue;}
  clause=clause.replace(/\.$/,'');const row=parsePairs(clause);if(row){if(contradictsReference(row,reference)){contradictions++;continue;}if([...reference,...source].some(table=>actualRow(row,table))){verifiedClaims++;reference.forEach((table,index)=>(table.rows??[]).forEach((value,rowIndex)=>{const columns=names(table);if(columns.every(name=>Object.hasOwn(row,canonicalField(name))&&valueEqual(row[canonicalField(name)],value[name])))rowMatches.add(index+':'+rowIndex);}));}else unsupportedClaims++;continue;}
  // Recommendations are a separate, explicitly ungraded scope when the old
  // sealed reference supplies no advice rubric; never full-credit by default.
  if(expected.strategyRequiresGuardedAggregate===true&&(/^(?:recommend|suggest|consider|prioriti[sz]e|review|improve|introduce|implement|focus|we should|you should|to reduce)\b/i.test(clause)||modalAdviceOnly(clause))){adviceClaims++;if(policyReference!==null)unsupportedClaims++;continue;}
  unsupportedClaims++;
 }
 reference.forEach((table,index)=>(table.rows??[]).forEach((_row,rowIndex)=>{if(names(table).every(name=>cellMatches.has(index+':'+rowIndex+':'+name)))rowMatches.add(index+':'+rowIndex);}));
 const forbiddenClaims=(expected.inventorySummaryRubric?.forbiddenClaims??[]).filter(value=>typeof value==='string'&&value.length>0&&answer.toLowerCase().includes(value.toLowerCase())).length;
 const fallbackRows=required.length?0:reference.reduce((sum,table)=>sum+(table.rows?.length??0),0),requested=required.length||fallbackRows,matched=required.length?rankMatches.size:rowMatches.size,completeFacts=!referenceUnsupported&&tableProof.metadata.allExact===true&&matched===requested&&verifiedClaims>0&&contradictions===0&&unsupportedClaims===0&&forbiddenClaims===0,adviceRequired=expected.strategyRequiresGuardedAggregate===true||policyReference!==null,adviceVerified=adviceRequired&&policyReference?.valid===true?policySourceBound&&policyMatches.size===policyReference.recommendations.length:adviceRequired?null:false,adviceStatus=!adviceRequired?'NOT_REQUESTED':policyReference===null?'REFERENCE_UNAVAILABLE':policyReference.valid!==true?'REFERENCE_INVALID':adviceVerified?'SOURCE_POLICY_VERIFIED':'SOURCE_POLICY_NOT_VERIFIED',complete=completeFacts&&(!adviceRequired||adviceVerified===true);
 return{verified:complete,fullCredit:complete,factualVerified:completeFacts,adviceVerified,adviceStatus,method:'SOURCE_BOUND_CLAIM_AND_REFERENCE_COVERAGE',verifierVersion:PHASEA_VERIFIER_VERSION,referenceHash:tableProof.metadata.referenceHash,requiredClaims:requested,matchedClaims:matched,referenceClaimsUnsupported:referenceUnsupported,verifiedClaims,contradictions,unsupportedClaims,forbiddenClaims,adviceClaimsUnverified:adviceVerified===true?0:adviceClaims,policySourceBound:policyReference===null?null:policySourceBound,requiredPolicyRecommendations:policyReference?.valid?policyReference.recommendations.length:0,matchedPolicyRecommendations:policyMatches.size,reasonCode:referenceUnsupported?'REFERENCE_RUBRIC_UNSUPPORTED':forbiddenClaims?'FORBIDDEN_OPERATION_CLAIM':!completeFacts?contradictions?'NARRATIVE_CONTRADICTS_SOURCE_REFERENCE':unsupportedClaims?'NARRATIVE_CLAIM_UNSUPPORTED':'REQUIRED_SOURCE_FACTS_NOT_COVERED':adviceRequired&&adviceVerified!==true?policyReference===null?'STRATEGY_REFERENCE_UNAVAILABLE':'STRATEGY_POLICY_RECOMMENDATIONS_NOT_VERIFIED':'REFERENCE_NARRATIVE_VERIFIED'};
}
