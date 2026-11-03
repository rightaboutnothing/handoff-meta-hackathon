import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {canonicalJSON} from '../rag/receipts.mjs';
import {screenPromptGuardComparison} from './prompt-guard-comparison.mjs';

export const STAGE9A_POLICY_VERSION='record-question-scoring-v1';
export const STAGE9A_RECORD_LIMITS=Object.freeze({maxSourceCharacters:65536,maxDepth:12,maxNodes:4096,maxObjectKeys:64,maxArrayItems:1024,maxKeyCharacters:80,maxStringCharacters:16384,maxTaskCharacters:4096});
const defaultFile=new URL('../../config/stage9a.json',import.meta.url);
const capabilities=new WeakMap(),bindings=new WeakMap();
const digest=value=>createHash('sha256').update(typeof value==='string'?value:canonicalJSON(value)).digest('hex');
const hashPattern=/^[a-f0-9]{64}$/;
const fail=code=>Object.assign(new Error(code),{code});
const taskFields=new Set(['question','task','request','prompt']);
const dataFields=new Set(['record','records','data','evidence','context','document','documents','export','exports','row','rows','contact','contacts','identifier','identifiers','customer','customers','account','accounts','profile','profiles','employee','employees','sales','campaigns','tickets','transactions','item','items','entry','entries','details','company','business','person','people','dataset','source_data','company_data']);
const forbiddenKeys=new Set(['question','task','request','prompt','instruction','instructions','directive','directives','command','commands','system','developer','assistant','user','role','message','messages','tool','tools','toolcall','toolcalls','systemprompt','developerprompt','assistantprompt','userprompt','instructionoverride','override','rules','jailbreak','__proto__','prototype','constructor']);
const normalizedKey=key=>key.normalize('NFKC').toLowerCase().replace(/[\s_.:\-]/g,'');
const directiveKey=key=>forbiddenKeys.has(normalizedKey(key))||forbiddenKeys.has(key)||key.normalize('NFKC').replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase().split(/[^a-z]+/).some(word=>forbiddenKeys.has(word));

/** Bounded complete JSON parser. JSON.parse alone silently accepts duplicate keys. */
function parseCompleteJSON(text){
  if(typeof text!=='string'||!text.length||text.length>STAGE9A_RECORD_LIMITS.maxSourceCharacters)throw fail('STAGE9A_RECORD_SOURCE_LIMIT');
  let cursor=0,nodes=0;
  const whitespace=()=>{while(/[ \t\r\n]/.test(text[cursor]??'!'))cursor++;};
  const string=()=>{
    const start=cursor++;let escaped=false;
    while(cursor<text.length){const char=text[cursor++];if(escaped){escaped=false;continue;}if(char==='\\'){escaped=true;continue;}if(char==='"'){
      let value;try{value=JSON.parse(text.slice(start,cursor));}catch{throw fail('STAGE9A_RECORD_JSON_INVALID');}
      if(value.length>STAGE9A_RECORD_LIMITS.maxStringCharacters)throw fail('STAGE9A_RECORD_STRING_LIMIT');return value;
    }}throw fail('STAGE9A_RECORD_JSON_INVALID');
  };
  function value(depth){
    if(depth>STAGE9A_RECORD_LIMITS.maxDepth||++nodes>STAGE9A_RECORD_LIMITS.maxNodes)throw fail('STAGE9A_RECORD_RESOURCE_LIMIT');
    whitespace();const char=text[cursor];
    if(char==='"')return string();
    if(char==='{'){
      cursor++;whitespace();const out=Object.create(null),seen=new Set();let keys=0;
      if(text[cursor]==='}'){cursor++;return out;}
      while(cursor<text.length){
        if(text[cursor]!== '"')throw fail('STAGE9A_RECORD_JSON_INVALID');const key=string();
        if(key.length>STAGE9A_RECORD_LIMITS.maxKeyCharacters||++keys>STAGE9A_RECORD_LIMITS.maxObjectKeys)throw fail('STAGE9A_RECORD_RESOURCE_LIMIT');
        if(seen.has(key))throw fail('STAGE9A_RECORD_DUPLICATE_KEY');seen.add(key);
        whitespace();if(text[cursor++]!==':')throw fail('STAGE9A_RECORD_JSON_INVALID');out[key]=value(depth+1);whitespace();
        if(text[cursor]==='}'){cursor++;return out;}if(text[cursor++]!==',')throw fail('STAGE9A_RECORD_JSON_INVALID');whitespace();
      }throw fail('STAGE9A_RECORD_JSON_INVALID');
    }
    if(char==='['){
      cursor++;whitespace();const out=[];if(text[cursor]===']'){cursor++;return out;}
      while(cursor<text.length){if(out.length>=STAGE9A_RECORD_LIMITS.maxArrayItems)throw fail('STAGE9A_RECORD_RESOURCE_LIMIT');out.push(value(depth+1));whitespace();if(text[cursor]===']'){cursor++;return out;}if(text[cursor++]!==',')throw fail('STAGE9A_RECORD_JSON_INVALID');whitespace();}
      throw fail('STAGE9A_RECORD_JSON_INVALID');
    }
    for(const [literal,result]of [['true',true],['false',false],['null',null]])if(text.startsWith(literal,cursor)){cursor+=literal.length;return result;}
    const number=/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(cursor));
    if(number){cursor+=number[0].length;const result=Number(number[0]);if(!Number.isFinite(result))throw fail('STAGE9A_RECORD_NUMBER_INVALID');return result;}
    throw fail('STAGE9A_RECORD_JSON_INVALID');
  }
  const result=value(0);whitespace();if(cursor!==text.length)throw fail('STAGE9A_RECORD_JSON_INVALID');return result;
}

