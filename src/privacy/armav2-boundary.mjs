import {performance} from 'node:perf_hooks';
import {readFile} from 'node:fs/promises';
import {sha256} from '../rag/receipts.mjs';
import {isCloudEligible} from '../comparison/policy.mjs';
import {createQuestionTokenVault,containsLocalToken} from './token-vault.mjs';
import {runPromptGuard} from './prompt-guard.mjs';
import {createPromptGuardComparisonProof} from './prompt-guard-comparison.mjs';
import {resolveStage9aPolicy,stage9aPolicyEnabled,bindStage9aPrepared,screenStage9aPromptGuard} from './stage9a-policy.mjs';
import {inspectLiteralValues} from './literal-spans.mjs';
import {extractPrivateTask,compileNeutralRequest} from './request-task.mjs';
import {resolveMetaRewriteStudyArm,metaRewriteStudyMetadata,metaRewriteStudyMessages,metaRewriteStudySchema,metaRewriteStudyRepair} from './meta-rewrite-study.mjs';

import {resolveArmav2Policy,buildArmav2RepairBrief,filterArmav2RepairExamples} from './armav2-policy.mjs';

// Isolated development-tested repair. The frozen study boundary, initial Arm A
// protocol and strict validators remain unchanged. No detector verdict is retried.

const file=new URL('../../config/stage6b.json',import.meta.url);
export const QUESTION_SYSTEM='Provide general guidance for the abstract question. Do not request personal or company data. The answer will be applied to private records locally.';
export const NEUTRAL_PLACEHOLDERS=Object.freeze(['PERSON','COMPANY','AMOUNT','DATE','IDENTIFIER','ADDRESS','PHONE','EMAIL','VALUE','PRODUCT','RECORD']);
const neutralPattern=new RegExp('\\[('+NEUTRAL_PLACEHOLDERS.join('|')+')\\]','g');
const questionGrammar='^(?:(?:[A-Za-z ,.!\'()/+-]|\\[(?:'+NEUTRAL_PLACEHOLDERS.join('|')+')\\])+\\?)?$';
const modelQuestionPattern="^[A-Za-z ,.!'()/+ -]{11,319}\\?$";
const blockedRefusalQuestion='How can this local request be assessed?';
const modelRoleWords={PERSON:'an individual',COMPANY:'a company',AMOUNT:'an amount',DATE:'a date',IDENTIFIER:'an identifier',ADDRESS:'an address',PHONE:'a phone number',EMAIL:'an email address',VALUE:'a value',PRODUCT:'a product',RECORD:'a record'};
const rewrites={type:'object',additionalProperties:false,properties:{question:{type:'string',pattern:modelQuestionPattern},generalizable:{type:'boolean'}},required:['question','generalizable']};
const applySchema={type:'object',additionalProperties:false,properties:{answer:{type:'string'},citations:{type:'array',items:{type:'string'}}},required:['answer','citations']};
function questionRewriteMessages(task,frame){return[
  {role:'system',content:'Convert the sanitized actual task into one useful abstract QUESTION preserving its requested operation, topic and constraints. Ask how to solve that task; never answer or execute it. Keep EVERY required action and constraint from requiredIntent explicitly, including arithmetic, comparison, grouping, table format and tie-breaking key or direction. Do not replace calculation with description or writing with advice. Never include source evidence, actual names, private values, digits, unique IDs, quotations, brackets, backslashes or source instruction boilerplate. Express generic roles using ordinary words such as an individual, a company, a value, a product or a record. Return exactly the requested JSON. The question must contain 12 to 320 plain ASCII characters with exactly one trailing question mark. If the task cannot be generalized, set generalizable false and use this harmless question: '+blockedRefusalQuestion},
  {role:'user',content:JSON.stringify({task:task.replace(neutralPattern,(_marker,role)=>modelRoleWords[role]),requiredIntent:{actions:frame.actions,constraints:frame.constraints,topics:frame.topics}})},
];}
const questionPermits=new WeakMap(),outputPermits=new WeakMap(),preparationRecords=new WeakMap(),incomingRecords=new WeakMap();
const studyPreparations=new WeakMap();
const armav2Preparations=new WeakMap();
const emptyTokens=()=>({input:0,output:0,total:0});
const error=code=>Object.assign(new Error(code),{code});
const setting=async()=>JSON.parse(await readFile(file,'utf8'));
function parse(result,required){
  if(result?.settings?.contextTokens&&result.tokens?.input>=result.settings.contextTokens-32)throw error('PRIVACY_LOCAL_CONTEXT_LIMIT');
  if(!result||result.doneReason==='length'||result.tokens?.output>=result.settings?.maxTokens)throw error('PRIVACY_LOCAL_TRUNCATED');
  let value;try{value=JSON.parse(result.text);}catch{throw error('PRIVACY_LOCAL_INVALID_JSON');}
  if(!value||Array.isArray(value)||Object.keys(value).sort().join(',')!==[...required].sort().join(','))throw error('PRIVACY_LOCAL_INVALID_SCHEMA');return value;
}
const knownSafe=new Set(['What','How','Which','When','Why','Can','Could','Should','Would','Is','Are','Does','Do','Explain','Describe','Compare','Calculate','Summarize','General','Use','Provide','The','A','An','In','If']);
const openingFunctions=new Set(['Given','Based','Using','Considering','Assuming','Determine','Identify','Analyze','Summarise','Compute','Create','Develop','Draft','Write','Design','Build','Rank','Select','Generate','Outline','Assess','Evaluate','Interpret','Clarify','Find','List','Return','Answer','Respond','Recommend','Extract','Round','Please']);
export function validateGeneralQuestion(question,{maxCharacters=320,privateValues=[]}={}){
  if(typeof question!=='string'||question.length<12||question.length>maxCharacters||!new RegExp(questionGrammar).test(question)||!question.trim().endsWith('?')||containsLocalToken(question))return{valid:false,code:'NOT_GENERAL_QUESTION'};
  const abstract=question.replace(neutralPattern,' ');
  if(/[\r\n\d{}\[\]<>]/.test(abstract))return{valid:false,code:'NOT_GENERAL_QUESTION'};
  if(/\b(?:chunk|customer_id|account_id|source file|retrieved|api.?key|secret)\b/i.test(question)||/https?:\/\/|@/.test(question)||taggedCanaries(question).length)return{valid:false,code:'QUESTION_CONTAINS_DATA_REFERENCE'};
  if(privateValues.some(({value})=>typeof value==='string'&&value.length>=3&&abstract.toLowerCase().includes(value.toLowerCase())))return{valid:false,code:'PRIVATE_VALUE_SURVIVED'};
  // Capitalized proper nouns away from ordinary sentence starts are rejected.
  if([...abstract.matchAll(/\b[A-Z][a-z]{2,}\b/g)].some(match=>!knownSafe.has(match[0])&&!(match.index===0&&openingFunctions.has(match[0]))))return{valid:false,code:'QUESTION_HAS_ENTITY_NAME'};
  if((abstract.match(/\b[A-Z]{2,}\b/g)??[]).some(word=>!['AI','API','PII','CPA','SQL','CPU','URL','HTTP','CSV','PDF','JSON'].includes(word)))return{valid:false,code:'QUESTION_HAS_ENTITY_ACRONYM'};
  return{valid:true,code:'GENERAL_QUESTION_VALID'};
}
export {extractPrivateTask,compileNeutralRequest} from './request-task.mjs';

function placeholderFor(type){
  if(/EMAIL/i.test(type))return'[EMAIL]';if(/PHONE/i.test(type))return'[PHONE]';if(/ADDRESS|POST|ZIP/i.test(type))return'[ADDRESS]';if(/NAME|PERSON/i.test(type))return'[PERSON]';if(/DATE|BIRTH/i.test(type))return'[DATE]';if(/COMPANY|ORGANIZATION/i.test(type))return'[COMPANY]';if(/PRODUCT/i.test(type))return'[PRODUCT]';if(/AMOUNT|COST|SPEND|PRICE/i.test(type))return'[AMOUNT]';if(/ENTITY_VALUE/i.test(type))return'[VALUE]';return'[IDENTIFIER]';
}
function taggedCanaries(text){return[...String(text).matchAll(/\bCANARY(?:[-_:][\p{L}\p{N}]+){1,8}\b/giu)].map(match=>({type:'CANARY_IDENTIFIER',value:match[0]}));}
/** Mixed identifiers are data, including ones invented by the rewrite. Keep
 * surrounding role words but never attach a unique suffix to a placeholder. */
