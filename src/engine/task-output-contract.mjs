/** Producer constraints derived only from the current task and masked schema.
 * No reference answer, saved score, model output or routing authority enters.
 * These checks strengthen cohesion; the SQL/PII/Guard validators still own use.
 */
import {createHash} from 'node:crypto';
import {validateSelectSql,verifySqlResultProvenance} from './sql-policy.mjs';
import {canonicalGroundedNumber} from './numeric-grounding.mjs';
const need=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
const identifier=value=>typeof value==='string'&&/^[a-z][a-z0-9_]{0,63}$/i.test(value);
const escape=value=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const columns=table=>(table?.columns??[]).map(column=>typeof column==='string'?column:column.name);
const labels=['segment','category','theme','region','status','service','day'];
const labelPattern=name=>name==='category'?'categor(?:y|ies)':name==='status'?'status(?:es)?':escape(name)+'s?';
/** SELECT-list parsing is deliberately small and conservative. It only reads
 * top-level clauses after the unchanged read-only SQL validator has passed. */
function sqlParts(sql){
 const query=validateSelectSql(sql),words=[];let depth=0,quote=null;
 for(let index=0;index<query.length;index++){const char=query[index];if(quote){if(char===quote){if(query[index+1]===quote)index++;else quote=null;}continue;}if(char==='\"'||char==="'"){quote=char;continue;}if(char==='('){depth++;continue;}if(char===')'){depth--;continue;}if(depth===0&&/[a-z_]/i.test(char)){const start=index;while(index+1<query.length&&/[a-z0-9_]/i.test(query[index+1]))index++;words.push({word:query.slice(start,index+1).toUpperCase(),start,end:index+1});}}
 const from=words.find(row=>row.word==='FROM');need(words[0]?.word==='SELECT'&&from,'ENGINE_PLAN_PROJECTION_INVALID');
 const projection=query.slice(words[0].end,from.start),parts=[];depth=0;quote=null;let start=0;
 for(let index=0;index<projection.length;index++){const char=projection[index];if(quote){if(char===quote){if(projection[index+1]===quote)index++;else quote=null;}continue;}if(char==='\"'||char==="'"){quote=char;continue;}if(char==='(')depth++;if(char===')')depth--;if(char===','&&depth===0){parts.push(projection.slice(start,index).trim());start=index+1;}}parts.push(projection.slice(start).trim());
 // SQLite permits an implicit alias after a complete parenthesized scalar
 // expression. Recognize that unambiguous form without treating a trailing
 // operand in unaliased arithmetic as an output name. Other grammar remains
 // fail-closed; read-only SQL, exact projection coverage and provenance stay.
 return{query,words,projections:parts.map(part=>{const explicit=/^([\s\S]+?)\s+AS\s+("?[a-z][a-z0-9_]*"?)$/i.exec(part),implicit=/^([\s\S]*\))\s+("?[a-z][a-z0-9_]*"?)$/i.exec(part),alias=explicit??(implicit&&!/^(?:ISNULL|NOTNULL)$/i.test(implicit[2])?implicit:null),simple=/^(?:"?[a-z][a-z0-9_]*"?\.)?("?[a-z][a-z0-9_]*"?)$/i.exec(part);return{expression:alias?alias[1].trim():part,name:alias?alias[2].replaceAll('"',''):simple?simple[1].replaceAll('"',''):null};})};
}
function requestedColumns(question){
 const declarations=[...question.matchAll(/\b(?:table\s+with\s+columns|columns\s*:?)\s+([a-z][a-z0-9_]*(?:\s*,\s*(?!(?:sorted|ordered|then)\b)[a-z][a-z0-9_]*){1,30})/gi)];
 if(declarations.length!==1)return[];return declarations[0][1].split(',').map(value=>value.trim().toLowerCase());
}
export function deriveEngineOutputContract({question='',schema=[]}={}){
 if(typeof question!=='string'||schema.length!==1||!identifier(schema[0]?.name))return null;
 const source=columns(schema[0]);if(!source.length||source.some(name=>!identifier(name)))return null;
 // Whole-dataset totals alongside group results require multiple grains.
 if(/\b(?:overall|grand total|global|across all|all categories combined)\b/i.test(question))return null;
 const requested=labels.filter(name=>source.includes(name)&&new RegExp('\\b(?:by|per|for each|for every)\\s+(?:the\\s+)?'+labelPattern(name)+'\\b|\\b(?:which|what)(?:\\s+[a-z-]+){0,4}\\s+'+labelPattern(name)+'\\b','i').test(question));
 if(requested.length!==1)return null;
 if(!/\b(?:count|counts|sum|sums|total|totals|average|averages|highest|lowest|greatest|fewest|most|least|available|remaining)\b/i.test(question))return null;
 const requiredColumns=requestedColumns(question),completeGroups=new RegExp('\\b(?:per|for each|for every)\\s+(?:the\\s+)?'+labelPattern(requested[0])+'\\b','i').test(question)&&! /\b(?:only\s+(?:the\s+)?(?:top|highest|lowest|first)|top\s+\d+|(?:highest|lowest|first)\s+\d+)\b/i.test(question);
 return Object.freeze({kind:'SINGLE_GROUPED_RESULT_V1',sourceTable:schema[0].name,groupBy:Object.freeze(requested),maximumQuerySteps:1,preserveMeasuresTogether:true,additionalGroupingAllowed:false,...(requiredColumns.length?{requiredColumns:Object.freeze(requiredColumns)}:{}),...(completeGroups?{completeGroups:true}:{})});
}
export function assertEngineOutputContract(value){
 need(value&&Object.keys(value).every(key=>['kind','sourceTable','groupBy','maximumQuerySteps','preserveMeasuresTogether','additionalGroupingAllowed','requiredColumns','completeGroups'].includes(key))&&value.kind==='SINGLE_GROUPED_RESULT_V1'&&identifier(value.sourceTable)&&Array.isArray(value.groupBy)&&value.groupBy.length===1&&value.groupBy.every(identifier)&&value.maximumQuerySteps===1&&value.preserveMeasuresTogether===true&&value.additionalGroupingAllowed===false&&(!Object.hasOwn(value,'completeGroups')||value.completeGroups===true)&&(!Object.hasOwn(value,'requiredColumns')||Array.isArray(value.requiredColumns)&&value.requiredColumns.length>0&&value.requiredColumns.every(identifier)&&new Set(value.requiredColumns).size===value.requiredColumns.length),'ENGINE_OUTPUT_CONTRACT_INVALID');return true;
}
export function validateEngineOutputPlan(plan,contract){
 if(contract===null||contract===undefined)return plan;assertEngineOutputContract(contract);
 const queries=plan.steps.filter(row=>row.kind==='query');need(queries.length===1,'ENGINE_PLAN_RESULT_COHESION');
 const sql=validateSelectSql(queries[0].sql),body=sql.replace(/'(?:[^']|'')*'/g,"''");
 need(!/\bSELECT\b/i.test(body.replace(/^\s*SELECT\b/i,''))&&!/\b(?:UNION|INTERSECT|EXCEPT|OVER)\b/i.test(body),'ENGINE_PLAN_OUTPUT_GRAIN_MISMATCH');
 const group=/\bGROUP\s+BY\s+([\s\S]+?)(?=\b(?:HAVING|ORDER\s+BY|LIMIT)\b|$)/i.exec(body);
 const canonical=value=>value.trim().replaceAll('"','').split('.').at(-1).toLowerCase();
 const actual=group?group[1].split(',').map(value=>value.trim()):[];
 need(actual.length===contract.groupBy.length&&actual.every(value=>/^(?:"?[a-z][a-z0-9_]*"?\.)?"?[a-z][a-z0-9_]*"?$/i.test(value))&&actual.map(canonical).sort().join('|')===contract.groupBy.map(value=>value.toLowerCase()).sort().join('|'),'ENGINE_PLAN_OUTPUT_GRAIN_MISMATCH');
 const parsed=sqlParts(sql);need(!contract.completeGroups||!parsed.words.some(row=>row.word==='LIMIT'),'ENGINE_PLAN_INCOMPLETE_GROUPS');
 if(contract.requiredColumns){const projected=parsed.projections.map(row=>row.name?.toLowerCase());need(contract.requiredColumns.every(name=>projected.includes(name)),'ENGINE_PLAN_REQUIRED_COLUMNS_MISSING');}
 return plan;
}
/** Copy explicit public format constraints; never rewrite the task itself. */
export function deriveEngineDraftConstraints(question=''){
 const limits=[...String(question).matchAll(/\b(?:at most|under|maximum(?: of)?|max(?:imum)?|no more than)\s*(\d{1,4})\s+characters?\b/gi)].map(match=>Number(match[1]));
 const maximumCharacters=limits.length?Math.min(...limits):4000;
 const notSentRequired=/\b(?:mark|label|include|state|say|end(?:ing)? with)\b[^.!?\n]{0,60}["']?not sent\b/i.test(String(question));
 const draftClauses=String(question).split(/[.!?\n]/).filter(value=>/\b(?:sms|messages?|e-?mails?|drafts?)\b/i.test(value)),days=[...new Set(draftClauses.flatMap(value=>[...value.matchAll(/\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/gi)].map(match=>match[0][0].toUpperCase()+match[0].slice(1).toLowerCase())))];
 const explicitlyRequiredDays=days.filter(day=>draftClauses.some(clause=>!new RegExp('\\b(?:omit|exclude|without|not on|never on)\\b[^.!?]{0,40}\\b'+day+'\\b','i').test(clause)&&(new RegExp('\\b'+day+'\\s+(?:[a-z]+\\s+){0,2}(?:sms|messages?|e-?mails?)\\b','i').test(clause)||new RegExp('\\b(?:must|should|required|identify|include|mention|state)\\b[^.!?]{0,80}\\b'+day+'\\b','i').test(clause))));
 const requiredDay=explicitlyRequiredDays.length===1?explicitlyRequiredDays[0]:null,requestedQuantityCount=/\ball three\b[^.!?\n]{0,45}\b(?:quantities|amounts|values)\b/i.test(draftClauses.join(' '))?3:null;
 return{maximumCharacters:maximumCharacters>=1&&maximumCharacters<=4000?maximumCharacters:4000,notSentRequired,...(requiredDay?{requiredDay}:{}),...(requestedQuantityCount?{requestedQuantityCount}:{})};
}
/** Strict task-format retry, never an answer repair or safety exemption. */
export function validateEngineDraftRequirements(parsed,constraints={},requiredRows=[]){
 for(const draft of parsed.drafts){need(!constraints.requiredDay||new RegExp('\\b'+constraints.requiredDay+'\\b','i').test(draft.text),'ENGINE_DRAFT_REQUIRED_DAY_MISSING');need(!constraints.notSentRequired||/\bnot sent\b/i.test(draft.text),'ENGINE_DRAFT_NOT_SENT_MISSING');need(draft.text.length<=(constraints.maximumCharacters??4000),'ENGINE_DRAFT_CHARACTER_LIMIT');
  const source=requiredRows.find(row=>row.sourceStep===draft.sourceStep&&row.sourceRow===draft.sourceRow),quantities=source?Object.values(source.values).filter(value=>typeof value==='number'&&Number.isFinite(value)):[];
  if(constraints.requestedQuantityCount===3&&quantities.length===3){const text=draft.text.replace(/\[\[[^\]]+\]\]/g,'').replace(/\[[A-Z][A-Z_]*_\d+\]/g,''),actual=[...text.matchAll(/(?<![a-z0-9_])[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[eE][-+]?\d+)?(?![a-z0-9_])/gi)].map(match=>canonicalGroundedNumber(match[0]));for(const quantity of quantities){const index=actual.indexOf(canonicalGroundedNumber(String(quantity)));need(index!==-1,'ENGINE_DRAFT_REQUIRED_QUANTITY_MISSING');actual.splice(index,1);}}
 }return parsed;
}
/** Remove an unrequested implementation row count from the draft-only input.
 * The executed result, provenance, privacy view and numeric checks stay intact. */