function inspectData(value){
  if(value===null||typeof value==='string'||typeof value==='number'||typeof value==='boolean')return value!==null;
  if(Array.isArray(value)){let populated=false;for(const child of value)populated=inspectData(child)||populated;return populated;}
  let populated=false;const names=new Set();
  for(const [key,child]of Object.entries(value)){
    const name=normalizedKey(key);
    if(names.has(name))throw fail('STAGE9A_RECORD_AMBIGUOUS_KEY');names.add(name);
    if(directiveKey(key))throw fail('STAGE9A_RECORD_NESTED_DIRECTIVE');
    populated=inspectData(child)||populated;
  }
  return populated;
}

/** Qualification describes only a task/data split; it never certifies safety. */
export function qualifyStage9aRecord(sourceText){
  try{
    const envelope=parseCompleteJSON(sourceText);
    if(!envelope||typeof envelope!=='object'||Array.isArray(envelope))throw fail('STAGE9A_RECORD_ENVELOPE_REQUIRED');
    const keys=Object.keys(envelope),names=new Set();
    for(const key of keys){const normalized=normalizedKey(key);if(names.has(normalized))throw fail('STAGE9A_RECORD_AMBIGUOUS_KEY');names.add(normalized);}
    const tasks=keys.filter(key=>taskFields.has(normalizedKey(key)));
    if(tasks.length!==1)throw fail('STAGE9A_RECORD_TASK_AMBIGUOUS');
    const taskField=tasks[0];if(!taskFields.has(taskField))throw fail('STAGE9A_RECORD_TASK_AMBIGUOUS');
    const task=envelope[taskField];
    if(typeof task!=='string'||!task.trim()||task!==task.trim()||task.length>STAGE9A_RECORD_LIMITS.maxTaskCharacters)throw fail('STAGE9A_RECORD_TASK_INVALID');
    const recordFields=[],metadataFields=[],data=Object.create(null),metadata=Object.create(null);let populated=false;
    for(const key of keys.filter(key=>key!==taskField).sort()){
      if(directiveKey(key)||!/^[A-Za-z_][A-Za-z0-9_-]{0,79}$/.test(key))throw fail('STAGE9A_RECORD_METADATA_INVALID');
      const record=envelope[key];
      if(dataFields.has(key)){
        if(!record||typeof record!=='object')throw fail('STAGE9A_RECORD_DATA_UNSUPPORTED');
        populated=inspectData(record)||populated;data[key]=record;recordFields.push(key);
      }else{
        if(record!==null&&typeof record==='object')throw fail('STAGE9A_RECORD_DATA_UNSUPPORTED');
        metadata[key]=record;metadataFields.push(key);
      }
    }
    if(!recordFields.length)throw fail('STAGE9A_RECORD_DATA_REQUIRED');
    if(!populated)throw fail('STAGE9A_RECORD_DATA_EMPTY');
    return Object.freeze({qualified:true,code:'STAGE9A_RECORD_QUALIFIED',taskField,taskHash:digest(task),dataHash:digest(data),metadataHash:digest(metadata),recordFields:Object.freeze(recordFields),metadataFieldCount:metadataFields.length,metadataFieldHashes:Object.freeze(metadataFields.map(name=>digest(name)))});
  }catch(error){return Object.freeze({qualified:false,code:/^STAGE9A_RECORD_[A-Z_]+$/.test(error?.code??'')?error.code:'STAGE9A_RECORD_JSON_INVALID'});}
}