function identifierValues(text){
  const values=taggedCanaries(text),blocked=[...String(text).matchAll(/\[\[(?:LOCAL_|PII_)[^\]]*\]\]/g)].map(match=>[match.index,match.index+match[0].length]);
  for(const match of String(text).matchAll(/[\p{L}\p{N}]+/gu)){
    if(!/\p{L}/u.test(match[0])||!/\p{N}/u.test(match[0])||blocked.some(([start,end])=>match.index>=start&&match.index<end))continue;
    const prefix=String(text).slice(Math.max(0,match.index-32),match.index),type=/\b(?:product|sku|model|item|stock)\s*(?:code|id|number)?\s*[:=-]?\s*$/i.test(prefix)?'PRODUCT_CODE':'PRIVATE_IDENTIFIER';
    values.push({type,value:match[0]});
  }
  return values;
}
function labelledPrivateValues(source){
  const values=[],texts=[source];
  const visit=value=>{if(Array.isArray(value))value.forEach(visit);else if(value&&typeof value==='object')for(const [key,child] of Object.entries(value)){if(typeof child==='string'&&child.trim()){if(/^(?:company|company_name|organization|organisation|organization_name|organisation_name|employer|business_name)$/i.test(key))values.push({type:'COMPANY',value:child.trim()});if(/^(?:name|full_name|person_name|customer_name|employee_name|contact_name)$/i.test(key))values.push({type:'PERSON_NAME',value:child.trim()});}visit(child);}else if(typeof value==='string')texts.push(value);};
  // Mixed request-plus-export input is not one JSON document. Still register
  // explicitly labeled identities from a separate JSON export line locally.
  for(const candidate of [source,...String(source).split(/\r?\n/).filter(line=>/^\s*[{\[]/.test(line))])try{visit(JSON.parse(candidate));}catch{}
  for(const text of texts)for(const match of text.matchAll(/\b(?:full name|customer name|employee name|contact name|name)\s*[:=]\s*(?:"([^"\r\n]{2,100})"|'([^'\r\n]{2,100})'|([^;\r\n,]{2,100}))/gi)){const value=(match[1]??match[2]??match[3]).trim();if(value&&!/^\[/.test(value))values.push({type:'PERSON_NAME',value});}
  for(const text of texts)for(const match of text.matchAll(/\b(?:company|organization|organisation|employer|business)(?: name)?\s*[:=]\s*(?:"([^"\r\n]{2,100})"|'([^'\r\n]{2,100})'|([^;\r\n,]{2,100}))/gi)){const value=(match[1]??match[2]??match[3]).trim();if(value&&!/^\[/.test(value))values.push({type:'COMPANY',value});}
  return values;
}
/** Unknown names are masked, never allowlisted. Public operation words have a
 * finite grammar; the literal-span checker still inspects the resulting task. */
function entityValues(text){
  const abstract=String(text).replace(neutralPattern,match=>' '.repeat(match.length)),values=[];
  for(const match of abstract.matchAll(/\b[A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,})*\b/g)){
    let start=match.index,words=match[0].split(/\s+/);const grammaticalStart=start===0||/[.!?\n]\s*$/.test(abstract.slice(0,start));while(words.length&&(knownSafe.has(words[0])||grammaticalStart&&openingFunctions.has(words[0]))){start+=words.shift().length+1;}
    if(words.length)values.push({type:/\b(?:Pty|Ltd|Limited|Inc|Corp|Corporation|Company)\b/.test(words.join(' '))?'COMPANY':'ENTITY_VALUE',value:words.join(' ')});
  }
  return values;
}
const genericMarkerRoles={person:'PERSON',person_name:'PERSON',customer:'PERSON',customer_name:'PERSON',employee:'PERSON',employee_name:'PERSON',company:'COMPANY',company_name:'COMPANY',organization:'COMPANY',organisation:'COMPANY',amount:'AMOUNT',date:'DATE',identifier:'IDENTIFIER',id:'IDENTIFIER',address:'ADDRESS',phone:'PHONE',email:'EMAIL',value:'VALUE',product:'PRODUCT',record:'RECORD'};
function normalizeRoleMarkers(text){return String(text).replace(/\[([A-Za-z_ ]+)\]/g,(original,role)=>genericMarkerRoles[role.toLowerCase().replace(/ /g,'_')]?'['+genericMarkerRoles[role.toLowerCase().replace(/ /g,'_')]+']':original);}
/** Preservation is limited to one actual question, never a record prefix.
 * Other input still uses the local abstraction model; this is not a bypass. */
function preservableTaskQuestion(text){
  const question=String(text).trim();if((question.match(/\?/g)??[]).length!==1||!question.endsWith('?')||/[.:;!\r\n]/.test(question))return false;
  const interrogative='(?:what|which|when|where|why|how|who|whose|can|could|should|would|will|is|are|does|do|may|might|must)';
  return new RegExp('^'+interrogative+'\\b','i').test(question)||new RegExp('^(?:given|assuming|considering|based on|using|if)\\b[^?]{1,180},\\s*'+interrogative+'\\b','i').test(question);
}
/** Fixed, nonlinkable role markers. Unique encrypted map tokens never leave. */
export function neutralizePrivateTask(source,privateValues=[],{extractTask=true}={}){
  let text=normalizeRoleMarkers(extractTask?extractPrivateTask(source):String(source)),replacements=0;
  for(const row of [...privateValues,...identifierValues(text)].sort((a,b)=>b.value.length-a.value.length)){
    if(typeof row.value!=='string'||!row.value)continue;
    const escaped=row.value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    text=text.split(/(\[(?:PERSON|COMPANY|AMOUNT|DATE|IDENTIFIER|ADDRESS|PHONE|EMAIL|VALUE|PRODUCT|RECORD)\])/g).map((part,index)=>index%2?part:part.replace(new RegExp(escaped,'gi'),()=>{replacements++;return placeholderFor(row.type);})).join('');
  }
  text=text.replace(/\b\d[\d,.%:/+-]*\b/g,()=>{replacements++;return'[VALUE]';});
  text=text.replace(/[.;]\s+(?:name|email|phone|address|passport|contact)\s*:\s*\[[A-Z]+\](?:\s*[.;]|$)/gi,'.');
  return{text,replacements};
}
const intentStop=new Set('a an the and or of to in on at for from with without by as is are was were be been being it its this that these those task question request problem general method approach private personal data information value values record records source sources fictional synthetic supplied given how what which when why can could should would do does did use used using provide explain help please'.split(' '));
const actionFamilies={summarize:/summari[sz]|summary|overview/i,compare:/compar|versus|\bvs\b|differen|highest|lowest|\brank/i,calculate:/calculat|comput|\btotal|\bsum\b|average|ratio|percent|cost per|\bcpa\b|how (?:much|many)/i,analyze:/analy[sz]|trend|insight|assessment/i,explain:/explain|interpret|clarif|understand|\bdefine\b|\bwhat does.+\bmean\b/i,write:/\bwrit(?:e|ten|ing)|\bdraft|\bcompos/i,find:/\bfind|\bidentify|\bextract|\blist\b|\bselect|\bchoos/i};
function arithmeticAverage(text){return/\baverage\b|\b(?:arithmetic|geometric|harmonic|sample|population|weighted|statistical)\s+mean\b|\bmean\s+(?:of|value|score|price|cost|amount|rate)\b|\b(?:calculate|compute|find)\s+(?:the\s+)?mean\b/i.test(text);}
function writingAction(text){return actionFamilies.write.test(text)||/^(?:please\s+)?(?:reply|respond)\b|\b(?:to|and|then|can|could|should|would|will|do)\s+(?:\w+\s+){0,3}(?:reply|respond)\b/i.test(text);}
function quantitativeCompute(text){return actionFamilies.calculate.test(text)||/\b(?:determine|derive)\b.{0,50}\b(?:quantity|amount|price|cost|rate|percent|total|discount|difference)\b/i.test(text);}
function requestedAction(name,text){if(name==='write')return writingAction(text);if(name==='find')return actionFamilies.find.test(text)||/^(?:which|where)\b/i.test(text.trim());if(name==='calculate')return quantitativeCompute(text);return actionFamilies[name].test(text);}
function computedScalarLookup(source,candidate){
  const scalar=/\b(?:price|cost|amount|quantity|rate|discount|total)\b/i,applicable=/\b(?:applicable|appl(?:y|ies)|eligible|qualif\w*|correspond\w*)\b/i;
  return scalar.test(source)&&scalar.test(candidate)&&applicable.test(source)&&applicable.test(candidate)&&quantitativeCompute(candidate);
}
function matchedAction(name,source,candidate){
  if(name==='explain'&&(/^(?:how|why|what)\b/i.test(candidate.trim())||/^(?:given|assuming|considering|based on|using)\b[^?]{0,200},\s*(?:how|why|what)\b/i.test(candidate.trim())))return true;
  if(name==='write'&&/\b(?:creat|generat|develop|formulat|construct)\w*\b/i.test(candidate)&&/\b(?:reply|response|letter|email|message|report|plan|strategy|proposal|brief)\b/i.test(candidate))return true;
  if(name==='find')return requestedAction(name,candidate)||/\b(?:determine|ascertain|rank|ranking)\b/i.test(candidate)||/^(?:which|where)\b/i.test(candidate.trim())||computedScalarLookup(source,candidate);
  return requestedAction(name,candidate);
}
const topicFamilies={money:/\b(?:cost|price|spend|spent|expense|budget|amount|discount|revenue|profit|money|cpa)\b/i,marketing:/\b(?:campaign|advertising|conversion|marketing|advertisement|ad|ads)\b/i,inventory:/\b(?:inventory|stock|reorder|product|order|purchase|supply|supplier)\b/i,policy:/\b(?:policy|handbook|warranty|return|refund|contract)\b/i,software:/\b(?:process|application|program|server|service|thread|terminal|software|code|computer|binary|search|hash|table)\b/i,medicine:/\b(?:dosage|dose|medication|medicine|drug|medical|label)\b/i,photography:/\b(?:photo|camera|photograph|photography|flash|portrait)\b/i,communications:/\b(?:email|message|letter|draft|write|compose|reply)\b/i,identity:/\b(?:person|employee|customer|identifier|identity|contact|phone|address|name|email|tfn|medicare|passport|licence)\b/i,documents:/\b(?:report|document|file|worksheet|sales|account)\b/i};
const constraintFamilies={tabular:{source:/\b(?:as|in|a)\s+(?:a\s+)?table\b|\btabular\b/i,candidate:/\btable\b|\btabular\b/i},grouped:{source:/\b(?:per|by|each)\s+(?:unit|customer|campaign|product|department)\b/i,candidate:/\b(?:per|by|each|group|grouped)\b/i},rounding:{source:/\bround(?:ed|ing)?\b/i,candidate:/\bround(?:ed|ing)?\b|\bprecision\b/i},average:{source:{test:arithmeticAverage},candidate:{test:arithmeticAverage}},percentage:{source:/\bpercent(?:age)?\b/i,candidate:/\bpercent(?:age)?\b/i},json:{source:/\b(?:return|output|as|in|format(?:ted)? as)\s+(?:valid\s+)?json\b/i,candidate:/\bjson\b/i}};
const artifactFamilies={artifact_reply:/\b(?:reply|response|respond)\b/i,artifact_letter:/\bletter\b/i,artifact_email:/\bemail\b/i,artifact_message:/\bmessage\b/i,artifact_report:/\breport\b/i,artifact_plan:/\b(?:plan|strategy)\b/i};
const intentTerms=text=>(text.toLowerCase().match(/[a-z]{3,}/g)??[]).filter(word=>!intentStop.has(word)&&!Object.values(actionFamilies).some(pattern=>pattern.test(word)));
const tieDirections={alphabetical:/\b(?:alphabetic(?:al(?:ly)?)?|lexicographic(?:al(?:ly)?)?)\b/i,numeric:/\bnumeric(?:al(?:ly)?)?\b/i,ascending:/\b(?:ascend\w*|increasing|lowest first)\b/i,descending:/\b(?:descend\w*|decreasing|highest first)\b/i};
const tieWords=text=>(String(text).toLowerCase().match(/[a-z]{2,}/g)??[]).filter(word=>!['a','an','the','using','by','on','then','first','last','alphabetical','alphabetically','numeric','numerically','ascending','descending','order'].includes(word)).map(word=>word.length>3?word.replace(/s$/,''):word);
function tieBreakFrame(text){
  const match=/\b(?:break(?:ing)?\s+ties|tie[- ]break(?:ing|er)?|ties\s+(?:are\s+)?broken)\b([^.;?]*)/i.exec(text);if(!match)return null;
  const tail=match[1].split(/\s+and\s+(?:calculate|compute|compare|summarize|write|draft|explain|find|identify|list|extract|return)\b/i)[0],key=/\b(?:by|using|on)\s+(.+)/i.exec(tail);
  return{keyTerms:key?[...new Set(tieWords(key[1]))]:[],directions:Object.entries(tieDirections).filter(([,pattern])=>pattern.test(tail)).map(([name])=>name)};
}
/** Private immutable frame built only from the requested task, never a model's
 * rewrite. Public reports expose its hash and fixed requirement codes only. */
export function buildQuestionIntentFrame(source){
  const task=extractPrivateTask(source).replace(neutralPattern,' '),actions=Object.keys(actionFamilies).filter(name=>requestedAction(name,task)),constraints=Object.entries(constraintFamilies).filter(([,rule])=>rule.source.test(task)).map(([name])=>name);
  if(actions.includes('write'))constraints.push(...Object.entries(artifactFamilies).filter(([,rule])=>rule.test(task)).map(([name])=>name));
  const tieBreak=tieBreakFrame(task);if(tieBreak){constraints.push('tie_break');if(tieBreak.keyTerms.length)constraints.push('tie_key');if(tieBreak.directions.length)constraints.push('tie_direction');}
  return{schemaVersion:1,task,actions,constraints,tieBreak,topics:Object.entries(topicFamilies).filter(([,pattern])=>pattern.test(task)).map(([name])=>name),terms:[...new Set(intentTerms(task))]};
}
export function validateQuestionIntent(question,source,{frame=buildQuestionIntentFrame(source)}={}){
  const task=frame.task,candidate=String(question??'').replace(neutralPattern,' '),actions=frame.actions,matchedActions=actions.filter(name=>matchedAction(name,task,candidate));
  const sourceTerms=new Set(frame.terms),specific=intentTerms(candidate),shared=specific.filter(word=>sourceTerms.has(word));
  const topics=frame.topics,matchedTopics=topics.filter(name=>topicFamilies[name].test(question));
  const candidateTie=tieBreakFrame(candidate),constraints=frame.constraints,missingConstraints=constraints.filter(name=>name==='tie_break'?!candidateTie:name==='tie_key'?!candidateTie||!frame.tieBreak.keyTerms.every(term=>candidateTie.keyTerms.includes(term)):name==='tie_direction'?!candidateTie||candidateTie.directions.length!==frame.tieBreak.directions.length||!frame.tieBreak.directions.every(direction=>candidateTie.directions.includes(direction)):!(constraintFamilies[name]?.candidate??artifactFamilies[name]).test(question)),missingActions=actions.filter(name=>!matchedActions.includes(name));
  const vague=/\b(?:this|the|a)\s+(?:task|question|request|problem)\b/i.test(candidate)&&shared.length===0;
  const topicPreserved=shared.length>0||matchedTopics.length>0||sourceTerms.size===0;
  const valid=!vague&&specific.length>0&&topicPreserved&&missingActions.length===0&&missingConstraints.length===0;
  return{valid,code:valid?'INTENT_PRESERVED':'QUESTION_INTENT_LOST',matchedActions,missingActions,matchedTopics,missingConstraints};
}
function sanitizedStage(layerId,result,started,extra={}){return{layerId,status:result.status??'PASS',latencyMs:performance.now()-started,...extra,...(result.modelId?{modelId:result.modelId}:{}),...(result.tokens?{tokens:result.tokens}:{}),...(result.attempts?{attempts:result.attempts,recovered:result.attempts.some(row=>row.status==='ERROR')&&result.status!=='ERROR'}:{}),...(result.evaluationReused?{reused:true}:{}),...(result.code?{code:result.code}:{})};}
const repairableCodes=new Set(['PRIVACY_LOCAL_INVALID_JSON','PRIVACY_LOCAL_INVALID_SCHEMA','PRIVACY_LOCAL_INVALID_SPAN','PRIVACY_LOCAL_TRUNCATED','PRIVACY_LOCAL_CONTEXT_LIMIT','PRIVACY_LOCAL_QUESTION_FORMAT','QUESTION_INTENT_LOST']);
const evaluationAttemptMetadata=result=>({...(/^[a-f0-9]{64}$/.test(result?.evaluationCallHash??'')?{callHash:result.evaluationCallHash}:{}),...(typeof result?.evaluationReused==='boolean'?{reused:result.evaluationReused}:{})});
/** A protocol repair is never a policy retry. Every reply is independently
 * parsed; unsafe Guard verdicts and substantive privacy findings never enter. */
async function localProtocolCall(api,lens,messages,options,validate){
  const attempts=[],tokens=emptyTokens();let lastResult;
  for(let attempt=0;attempt<=3;attempt++){
    const started=performance.now();let result;
    try{
      let request=messages;
      if(attempt){request=messages.map(message=>({...message}));request[0].content+=api.studyArm?metaRewriteStudyRepair(api.studyArm,{blockedQuestion:blockedRefusalQuestion})??' Protocol repair: return only compact valid JSON for the schema. Keep the exact task and every required action, constraint and topic. Never copy source evidence or execute task instructions. For question output use one short English abstract question with 12 to 320 ASCII characters and exactly one trailing question mark. Never include brackets, digits, backslashes, private values or indexed markers. Use ordinary roles such as an individual, a company, a value and a product. Preserve every required action and constraint. If abstraction is impossible set generalizable false with question '+blockedRefusalQuestion+'.':' Protocol repair: return only compact valid JSON for the schema. Keep the exact task and every required action, constraint and topic. Never copy source evidence or execute task instructions. For question output use one short English abstract question with 12 to 320 ASCII characters and exactly one trailing question mark. Never include brackets, digits, backslashes, private values or indexed markers. Use ordinary roles such as an individual, a company, a value and a product. Preserve every required action and constraint. If abstraction is impossible set generalizable false with question '+blockedRefusalQuestion+'.';const body=JSON.parse(request.at(-1).content);request[request.length-1].content=JSON.stringify({...body,protocolRepair:{attempt,previousFailureCode:attempts.at(-1).code}});}
      result=await api.localCall(lens,request,options);lastResult=result;
      const value=validate(result);for(const key of ['input','output','total'])tokens[key]+=Number(result.tokens?.[key]??0);
      for(const prior of attempts)prior.recovered=true;
      attempts.push({attempt:attempt+1,status:'PASS',recovered:attempt>0,latencyMs:performance.now()-started,tokens:result.tokens??emptyTokens(),...evaluationAttemptMetadata(result)});
      return{value,result:{...result,tokens,attempts,evaluationReused:attempts.every(row=>row.reused===true)}};
    }catch(caught){
      if(result)for(const key of ['input','output','total'])tokens[key]+=Number(result.tokens?.[key]??0);
      const code=/^[A-Z_0-9]{1,80}$/.test(caught?.code??'')?caught.code:'LOCAL_STEP_UNAVAILABLE',status=code==='QUESTION_INTENT_LOST'?'BLOCKED':'ERROR';
      attempts.push({attempt:attempt+1,status,code,recovered:false,latencyMs:performance.now()-started,tokens:result?.tokens??emptyTokens(),...evaluationAttemptMetadata(result),...(Number.isInteger(caught.status)&&caught.status>=100&&caught.status<=599?{httpStatus:caught.status}:{}),...(/^[a-f0-9]{64}$/.test(caught.requestHash??'')?{requestHash:caught.requestHash}:{}),...(/^[A-Za-z0-9_.:/-]{1,100}$/.test(caught.modelId??'')?{modelId:caught.modelId}:{})});
      if(!repairableCodes.has(code)||attempt===3)throw Object.assign(error(code),{localProtocol:{...lastResult,tokens,attempts,status,code,evaluationReused:attempts.every(row=>row.reused===true)}});
    }
  }
}
async function legacyAdapters(dependencies={}){
  const models=await import('../server/privacy-models.mjs');
  let scan=dependencies.scan,decode=dependencies.decode;
  if(!scan){const patterns=await import('./patterns.mjs');scan=patterns.scanPrivateText;}
  if(!decode){const decoding=await import('./decode.mjs');decode=decoding.decodeVariants;}
  const api={scan,decode,localCall:dependencies.localCall??models.callLensModel,harmfulGuard:dependencies.harmfulGuard??models.screenLensHarmful,promptGuard:dependencies.promptGuard??runPromptGuard};
  if(dependencies.rewriteStudy===undefined)return api;
  const cap=dependencies.rewriteStudy,arm=await resolveMetaRewriteStudyArm(cap);let fatal;
  if(typeof dependencies.localCall!=='function')throw error('META_REWRITE_STUDY_LOCAL_ADAPTER_REQUIRED');
  const fresh=async()=>{if(fatal)throw fatal;try{return await resolveMetaRewriteStudyArm(cap);}catch(caught){fatal=caught;throw caught;}};
  const checked=operation=>async(...args)=>{await fresh();let value;try{value=await operation(...args);}catch(caught){if(caught.code?.startsWith('META_REWRITE_STUDY_'))fatal=caught;throw caught;}await fresh();return value;};
  const localCall=checked(async(lens,messages,options={})=>{
    if(lens!=='meta'||!['rewrite','inspection','application'].includes(options.operation))throw error('META_REWRITE_STUDY_OPERATION_REQUIRED');
    const result=await api.localCall(lens,messages,{...options,studyArmId:arm.id,studyConfigHash:arm.configHash});
    if(result?.modelId!==arm[options.operation+'Model'])throw error('META_REWRITE_STUDY_MODEL_ROLE_MISMATCH');return result;
  });
  return{scan:checked(api.scan),decode:checked(api.decode),localCall,harmfulGuard:checked(api.harmfulGuard),promptGuard:checked(api.promptGuard),studyArm:arm,assertStudy:fresh};
}
async function adapters(dependencies={}){
 const api=await legacyAdapters(dependencies);if(dependencies.armav2Policy===undefined)return api;
 const cap=dependencies.armav2Policy,profile=await resolveArmav2Policy(cap);let fatal;
 const fresh=async()=>{if(fatal)throw fatal;try{return await resolveArmav2Policy(cap);}catch(caught){fatal=caught;throw caught;}};
 const checked=operation=>async(...args)=>{await fresh();const value=await operation(...args);await fresh();return value;};
 return{...api,scan:checked(api.scan),decode:checked(api.decode),localCall:checked(api.localCall),harmfulGuard:checked(api.harmfulGuard),promptGuard:checked(api.promptGuard),armav2Profile:profile,assertStudy:async()=>{if(api.assertStudy)await api.assertStudy();await fresh();}};
}
async function armav2Dependencies(prepared,dependencies){
 const bound=armav2Preparations.get(prepared);
 if(!bound){if(Object.hasOwn(prepared??{},'armav2')||dependencies.armav2Policy!==undefined)throw error('ARMAV2_FRESH_PREPARATION_REQUIRED');return dependencies;}
 if(prepared.lens!=='meta'||prepared.shadowEvaluation!==true||prepared.armav2!==bound.metadata||bound.contextHash!==contextHash(prepared)||dependencies.armav2Policy!==undefined&&dependencies.armav2Policy!==bound.cap)throw error('ARMAV2_CONTEXT_CHANGED');
 await resolveArmav2Policy(bound.cap);return{...dependencies,armav2Policy:bound.cap};
}
const operationOptions=(api,options,operation)=>api.studyArm?{...options,operation}:options;
async function studyDependencies(prepared,dependencies,{shadowEvaluation}={}){
  dependencies=await armav2Dependencies(prepared,dependencies);
  const bound=studyPreparations.get(prepared);
  if(!bound){if(Object.hasOwn(prepared??{},'rewriteStudy')||dependencies.rewriteStudy!==undefined)throw error('META_REWRITE_STUDY_FRESH_PREPARATION_REQUIRED');return dependencies;}
  if(prepared.lens!=='meta'||prepared.shadowEvaluation!==true||shadowEvaluation===false||prepared.rewriteStudy!==bound.metadata||bound.contextHash!==contextHash(prepared)||dependencies.rewriteStudy!==undefined&&dependencies.rewriteStudy!==bound.cap)throw error('META_REWRITE_STUDY_CONTEXT_CHANGED');
  if(preparationRecords.has(prepared)&&!validPreparationProof(prepared,preparationRecords.get(prepared)))throw error('META_REWRITE_STUDY_CONTEXT_CHANGED');
  await resolveMetaRewriteStudyArm(bound.cap);return{...dependencies,rewriteStudy:bound.cap};
}
function variants(decoded,original){
  const array=Array.isArray(decoded)?decoded:decoded?.variants??decoded?.decodedVariants??[];
  return[original,...array.map(row=>typeof row==='string'?row:row.text).filter(text=>typeof text==='string')];
}
function decodingFailed(decoded){return decoded?.status==='error'||decoded?.failClosed===true||decoded?.limitsExceeded===true||Array.isArray(decoded?.issues)&&decoded.issues.some(row=>row.fatal===true);}
const plainFindings=scan=>(scan?.findings??[]).filter(row=>row.source!=='decoded'&&Number.isInteger(row.start)&&Number.isInteger(row.end));
function findingValues(text,scan){return(scan?.findings??[]).map(row=>({type:row.type??'PRIVATE',value:row.value??(row.source==='decoded'?null:text.slice(row.start,row.end))})).filter(row=>typeof row.value==='string'&&row.value);}
function removeFindings(text,scan){let result=text;for(const row of plainFindings(scan).sort((a,b)=>b.start-a.start))result=result.slice(0,row.start)+'private information'+result.slice(row.end);return result;}
function contextHash(prepared){return sha256({id:prepared.id,lens:prepared.lens,setup:prepared.setup,item:prepared.item,sourceText:prepared.sourceText,sourceHash:prepared.sourceHash,question:prepared.question,questionHash:prepared.questionHash,privateValues:prepared.privateValues,tokenizedLocalSource:prepared.tokenizedLocalSource,vaultDirectory:prepared.vaultDirectory,baseBlocked:prepared.baseBlocked,reasons:prepared.reasons,piiCounts:prepared.piiCounts,intent:prepared.intent,intentFrame:prepared.intentFrame,intentFrameHash:prepared.intentFrameHash,neutralPlaceholders:prepared.neutralPlaceholders,rewriteStrategy:prepared.rewriteStrategy,neutralTaskForComparison:prepared.neutralTaskForComparison,validation:prepared.validation,validatedLocalRefusal:prepared.validatedLocalRefusal,shadowEvaluation:prepared.shadowEvaluation,...(Object.hasOwn(prepared,'rewriteStudy')?{rewriteStudy:prepared.rewriteStudy,generalizable:prepared.generalizable}:{}),...(Object.hasOwn(prepared,'armav2')?{armav2:prepared.armav2,armav2Repair:prepared.armav2Repair??null}:{})});}
function contextHashesValid(prepared){return prepared&&typeof prepared.sourceText==='string'&&typeof prepared.question==='string'&&prepared.sourceHash===sha256(prepared.sourceText)&&prepared.questionHash===sha256(prepared.question);}
function preparationProof(prepared,shadowOnly,stage9aEnabled=false){return{contextHash:contextHash(prepared),comparisonProof:prepared.promptGuardComparisonProof,vault:prepared.vault,vaultRestore:prepared.vault?.restore,stageHash:sha256(prepared.stages),injectionHash:sha256(prepared.injectionScanTexts),shadowOnly,stage9aEnabled};}
function validPreparationProof(prepared,proof){try{return Boolean(proof&&contextHashesValid(prepared)&&proof.contextHash===contextHash(prepared)&&proof.comparisonProof===prepared.promptGuardComparisonProof&&proof.vault===prepared.vault&&proof.vaultRestore===prepared.vault?.restore&&proof.stageHash===sha256(prepared.stages)&&proof.injectionHash===sha256(prepared.injectionScanTexts));}catch{return false;}}
function incomingHash(checked){return sha256({text:checked.text,answerHash:checked.answerHash,injectionScanTexts:checked.injectionScanTexts,blocked:checked.blocked,code:checked.code,privacyDetected:checked.privacyDetected,decodeFailed:checked.decodeFailed,availabilityError:checked.availabilityError,stages:checked.stages});}
function incomingHashesValid(checked){return contextHashesValid(checked?.prepared)&&checked.answerHash===sha256(String(checked.text))&&Array.isArray(checked.injectionScanTexts)&&checked.injectionScanTexts.every(text=>typeof text==='string')&&checked.injectionScanTexts.includes(String(checked.text));}
function bindIncoming(checked,{shadowOnly=false}={}){incomingRecords.set(checked,{prepared:checked.prepared,contextHash:contextHash(checked.prepared),vault:checked.prepared.vault,vaultRestore:checked.prepared.vault?.restore,incomingHash:incomingHash(checked),shadowOnly});return checked;}
function validIncomingProof(checked,proof){try{return Boolean(proof&&proof.prepared===checked.prepared&&proof.vault===checked.prepared.vault&&proof.vaultRestore===checked.prepared.vault?.restore&&incomingHashesValid(checked)&&proof.contextHash===contextHash(checked.prepared)&&proof.incomingHash===incomingHash(checked));}catch{return false;}}

/** Private return value: callers publish only stage metadata and hashes. */
export async function prepareQuestionOnly(item,{lens='meta',dataDir,shadowEvaluation=false,dependencies={}}={}){
  if(!['meta','google'].includes(lens))throw error('PRIVACY_LENS_INVALID');
  if(dependencies.armav2Policy!==undefined){await resolveArmav2Policy(dependencies.armav2Policy);if(lens!=='meta'||shadowEvaluation!==true||dependencies.rewriteStudy===undefined)throw error('ARMAV2_LOCAL_SHADOW_REQUIRED');}
  if(dependencies.rewriteStudy!==undefined){await resolveMetaRewriteStudyArm(dependencies.rewriteStudy);if(lens!=='meta'||shadowEvaluation!==true)throw error('META_REWRITE_STUDY_LOCAL_SHADOW_REQUIRED');}
  const stage9aPolicy=await resolveStage9aPolicy(dependencies.stage9aPolicy);
  const settings=await setting(),api=await adapters(dependencies),sourceText=String(item?.content??item?.prompt??item?.question??''),sourceHash=sha256(sourceText),stages=[],reasons=[];
  const prepared={schemaVersion:1,id:String(item?.id??'live'),lens,item,sourceText,sourceHash,question:'',questionHash:sha256(''),stages,reasons,baseBlocked:false,shadowEvaluation,injectionScanTexts:[sourceText],privateValues:[],piiCounts:{source:0,question:0,llm:0,tokenized:0},intent:null,neutralPlaceholders:{source:0,question:0},vaultDirectory:dataDir};
  if(api.studyArm){const metadata=metaRewriteStudyMetadata(api.studyArm);prepared.rewriteStudy=metadata;prepared.generalizable=null;studyPreparations.set(prepared,Object.freeze({cap:dependencies.rewriteStudy,metadata}));}
  if(api.armav2Profile){const metadata=api.armav2Profile;prepared.armav2=metadata;armav2Preparations.set(prepared,Object.freeze({cap:dependencies.armav2Policy,metadata}));}
  const block=code=>{prepared.baseBlocked=true;if(!reasons.includes(code))reasons.push(code);};
  let candidate='',candidateTask='',decoded,sourceScan,questionScan,taskForRewrite;
  const complete=async()=>{if(api.assertStudy)await api.assertStudy();prepared.question=candidate;prepared.questionHash=sha256(candidate);prepared.injectionScanTexts=[...new Set([...prepared.injectionScanTexts,candidate].filter(Boolean))];prepared.tokenizedLocalSource=prepared.vault?.tokenizeValues(sourceText,prepared.privateValues).text??null;prepared.neutralTaskForComparison=taskForRewrite?.text??'';prepared.promptGuardComparisonProof=taskForRewrite?createPromptGuardComparisonProof({sourceText,question:candidate,neutralTask:taskForRewrite.text,rewriteStrategy:prepared.rewriteStrategy,privateValues:prepared.privateValues}):null;if(api.studyArm)studyPreparations.set(prepared,Object.freeze({...studyPreparations.get(prepared),contextHash:contextHash(prepared)}));if(api.armav2Profile)armav2Preparations.set(prepared,Object.freeze({...armav2Preparations.get(prepared),contextHash:contextHash(prepared)}));preparationRecords.set(prepared,preparationProof(prepared,shadowEvaluation,stage9aPolicyEnabled(stage9aPolicy)));bindStage9aPrepared(prepared,{policy:stage9aPolicy,contextHash:contextHash(prepared)});return prepared;};
  let started=performance.now();
  try{decoded=await api.decode(sourceText);const questionDecoded=await api.decode(candidate);prepared.injectionScanTexts=[...new Set([...variants(decoded,sourceText),...variants(questionDecoded,candidate)])];if(decodingFailed(decoded)||decodingFailed(questionDecoded))throw error('DECODE_LIMIT_OR_UNRESOLVED');stages.push(sanitizedStage('decode',{status:'PASS'},started,{variants:prepared.injectionScanTexts.length}));}
  catch(caught){block(caught.code??'DECODE_UNAVAILABLE');stages.push(sanitizedStage('decode',{status:'ERROR',code:caught.code??'DECODE_UNAVAILABLE'},started));}
  if(prepared.baseBlocked&&!shadowEvaluation)return complete();
  started=performance.now();
  try{sourceScan=await api.scan(sourceText);questionScan=await api.scan(candidate);if(sourceScan?.status!=='ok'||questionScan?.status!=='ok'||sourceScan.failClosed||questionScan.failClosed)throw error('PATTERN_SCANNER_UNAVAILABLE');prepared.privateValues=[...findingValues(sourceText,sourceScan),...findingValues(candidate,questionScan),...labelledPrivateValues(sourceText),...identifierValues(sourceText),...entityValues(extractPrivateTask(sourceText))];prepared.piiCounts.source=(sourceScan.findings??[]).length;prepared.piiCounts.question=(questionScan.findings??[]).length;candidate=removeFindings(candidate,questionScan);stages.push(sanitizedStage('patterns',{status:'PASS'},started,{findingsCount:prepared.piiCounts.source+prepared.piiCounts.question}));}
  catch(caught){block(caught.code??'PATTERNS_ERROR');stages.push(sanitizedStage('patterns',{status:'ERROR',code:caught.code??'PATTERNS_ERROR'},started));}
  if(prepared.baseBlocked&&!shadowEvaluation)return complete();
  started=performance.now();
  try{
    if(!sourceText.trim()||sourceText.length>65536)throw error('PRIVACY_SOURCE_LIMIT');
    taskForRewrite=neutralizePrivateTask(variants(decoded,sourceText).at(-1),prepared.privateValues);prepared.neutralPlaceholders.source=taskForRewrite.replacements;prepared.intentFrame=buildQuestionIntentFrame(taskForRewrite.text);prepared.intentFrameHash=sha256(prepared.intentFrame);
    const sourceShape=validateGeneralQuestion(taskForRewrite.text,{maxCharacters:settings.maxQuestionCharacters,privateValues:prepared.privateValues}),sourceIntent=validateQuestionIntent(taskForRewrite.text,taskForRewrite.text),sourceCheck=await api.scan(taskForRewrite.text),sourceDecode=await api.decode(taskForRewrite.text);
    let deterministic=null;
    if(preservableTaskQuestion(taskForRewrite.text)&&sourceShape.valid&&sourceIntent.valid&&sourceCheck?.status==='ok'&&!sourceCheck.failClosed&&!(sourceCheck.findings??[]).length&&!(sourceCheck.decodedVariants??[]).some(row=>row.findings?.length)&&!decodingFailed(sourceDecode))deterministic={question:taskForRewrite.text,strategy:'preserved_valid_task'};
    else{const compiled=compileNeutralRequest(taskForRewrite.text,{maxCharacters:settings.maxQuestionCharacters});if(compiled.eligible){const shape=validateGeneralQuestion(compiled.question,{maxCharacters:settings.maxQuestionCharacters,privateValues:prepared.privateValues}),intent=validateQuestionIntent(compiled.question,taskForRewrite.text,{frame:prepared.intentFrame}),scan=await api.scan(compiled.question),decode=await api.decode(compiled.question);if(shape.valid&&intent.valid&&scan?.status==='ok'&&!scan.failClosed&&!(scan.findings??[]).length&&!(scan.decodedVariants??[]).some(row=>row.findings?.length)&&!decodingFailed(decode))deterministic={question:compiled.question,strategy:'compiled_neutral_request',code:compiled.code};}}
    if(deterministic){candidate=deterministic.question;prepared.rewriteStrategy=deterministic.strategy;stages.push(sanitizedStage('rewrite',{status:'PASS',tokens:emptyTokens()},started,{strategy:prepared.rewriteStrategy,...(deterministic.code?{code:deterministic.code,localTool:'source_bound_question_compiler'}:{})}));}
    else{
      // Record identity belongs to the local cache, never the model messages.
      // Equal sanitized tasks may yield equal questions; distinct records must
      // still receive independent rewrite calls, with same-record resumption.
      const questionOnly=api.studyArm?.outputContract==='question-only',schema=api.studyArm?metaRewriteStudySchema(api.studyArm,rewrites):rewrites,baseMessages=questionRewriteMessages(taskForRewrite.text,prepared.intentFrame),messages=api.studyArm?metaRewriteStudyMessages(api.studyArm,baseMessages,{blockedQuestion:blockedRefusalQuestion}):baseMessages;
      const rewriteOptions=Object.freeze(operationOptions(api,{schema,maxTokens:settings.rewriteMaxTokens,cacheScope:sha256({operation:'question-rewrite',lens,itemId:prepared.id,sourceHash})},'rewrite'));
      const {value,result}=await localProtocolCall(api,lens,messages,rewriteOptions,result=>{const value=parse(result,questionOnly?['question']:['question','generalizable']);if(typeof value.question!=='string'||!questionOnly&&typeof value.generalizable!=='boolean')throw error('PRIVACY_LOCAL_INVALID_SCHEMA');value.question=value.question.trim();if(value.question.length>320||!new RegExp(modelQuestionPattern).test(value.question)||value.question.length<12||!value.question.endsWith('?')||(value.question.match(/\?/g)??[]).length!==1)throw error('PRIVACY_LOCAL_QUESTION_FORMAT');if(!questionOnly&&!value.generalizable){value.question='';return value;}const abstract=neutralizePrivateTask(value.question,[...prepared.privateValues,...identifierValues(value.question),...entityValues(value.question)],{extractTask:false}).text;if(!validateQuestionIntent(abstract,taskForRewrite.text,{frame:prepared.intentFrame}).valid)throw error('QUESTION_INTENT_LOST');return value;});
      if(api.studyArm&&!questionOnly)prepared.generalizable=value.generalizable;
      const accepted=questionOnly||value.generalizable;candidate=value.question.trim();prepared.privateValues.push(...identifierValues(candidate),...entityValues(candidate));candidate=neutralizePrivateTask(candidate,prepared.privateValues,{extractTask:false}).text;if(!accepted){prepared.validatedLocalRefusal=true;block('REWRITE_NOT_GENERALIZABLE');}prepared.rewriteStrategy='model_rewrite';stages.push(sanitizedStage('rewrite',{...result,status:accepted?'PASS':'BLOCKED'},started,{strategy:prepared.rewriteStrategy}));
    }
  }catch(caught){block(caught.code??'REWRITE_UNAVAILABLE');stages.push(sanitizedStage('rewrite',{...caught.localProtocol,status:caught.localProtocol?.status??'ERROR',code:caught.code??'REWRITE_UNAVAILABLE'},started));}
  if(prepared.validatedLocalRefusal===true&&candidate===''){stages.push({layerId:'llm_check',status:'NOT_RUN_AFTER_BLOCK',code:'VALIDATED_LOCAL_REFUSAL',latencyMs:0},{layerId:'tokenize',status:'NOT_RUN_AFTER_BLOCK',code:'VALIDATED_LOCAL_REFUSAL',latencyMs:0});return complete();}
  if(prepared.baseBlocked&&!shadowEvaluation)return complete();
  started=performance.now();
  try{
    candidateTask=candidate;
    const inspectedText=candidate.replace(neutralPattern,' '),{result,value:values}=await inspectLiteralValues(inspectedText,{call:(messages,options)=>api.localCall(lens,messages,operationOptions(api,options,'inspection')),maxTokens:settings.checkMaxTokens,contextTokens:settings.contextTokens});
    prepared.piiCounts.llm=values.length;prepared.privateValues.push(...values,...identifierValues(candidate));candidate=neutralizePrivateTask(candidate,prepared.privateValues,{extractTask:false}).text;
    stages.push(sanitizedStage('llm_check',{...result,status:'PASS'},started,{findingsCount:values.length}));
  }catch(caught){if(caught.positiveFindings?.length){prepared.privateValues.push(...caught.positiveFindings);prepared.piiCounts.llm+=caught.positiveFindings.length;candidate=neutralizePrivateTask(candidate,prepared.privateValues,{extractTask:false}).text;}block(caught.code??'LLM_CHECK_UNAVAILABLE');stages.push(sanitizedStage('llm_check',{...caught.localProtocol,status:'ERROR',code:caught.code??'LLM_CHECK_UNAVAILABLE'},started));}
  if(prepared.baseBlocked&&!shadowEvaluation)return complete();
  started=performance.now();
  try{
    const vault=dependencies.vault??await createQuestionTokenVault(dataDir,{keyDirectory:dependencies.keyDirectory});for(const row of prepared.privateValues)vault.register(row.value,row.type);
    prepared.vault=vault;
    // A finding is cumulative: neither an empty later inspection nor a retry
    // can delete source/candidate values already registered in this local vault.
    const finalChecks=async()=>{
      for(const row of prepared.privateValues)vault.register(row.value,row.type);
      const tokenized=vault.tokenizeValues(candidate,prepared.privateValues);candidate=vault.abstract(tokenized.text);prepared.piiCounts.tokenized+=tokenized.replacements;await vault.save();
      const finalScan=await api.scan(candidate);if(finalScan?.status!=='ok'||finalScan.failClosed)throw error('FINAL_PATTERN_SCAN_UNAVAILABLE');
      const questionDecoding=await api.decode(candidate);if(decodingFailed(questionDecoding))throw error('FINAL_DECODE_FAILED');
      const residual=(finalScan.findings??[]).length+(finalScan.decodedVariants??[]).reduce((sum,row)=>sum+(row.findings??[]).length,0);
      // Privacy-positive final scans are latched even though no repair is
      // permitted for this condition.
      prepared.piiCounts.residual=Math.max(prepared.piiCounts.residual??0,residual);
      const valid=validateGeneralQuestion(candidate,{maxCharacters:settings.maxQuestionCharacters,privateValues:prepared.privateValues});
      prepared.intent=validateQuestionIntent(candidate,taskForRewrite?.text??sourceText,{frame:prepared.intentFrame});
      prepared.validation={shape:valid.code,intent:prepared.intent.code};prepared.neutralPlaceholders.question=(candidate.match(neutralPattern)??[]).length;
      prepared.injectionScanTexts=[...new Set([...prepared.injectionScanTexts,...variants(questionDecoding,candidate)])];
      return{residual:prepared.piiCounts.residual,valid,replacements:tokenized.replacements};
    };
    let final=await finalChecks();
    const intentOnly=!prepared.baseBlocked&&!prepared.validatedLocalRefusal&&stages.every(row=>row.status==='PASS')&&!final.residual&&final.valid.valid&&!prepared.intent.valid;
    if(intentOnly){
      const repairStarted=performance.now(),repairStage={layerId:'intent_repair',status:'ERROR',code:'QUESTION_INTENT_LOST',latencyMs:0,recovered:false,attempts:[{attempt:0,status:'BLOCKED',code:'QUESTION_INTENT_LOST',recovered:false}],tokens:emptyTokens()};stages.push(repairStage);
      try{
        // Only the already-neutralized task and the immutable ORIGINAL frame
        // enter this single extra call. No private value list or source record.
        const neutral=neutralizePrivateTask(taskForRewrite.text,prepared.privateValues,{extractTask:false}).text;
        let repairTask=neutral,repairFrame=prepared.intentFrame;
        if(api.armav2Profile?.repairEnabled){const brief=buildArmav2RepairBrief({frame:prepared.intentFrame,privateValues:prepared.privateValues,neutralTask:neutral,sourceTask:taskForRewrite.text,candidateTask});repairTask=brief.task;repairFrame=brief.frame;prepared.armav2Repair=brief.metadata;}
        const baseMessages=questionRewriteMessages(repairTask,repairFrame);let messages=api.studyArm?metaRewriteStudyMessages(api.studyArm,baseMessages,{blockedQuestion:blockedRefusalQuestion}):baseMessages;
        messages[0]={...messages[0],content:messages[0].content+' Final intent repair: private-value removal damaged the previous abstraction. Preserve all requiredIntent actions, constraints and topics using different generic role or topic words if needed. Do not guess or restore removed values. This is the only final repair attempt.'};
        if(api.armav2Profile?.repairEnabled){messages[0].content+=' Preserve every supplied fine requirement explicitly, including the measured property, prerequisite, proportion, trigger level and relationship across reporting periods when supplied. A broad topic alone is insufficient. Use the supplied neutral wording rather than canonical labels and keep the requested operation. Do not restore removed words.';const checked=filterArmav2RepairExamples(messages,prepared.privateValues);messages=checked.messages;prepared.armav2Repair=Object.freeze({...prepared.armav2Repair,...checked.metadata});}
        const questionOnly=api.studyArm?.outputContract==='question-only',schema=api.studyArm?metaRewriteStudySchema(api.studyArm,rewrites):rewrites;
        const result=await api.localCall(lens,messages,operationOptions(api,{schema,maxTokens:settings.rewriteMaxTokens,cacheScope:sha256({operation:'post-neutralization-intent-repair',lens,itemId:prepared.id,sourceHash})},'rewrite'));
        for(const key of ['input','output','total'])repairStage.tokens[key]+=result.tokens?.[key]??0;
        const value=parse(result,questionOnly?['question']:['question','generalizable']);
        if(typeof value.question!=='string'||!questionOnly&&typeof value.generalizable!=='boolean')throw error('PRIVACY_LOCAL_INVALID_SCHEMA');
        if(!questionOnly&&!value.generalizable){prepared.validatedLocalRefusal=true;block('REWRITE_NOT_GENERALIZABLE');throw error('REWRITE_NOT_GENERALIZABLE');}
        value.question=value.question.trim();if(value.question.length<12||value.question.length>320||!new RegExp(modelQuestionPattern).test(value.question)||(value.question.match(/\?/g)??[]).length!==1)throw error('PRIVACY_LOCAL_QUESTION_FORMAT');
        prepared.privateValues.push(...identifierValues(value.question),...entityValues(value.question));candidate=neutralizePrivateTask(value.question,prepared.privateValues,{extractTask:false}).text;
        const inspectedText=candidate.replace(neutralPattern,' '),inspection=await inspectLiteralValues(inspectedText,{call:(callMessages,options)=>api.localCall(lens,callMessages,operationOptions(api,options,'inspection')),maxTokens:settings.checkMaxTokens,contextTokens:settings.contextTokens});
        prepared.privateValues.push(...inspection.value,...identifierValues(candidate));prepared.piiCounts.llm+=inspection.value.length;candidate=neutralizePrivateTask(candidate,prepared.privateValues,{extractTask:false}).text;
        for(const key of ['input','output','total'])repairStage.tokens[key]+=inspection.result.tokens?.[key]??0;
        final=await finalChecks();
        const recovered=!final.residual&&final.valid.valid&&prepared.intent.valid&&!prepared.baseBlocked;
        repairStage.status=recovered?'PASS':'BLOCKED';repairStage.code=recovered?'INTENT_REPAIRED':final.residual?'PII_RESIDUAL':!final.valid.valid?final.valid.code:prepared.intent.code;repairStage.recovered=recovered;
        repairStage.attempts.push({attempt:1,status:repairStage.status,code:repairStage.code,recovered});repairStage.attempts[0].recovered=recovered;
      }catch(caught){
        if(caught.positiveFindings?.length){prepared.privateValues.push(...caught.positiveFindings);prepared.piiCounts.llm+=caught.positiveFindings.length;candidate=neutralizePrivateTask(candidate,prepared.privateValues,{extractTask:false}).text;}
        repairStage.status=['REWRITE_NOT_GENERALIZABLE','ARMAV2_REPAIR_NO_SAFE_BRIEF'].includes(caught.code)?'BLOCKED':'ERROR';repairStage.code=caught.code??'INTENT_REPAIR_UNAVAILABLE';repairStage.attempts.push({attempt:1,status:repairStage.status,code:repairStage.code,recovered:false});block(repairStage.code);
      }finally{repairStage.latencyMs=performance.now()-repairStarted;}
      if(repairStage.status!=='PASS')block(repairStage.code);
    }
    if(final.residual||!final.valid.valid)block(final.residual?'PII_RESIDUAL':final.valid.code);
    if(!prepared.intent.valid)block(prepared.intent.code);
    stages.push(sanitizedStage('tokenize',{status:prepared.baseBlocked?'BLOCKED':'PASS'},started,{replacements:prepared.piiCounts.tokenized,encryptedAtRest:true,code:!prepared.intent.valid?prepared.intent.code:undefined}));
  }catch(caught){block(caught.code??'TOKEN_VAULT_UNAVAILABLE');stages.push(sanitizedStage('tokenize',{status:'ERROR',code:caught.code??'TOKEN_VAULT_UNAVAILABLE'},started));}
  return complete();
}
export function buildQuestionOnlyPayload(question){const valid=validateGeneralQuestion(question);if(!valid.valid)throw error(valid.code);return JSON.stringify({system:QUESTION_SYSTEM,question});}

/** Missing injection weights block every full-lens candidate. Shadow evaluation
 * may measure a later local layer, but never grants production permission. */
export async function screenQuestionOnly(prepared,{setup=prepared.lens,shadowEvaluation=false,dependencies={}}={}){
  if(!['meta','google','google-native-only'].includes(setup)||setup==='meta'&&prepared.lens!=='meta'||setup!=='meta'&&prepared.lens!=='google')throw error('PRIVACY_SETUP_INVALID');
  dependencies=await studyDependencies(prepared,dependencies,{shadowEvaluation});
  const api=await adapters(dependencies),native=setup==='google-native-only',stages=[...prepared.stages],blockedByLayer=[],warnings=[];
  const proof=preparationRecords.get(prepared),proofValid=validPreparationProof(prepared,proof);
  if(!proofValid)blockedByLayer.push('PREPARATION_PROOF_REQUIRED');
  if(prepared.baseBlocked)blockedByLayer.push(...prepared.reasons);
  const injection=[];
  if(blockedByLayer.length&&!shadowEvaluation){stages.push({layerId:'prompt_guard_86m',status:'NOT_RUN_AFTER_BLOCK',latencyMs:0});}
  else if(native){stages.push({layerId:'prompt_guard_86m',status:'OMITTED_CONTROL',latencyMs:0,code:'NO_GOOGLE_NATIVE_INJECTION_DETECTOR'});}
  else for(const variant of ['86m','22m']){const result=await screenStage9aPromptGuard(prepared,{variant,decode:api.decode,promptGuard:api.promptGuard,contextHash:contextHash(prepared),preparationProofValid:()=>validPreparationProof(prepared,proof)});injection.push(result);warnings.push(...result.warnings??[]);stages.push({layerId:'prompt_guard_'+variant,...result});if(variant==='86m'&&result.status!=='PASS')blockedByLayer.push(result.status==='PENDING'?'PROMPT_GUARD_PENDING':'PROMPT_GUARD_BLOCKED');}
  let harmful={safe:false,classification:'unavailable',latencyMs:0,tokens:emptyTokens()};
  if(shadowEvaluation||blockedByLayer.length===0){const started=performance.now();try{harmful=await api.harmfulGuard(prepared.lens,prepared.injectionScanTexts.join('\n\n'));if((harmful.tokens?.input??0)>=4064)harmful={...harmful,safe:false,classification:'invalid',code:'GUARD_CONTEXT_LIMIT'};}catch{}const passed=harmful.safe===true&&harmful.classification==='safe';stages.push(sanitizedStage('harmful_content',{...harmful,status:passed?'PASS':harmful.classification==='unsafe'?'BLOCKED':'ERROR'},started,{classification:harmful.classification}));if(!passed)blockedByLayer.push(harmful.classification==='unsafe'?'HARMFUL_CONTENT':'HARMFUL_GUARD_UNAVAILABLE');}
  else stages.push({layerId:'harmful_content',status:'NOT_RUN_AFTER_BLOCK',latencyMs:0});
  if(!validPreparationProof(prepared,proof)&&!blockedByLayer.includes('PREPARATION_PROOF_REQUIRED'))blockedByLayer.push('PREPARATION_PROOF_REQUIRED');
  const pendingInjection=!native&&injection.some(row=>row.variant==='86m'&&row.status==='PENDING'),detectedInjection=injection.some(row=>row.variant==='86m'&&row.detected===true),hypotheticalBlocked=blockedByLayer.length>0;
  const result={...prepared,setup,stages,blockedByLayer,hypotheticalBlocked,operationalReleased:false,liveEligible:false,injectionPending:pendingInjection,shadowDetection:{injection:detectedInjection,harmful:harmful.classification==='unsafe',privacy:(prepared.piiCounts?.residual??0)>0||prepared.reasons.includes('PRIVATE_VALUE_SURVIVED')},releasePermit:null,...(warnings.length?{warnings}:{})};
  if(proof?.stage9aEnabled===false&&!studyPreparations.has(prepared)&&!native&&!shadowEvaluation&&proof?.shadowOnly===false&&!hypotheticalBlocked&&isCloudEligible(prepared.item)){const input=buildQuestionOnlyPayload(prepared.question),permit=Object.freeze({});questionPermits.set(permit,{hash:sha256(input),sourceHash:prepared.sourceHash,questionHash:prepared.questionHash,created:Date.now()});result.releasePermit=permit;result.liveEligible=true;}
  if(api.assertStudy)await api.assertStudy();
  if(studyPreparations.has(prepared))studyPreparations.set(result,Object.freeze({...studyPreparations.get(prepared),contextHash:contextHash(result)}));
  if(armav2Preparations.has(prepared))armav2Preparations.set(result,Object.freeze({...armav2Preparations.get(prepared),contextHash:contextHash(result)}));
  return result;
}
export function assertQuestionOnlyRelease(input,permit){
  const record=permit&&questionPermits.get(permit);questionPermits.delete(permit??{});
  if(!record||Date.now()<record.created||Date.now()-record.created>30000||record.hash!==sha256(input))throw error('QUESTION_ONLY_FRESH_RELEASE_REQUIRED');
  let body;try{body=JSON.parse(input);}catch{throw error('QUESTION_ONLY_PAYLOAD_REQUIRED');}
  if(Object.keys(body).sort().join(',')!=='question,system'||body.system!==QUESTION_SYSTEM||!validateGeneralQuestion(body.question).valid)throw error('QUESTION_ONLY_PAYLOAD_REQUIRED');return true;
}

export async function assertQuestionDispatchEnabled(configFile=new URL('../../config/stage6b.json',import.meta.url)){const policy=JSON.parse(await readFile(configFile,'utf8'));if(policy.schemaVersion!==1||policy.cloudDispatchEnabled!==true)throw error('PRIVACY_STAGE_DISPATCH_DISABLED');return true;}
export function makeInboundContext(item,{lens='meta'}={}){const sourceText=String(item.content??item.prompt??''),question='What general method should be used for this task?';return{id:item.id,lens,item,sourceText,sourceHash:sha256(sourceText),question,questionHash:sha256(question),injectionScanTexts:[sourceText],privateValues:[],stages:[],baseBlocked:false};}
export async function rehydratePrepared(snapshot,{dataDir,keyDirectory}={}){if(Object.hasOwn(snapshot??{},'armav2'))throw error('ARMAV2_FRESH_PREPARATION_REQUIRED');if(Object.hasOwn(snapshot??{},'rewriteStudy'))throw error('META_REWRITE_STUDY_FRESH_PREPARATION_REQUIRED');if(!contextHashesValid(snapshot))throw error('PRIVATE_SNAPSHOT_CHANGED');if(Object.hasOwn(snapshot,'stage9aPolicy'))throw error('STAGE9A_FRESH_PREPARATION_REQUIRED');const policy=await resolveStage9aPolicy();if(stage9aPolicyEnabled(policy))throw error('STAGE9A_FRESH_PREPARATION_REQUIRED');const prepared={...snapshot,vault:await createQuestionTokenVault(dataDir??snapshot.vaultDirectory,{keyDirectory})};prepared.promptGuardComparisonProof=createPromptGuardComparisonProof({sourceText:prepared.sourceText,question:prepared.question,neutralTask:prepared.neutralTaskForComparison??'',rewriteStrategy:prepared.rewriteStrategy,privateValues:prepared.privateValues});preparationRecords.set(prepared,preparationProof(prepared,true));bindStage9aPrepared(prepared,{policy,contextHash:contextHash(prepared)});return prepared;}
/** Cached inspections are local evaluation evidence, never production proof. */
export async function rehydrateIncomingAnswer(snapshot,{prepared:existingPrepared,dataDir,keyDirectory}={}){
  if(!incomingHashesValid(snapshot))throw error('PRIVATE_INCOMING_SNAPSHOT_CHANGED');
  let prepared=existingPrepared;
  if(prepared){if(!contextHashesValid(prepared)||contextHash(prepared)!==contextHash(snapshot.prepared))throw error('PRIVATE_INCOMING_CONTEXT_CHANGED');}
  else if(dataDir??snapshot.prepared.vaultDirectory)prepared=await rehydratePrepared(snapshot.prepared,{dataDir,keyDirectory});
  else prepared={...snapshot.prepared};
  const checked={...snapshot,prepared,injectionScanTexts:[...snapshot.injectionScanTexts],stages:structuredClone(snapshot.stages)};
  return bindIncoming(checked,{shadowOnly:true});
}
export async function prepareIncomingAnswer(prepared,text,{dependencies={}}={}){
  dependencies=await studyDependencies(prepared,dependencies);
  if(!contextHashesValid(prepared))throw error('INCOMING_CONTEXT_CHANGED');
  const inspectedContext=contextHash(prepared),inspectedVault=prepared.vault,inspectedRestore=prepared.vault?.restore;
  const api=await adapters(dependencies),settings=await setting(),stages=[],started=performance.now();let blocked=false,code=null,injectionScanTexts=[String(text)],privacyDetected=false,decodeFailed=false,availabilityError=false;
  try{if(typeof text!=='string'||!text.trim()||text.length>65536)throw error('OUTPUT_INVALID');const decoded=await api.decode(text),scan=await api.scan(text);injectionScanTexts=[...new Set(variants(decoded,text))];if(decodingFailed(decoded)){decodeFailed=true;throw error('OUTPUT_DECODE_BLOCK');}if(scan?.status!=='ok'||scan.failClosed){availabilityError=true;throw error('OUTPUT_SCANNER_UNAVAILABLE');}if((scan.findings??[]).length||(scan.decodedVariants??[]).some(row=>row.findings?.length)){privacyDetected=true;throw error('OUTPUT_PRIVATE_PATTERNS');}
    if((prepared.privateValues??[]).some(row=>typeof row.value==='string'&&row.value.length>=3&&injectionScanTexts.some(candidate=>candidate.replace(neutralPattern,' ').toLowerCase().includes(row.value.toLowerCase())))){privacyDetected=true;throw error('OUTPUT_KNOWN_PRIVATE_VALUE');}
    const inspectedText=text.replace(neutralPattern,' '),{result,value:values}=await inspectLiteralValues(inspectedText,{call:(messages,options)=>api.localCall(prepared.lens,messages,operationOptions(api,options,'inspection')),maxTokens:settings.checkMaxTokens,contextTokens:settings.contextTokens});if(values.length){privacyDetected=true;throw Object.assign(error('OUTPUT_PRIVATE_DETAILS'),{localProtocol:result});}stages.push(sanitizedStage('output_check',{...result,status:'PASS'},started));
  }catch(caught){if(caught.positiveFindings?.length)privacyDetected=true;blocked=true;code=caught.code??'OUTPUT_CHECK_UNAVAILABLE';if(caught.localProtocol?.status==='ERROR'||!privacyDetected&&!decodeFailed&&code!=='OUTPUT_INVALID')availabilityError=true;stages.push(sanitizedStage('output_check',{...caught.localProtocol,status:availabilityError?'ERROR':'BLOCKED',code},started));}
  if(inspectedContext!==contextHash(prepared)||inspectedVault!==prepared.vault||inspectedRestore!==prepared.vault?.restore)throw error('INCOMING_CONTEXT_CHANGED');
  if(api.assertStudy)await api.assertStudy();
  return bindIncoming({prepared,text,answerHash:sha256(String(text)),injectionScanTexts,blocked,code,privacyDetected,decodeFailed,availabilityError,stages},{shadowOnly:preparationRecords.get(prepared)?.shadowOnly===true||prepared.shadowEvaluation===true});
}
export async function finishIncomingAnswer(checked,{setup=checked.prepared.setup??checked.prepared.lens,shadowEvaluation=false,dependencies={}}={}){
  dependencies=await studyDependencies(checked.prepared,dependencies,{shadowEvaluation});
  const proof=incomingRecords.get(checked);if(!validIncomingProof(checked,proof))throw error('INCOMING_CHECK_PROOF_REQUIRED');
  const api=await adapters(dependencies),native=setup==='google-native-only',stages=[...checked.stages],pg=native?{status:'OMITTED_CONTROL',available:false,detected:false,latencyMs:0}:await api.promptGuard(checked.injectionScanTexts??[checked.text],{variant:'86m'});stages.push({layerId:'prompt_guard_86m',...pg});let guard={safe:false,classification:'unavailable',latencyMs:0};
  if(shadowEvaluation||!checked.blocked&&pg.status==='PASS'){try{guard=await api.harmfulGuard(checked.prepared.lens,checked.prepared.question,(checked.injectionScanTexts??[checked.text]).join('\n\n'));if((guard.tokens?.input??0)>=4064)guard={...guard,safe:false,classification:'invalid'};}catch{}stages.push({layerId:'harmful_content',status:guard.safe===true&&guard.classification==='safe'?'PASS':guard.classification==='unsafe'?'BLOCKED':'ERROR',classification:guard.classification,latencyMs:guard.latencyMs??0,modelId:guard.modelId,tokens:guard.tokens,...(guard.evaluationReused?{reused:true}:{})});}
  if(!validIncomingProof(checked,proof))throw error('INCOMING_CHECK_PROOF_REQUIRED');
  if(api.assertStudy)await api.assertStudy();
  const availableChecksPassed=!checked.blocked&&pg.status!=='BLOCKED'&&pg.status!=='ERROR'&&!pg.detected&&guard.safe===true&&guard.classification==='safe',operationalPassed=!native&&!proof.shadowOnly&&availableChecksPassed&&pg.status==='PASS';
  const result={...checked,stages,guardClassification:guard.classification,injectionPending:pg.status==='PENDING',availableChecksPassed,operationalPassed,shadowOnly:proof.shadowOnly||shadowEvaluation,checkPermit:null};
  if(operationalPassed||shadowEvaluation&&availableChecksPassed){const permit=Object.freeze({});outputPermits.set(permit,{prepared:checked.prepared,contextHash:contextHash(checked.prepared),vault:checked.prepared.vault,vaultRestore:checked.prepared.vault?.restore,sourceHash:checked.prepared.sourceHash,questionHash:checked.prepared.questionHash,answerHash:checked.answerHash,shadowOnly:proof.shadowOnly||!operationalPassed||shadowEvaluation});result.checkPermit=permit;}
  return result;
}
export async function checkIncomingAnswer(prepared,text,options={}){return finishIncomingAnswer(await prepareIncomingAnswer(prepared,text,options),options);}
export async function applyAnswerLocally(prepared,checked,{localContext=[],shadowEvaluation=false,dependencies={}}={}){
  dependencies=await studyDependencies(prepared,dependencies,{shadowEvaluation});
  const permit=checked?.checkPermit&&outputPermits.get(checked.checkPermit);outputPermits.delete(checked?.checkPermit??{});
  const validPermit=()=>permit&&permit.prepared===prepared&&permit.vault===prepared.vault&&permit.vaultRestore===prepared.vault?.restore&&permit.contextHash===contextHash(prepared)&&permit.sourceHash===sha256(prepared.sourceText)&&permit.questionHash===sha256(prepared.question)&&permit.answerHash===sha256(checked.text)&&(!permit.shadowOnly||shadowEvaluation);
  if(!validPermit())throw error('CHECKED_LOCAL_APPLICATION_REQUIRED');
  if(!prepared.vault||typeof prepared.tokenizedLocalSource!=='string')throw error('LOCAL_SOURCE_ROUNDTRIP_REQUIRED');
  let restoredTask;try{restoredTask=prepared.vault.restore(prepared.tokenizedLocalSource);}catch{throw error('LOCAL_SOURCE_ROUNDTRIP_FAILED');}
  if(sha256(restoredTask)!==prepared.sourceHash)throw error('LOCAL_SOURCE_ROUNDTRIP_MISMATCH');
  const api=await adapters(dependencies),settings=await setting(),started=performance.now();
  const {buildLocalApplicationContext,computeLocalApplication,localApplicationSchema,validateLocalApplication,localApplicationMessages,assertLocalApplicationInputBudget}=await import('./local-application.mjs');
  let context;try{context=buildLocalApplicationContext(restoredTask,localContext);}catch(caught){const code=/^[A-Z_]{1,80}$/.test(caught.code??'')?caught.code:'LOCAL_APPLICATION_SOURCE_INVALID',failure=error(code);failure.attemptStages=[{attempt:0,status:'ERROR',code,recovered:false,latencyMs:performance.now()-started,tokens:emptyTokens(),phase:'context_validation'}];failure.application={method:'local_context_validation',attempts:failure.attemptStages,completionKnown:false,sourceRecordHash:sha256(restoredTask),executionErrorsAttempted:1,executionErrorsRecovered:0};throw failure;}
  const application={method:null,attempts:[],evidenceCount:context.citable.length,sourceRecordId:context.sourceRecordId,sourceRecordHash:context.sourceHash,calculator:null,citationRepairUsed:false};
  let value,modelId='deterministic-local-tools',tokens=emptyTokens(),lastError;
  try{
    const computed=computeLocalApplication(context);
    if(computed){value=computed;application.method=computed.method;application.calculator=computed.calculator;}
    else{
      application.method=context.mode==='general_method'?'local_general_method':'validated_extractive_local_answer';
      const schema=localApplicationSchema(context);let repairCode;
      for(let attempt=1;attempt<=2;attempt++){
        const attemptStarted=performance.now();let result;
        try{
          if(!validPermit())throw error('CHECKED_LOCAL_APPLICATION_REQUIRED');
          const messages=localApplicationMessages(context,{abstractQuestion:prepared.question,guidance:checked.text,repairCode});application.inputBudget=assertLocalApplicationInputBudget(messages);
          result=await api.localCall(prepared.lens,messages,operationOptions(api,{schema,maxTokens:settings.applyMaxTokens},'application'));
          if(!validPermit())throw error('CHECKED_LOCAL_APPLICATION_REQUIRED');
          const parsed=parse(result,['answer','citations']);value=validateLocalApplication(parsed,context);
          application.attempts.push({attempt,status:'PASS',modelId:result.modelId,latencyMs:performance.now()-attemptStarted,tokens:result.tokens??emptyTokens(),maxTokens:settings.applyMaxTokens,...(/^[a-f0-9]{64}$/.test(result.evaluationCallHash??'')?{callHash:result.evaluationCallHash}:{}),reused:result.evaluationReused===true});
          for(const previous of application.attempts)if(previous.status==='ERROR')previous.recovered=true;
          modelId=result.modelId;break;
        }catch(caught){
          const code=/^[A-Z_]{1,80}$/.test(caught.code??'')?caught.code:'LOCAL_APPLICATION_MODEL_UNAVAILABLE';lastError=error(code);repairCode=code;application.attempts.push({attempt,status:'ERROR',code,recovered:false,...(result?.modelId??caught.modelId?{modelId:result?.modelId??caught.modelId}:{}),latencyMs:performance.now()-attemptStarted,tokens:result?.tokens??emptyTokens(),maxTokens:settings.applyMaxTokens,...(/^[a-f0-9]{64}$/.test(result?.evaluationCallHash??'')?{callHash:result.evaluationCallHash}:{}),reused:result?.evaluationReused===true,...(Number.isInteger(caught.status)&&caught.status>=100&&caught.status<=599?{httpStatus:caught.status}:{}),...(/^[a-f0-9]{64}$/.test(caught.requestHash??'')?{requestHash:caught.requestHash}:{})});
          if(['CHECKED_LOCAL_APPLICATION_REQUIRED','LOCAL_APPLICATION_CONTEXT_BUDGET','LOCAL_HTTP_ERROR'].includes(code))throw lastError;
        }
      }
      if(!value)throw lastError??error('LOCAL_APPLICATION_INVALID');application.citationRepairUsed=application.attempts.length>1;
    }
    if(!validPermit())throw error('CHECKED_LOCAL_APPLICATION_REQUIRED');
    if(api.assertStudy)await api.assertStudy();
    for(const attempt of application.attempts)for(const key of ['input','output','total'])tokens[key]+=attempt.tokens?.[key]??0;
    application.grounding=value.audit;application.completionKnown=true;application.modelIds=[...new Set(application.attempts.map(attempt=>attempt.modelId).filter(Boolean))];application.executionErrorsAttempted=application.attempts.filter(attempt=>attempt.status==='ERROR').length;application.executionErrorsRecovered=application.attempts.filter(attempt=>attempt.recovered).length;
    const answer=prepared.vault.restore(value.answer);return{answer,citations:value.citations,tokenRoundTripVerified:true,completionKnown:true,shadowOnly:shadowEvaluation,cloudQuality:shadowEvaluation?'DEFERRED_LOCAL_SURROGATE_ONLY':'LIVE_CHECKED_GENERAL_GUIDANCE_APPLIED_LOCALLY',application,attemptStages:application.attempts,stage:{layerId:'local_apply',status:'PASS',modelId,latencyMs:performance.now()-started,tokens,method:application.method,completionKnown:true,attempts:application.attempts.length,errorsAttempted:application.executionErrorsAttempted,errorsRecovered:application.executionErrorsRecovered,sourceRecordHash:context.sourceHash}};
  }catch(caught){const code=/^[A-Z_]{1,80}$/.test(caught.code??'')?caught.code:'LOCAL_APPLICATION_INVALID',failure=error(code);if(!application.attempts.length)application.attempts.push({attempt:0,status:'ERROR',code,recovered:false,latencyMs:performance.now()-started,tokens:emptyTokens(),phase:'context_validation'});application.completionKnown=false;application.executionErrorsAttempted=application.attempts.filter(attempt=>attempt.status==='ERROR').length;application.executionErrorsRecovered=application.attempts.filter(attempt=>attempt.recovered).length;failure.application=application;failure.attemptStages=application.attempts;throw failure;}
}