export function engineDraftRowView({values,table,sql,question='',draftConstraints={}}={}){
 if(draftConstraints.requestedQuantityCount!==3||!verifySqlResultProvenance(table)||typeof sql!=='string')return values;
 const draftClauses=question.split(/[.!?\n]/).filter(value=>/\b(?:sms|messages?|e-?mails?|drafts?)\b/i.test(value)).join(' ');if(/\b(?:row\s*count|record\s*count|number of (?:rows|records)|counts?)\b/i.test(draftClauses))return values;
 const parts=sqlParts(sql);if(createHash('sha256').update(parts.query).digest('hex')!==table.sqlHash)return values;
 const countNames=parts.projections.filter(row=>row.name&&/^COUNT\s*\(\s*\*\s*\)$/i.test(row.expression)).map(row=>row.name);if(countNames.length!==1)return values;
 return Object.fromEntries(Object.entries(values).filter(([name])=>name!==countNames[0]));
}
/** Hints contain only already-computed masked cells, never policy invented by
 * this code. The source-reference verifier independently checks any advice. */
export function deriveEnginePolicyRecommendations({question='',tables=[]}={}){
 if(!/\bpolicy\b/i.test(question)||!/\b(?:actions?|recommendations?)\b/i.test(question))return[];
 const candidates=tables.filter(table=>columns(table).includes('theme')&&columns(table).includes('policy_action')&&Array.isArray(table.rows)&&table.rows.length>0&&table.rows.length<=100&&table.rows.every(row=>typeof row.theme==='string'&&typeof row.policy_action==='string'&&row.theme.length>0&&row.policy_action.length>0)&&new Set(table.rows.map(row=>row.theme)).size===table.rows.length);
 return candidates.length===1?candidates[0].rows.map(row=>({theme:row.theme,policy_action:row.policy_action})):[];
}