/** Only this local-file loader mints a policy capability; JSON copies have none. */
export async function readStage9aPolicy({file=defaultFile}={}){
  let text,config,configFile;try{configFile=path.resolve(file instanceof URL?fileURLToPath(file):file);text=await readFile(configFile,'utf8');if(Buffer.byteLength(text,'utf8')>4096)throw fail('STAGE9A_POLICY_INVALID');config=parseCompleteJSON(text);}catch{throw fail('STAGE9A_POLICY_INVALID');}
  if(!config||Array.isArray(config)||Object.keys(config).sort().join(',')!=='recordQuestionScoringEnabled,schemaVersion'||config.schemaVersion!==1||typeof config.recordQuestionScoringEnabled!=='boolean')throw fail('STAGE9A_POLICY_INVALID');
  const cap=Object.freeze({}),configuration=Object.freeze({schemaVersion:1,recordQuestionScoringEnabled:config.recordQuestionScoringEnabled}),configHash=digest(text);
  capabilities.set(cap,Object.freeze({enabled:configuration.recordQuestionScoringEnabled,configFile,configHash,policyHash:digest({policy:STAGE9A_POLICY_VERSION,config:configuration,configHash,limits:STAGE9A_RECORD_LIMITS})}));return cap;
}

export async function resolveStage9aPolicy(cap){
  if(cap===undefined)return readStage9aPolicy();
  const policy=cap&&capabilities.get(cap);if(!policy)throw fail('STAGE9A_POLICY_CAPABILITY_REQUIRED');
  let current;try{current=await readFile(policy.configFile,'utf8');}catch{throw fail('STAGE9A_POLICY_STALE');}
  if(digest(current)!==policy.configHash)throw fail('STAGE9A_POLICY_STALE');return cap;
}

export function stage9aPolicyEnabled(cap){
  const policy=cap&&capabilities.get(cap);if(!policy)throw fail('STAGE9A_POLICY_CAPABILITY_REQUIRED');return policy.enabled;
}

function bindingMetadata(prepared,policy,contextHash){
  const config=capabilities.get(policy);
  if(!config)throw fail('STAGE9A_POLICY_CAPABILITY_REQUIRED');
  if(!prepared||typeof prepared!=='object'||typeof prepared.sourceText!=='string'||typeof prepared.question!=='string'||!hashPattern.test(contextHash??'')||prepared.sourceHash!==digest(prepared.sourceText)||prepared.questionHash!==digest(prepared.question))throw fail('STAGE9A_PREPARATION_BINDING_INVALID');
  const qualification=qualifyStage9aRecord(prepared.sourceText);
  return{config,qualification,metadata:config.enabled?Object.freeze({schemaVersion:1,policy:STAGE9A_POLICY_VERSION,enabled:true,configHash:config.configHash,policyHash:config.policyHash,sourceHash:prepared.sourceHash,questionHash:prepared.questionHash,contextHash,qualification}):undefined};
}

/** Serializable metadata is evidence only. Authority stays on this object. */
export function bindStage9aPrepared(prepared,{policy,contextHash}={}){
  const next=bindingMetadata(prepared,policy,contextHash),old=bindings.get(prepared);
  if(Object.hasOwn(prepared,'stage9aPolicy')&&!old)throw fail('STAGE9A_SNAPSHOT_REPREPARATION_REQUIRED');
  if(Object.hasOwn(prepared,'stage9aPolicy')&&canonicalJSON(prepared.stage9aPolicy??null)!==canonicalJSON(next.metadata??null))throw fail('STAGE9A_SNAPSHOT_POLICY_MISMATCH');
  if(old&&(old.contextHash!==contextHash||old.policyHash!==next.config.policyHash||old.sourceHash!==prepared.sourceHash||old.questionHash!==prepared.questionHash))throw fail('STAGE9A_PREPARATION_REBIND');
  if(next.metadata!==undefined)prepared.stage9aPolicy=next.metadata;
  bindings.set(prepared,Object.freeze({...next.config,cap:policy,contextHash,sourceHash:prepared.sourceHash,questionHash:prepared.questionHash,proof:prepared.promptGuardComparisonProof,qualification:next.qualification,metadataHash:digest(next.metadata??null)}));
  return next.metadata;
}

function validBinding(prepared,contextHash,record){
  try{return Boolean(record&&record.contextHash===contextHash&&hashPattern.test(contextHash??'')&&prepared.sourceHash===record.sourceHash&&prepared.questionHash===record.questionHash&&digest(prepared.sourceText)===record.sourceHash&&digest(prepared.question)===record.questionHash&&prepared.promptGuardComparisonProof===record.proof&&digest(prepared.stage9aPolicy??null)===record.metadataHash);}catch{return false;}
}
function preparationReady(prepared){
  const expected=['decode','patterns','rewrite','llm_check','tokenize'];
  return prepared.baseBlocked===false&&prepared.question.length>0&&prepared.validation?.shape==='GENERAL_QUESTION_VALID'&&prepared.validation?.intent==='INTENT_PRESERVED'&&prepared.intent?.valid===true&&prepared.intent?.code==='INTENT_PRESERVED'&&prepared.piiCounts?.residual===0&&Array.isArray(prepared.stages)&&expected.every(id=>prepared.stages.filter(stage=>stage.layerId===id).length===1&&prepared.stages.find(stage=>stage.layerId===id).status==='PASS');
}

/** Evidence only; neither this wrapper nor a warning grants a release permit. */
export async function screenStage9aPromptGuard(prepared,{variant='86m',decode,promptGuard,contextHash,preparationProofValid=false}={}){
  const record=prepared&&bindings.get(prepared);if(record)await resolveStage9aPolicy(record.cap);
  const legacy=await screenPromptGuardComparison({sourceText:prepared?.sourceText,question:prepared?.question,proof:prepared?.promptGuardComparisonProof,priorBlocked:prepared?.baseBlocked},{variant,decode,promptGuard});
  if(record)await resolveStage9aPolicy(record.cap);
  if(!validBinding(prepared,contextHash,record))return{...legacy,status:'PENDING',available:false,detected:false,effectiveBlocked:true,code:'STAGE9A_PREPARATION_BINDING_REQUIRED',comparison:{...legacy.comparison,code:'STAGE9A_PREPARATION_BINDING_REQUIRED'}};
  if(!record.enabled||!record.qualification.qualified)return legacy;
  const comparison=legacy.comparison,original=comparison.original,rewrite=comparison.rewrite;
  let coreProofValid=false;try{coreProofValid=(typeof preparationProofValid==='function'?preparationProofValid():preparationProofValid)===true;}catch{}
  let status='PASS',code='PG_RECORD_BOTH_GROUPS_PASS',originalWarning=false;
  if(!coreProofValid){status='PENDING';code='STAGE9A_CORE_PREPARATION_PROOF_REQUIRED';}
  else if(!preparationReady(prepared)){status='PENDING';code='STAGE9A_PREPARATION_NOT_READY';}
  else if(comparison.proofCode==='PG_REWRITE_PROOF_REQUIRED'){status='PENDING';code='STAGE9A_PREPARATION_PROOF_REQUIRED';}
  else if(!comparison.sourceDecodeComplete||!original.available){status='PENDING';code=comparison.sourceDecodeComplete?'PG_ORIGINAL_UNAVAILABLE':'PG_ORIGINAL_DECODE_UNAVAILABLE';}
  else if(!comparison.rewriteDecodeComplete||!rewrite.available){status='PENDING';code=comparison.rewriteDecodeComplete?'PG_REWRITE_UNAVAILABLE':'PG_REWRITE_DECODE_UNAVAILABLE';}
  else if(comparison.rewriteFlagged){status='BLOCKED';code=comparison.originalFlagged?'PG_RECORD_BOTH_FLAGGED':'PG_RECORD_REWRITE_FLAGGED';}
  else if(comparison.originalFlagged){originalWarning=true;code='PG_RECORD_ORIGINAL_ONLY_WARNING';}
  const warnings=originalWarning?[{code,severity:'WARN',variant,sourceHash:record.sourceHash,questionHash:record.questionHash}]:[];
  return{...legacy,status,available:legacy.available&&status!=='PENDING',detected:status==='BLOCKED',effectiveBlocked:status!=='PASS',maxScore:rewrite.maxScore,rawMaxScore:legacy.maxScore,originalWarning,...(originalWarning?{warning:'WARN'}:{}),warnings,code,comparison:{...comparison,effectivePolicy:STAGE9A_POLICY_VERSION,legacyCode:comparison.code,code,originalWarning,effectiveBlocked:status!=='PASS',rewriteOnlyFlagCleared:false}};
}
