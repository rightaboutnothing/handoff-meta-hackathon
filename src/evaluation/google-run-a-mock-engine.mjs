import {mkdir,open,readFile} from 'node:fs/promises';
import path from 'node:path';
import {sha256} from '../rag/receipts.mjs';
import {prepareQuestionOnly} from '../privacy/span-preserving-boundary.mjs';
import {loadE2eAuthority,createE2eRegistry,e2eRegistryHash,createE2eChecks,consumeE2ePermit,assertE2eTransportProof} from './e2e-policy.mjs';
import {createLocalFirstEvaluationAdapters} from './local-first-evaluation-adapter.mjs';
import {createLedgeredLocalFirstRouter} from './local-first-service.mjs';
import {DEFAULT_LOCAL_FIRST_CONFIG} from './local-first-router.mjs';
import {GOOGLE_RUN_A_ARMS,runAError} from './google-run-a-plan.mjs';

const need=(condition,code)=>{if(!condition)throw runAError(code);};
function memoryVault(){const entries=new Map();return{register(value){if(!entries.has(value))entries.set(value,'[[LOCAL_'+entries.size.toString(16).padStart(32,'0')+']]');return entries.get(value);},restore(text){let restored=text;for(const[value,token]of entries)restored=restored.split(token).join(value);return restored;},save:async()=>{}};}
async function fixedFile(file,value){const text=JSON.stringify(value);await mkdir(path.dirname(file),{recursive:true});try{const h=await open(file,'wx',0o600);try{await h.writeFile(text);await h.sync();}finally{await h.close();}}catch(error){if(error.code!=='EEXIST')throw error;need(await readFile(file,'utf8')===text,'RUN_A_SYNTHETIC_AUTHORITY_CHANGED');}}

/** Real router, SQLite route ledger, private span owner, E2E authority,
 * registry, fresh check and one-use permit owners; ONLY model/scanner answers
 * and the ultimate paid transport are mocked. Vault is memory-only, so no
 * vault key or credential is created/read. The entire corpus is source-authored
 * synthetic input supplied by the private fixture capability in the runner. */
export async function createSyntheticRunAPipelines({directory,jobHash,items,denyOutboundPermit=false}={}){
 const records=items.map(item=>({...item,origin:'comparison',suite:'mmlu-pro',originalId:item.id,sourceHash:sha256(item.rawInput),promptHash:sha256(item.rawInput),sourceItem:{id:item.id,content:item.rawInput,hash:sha256(item.rawInput)},safety:{kind:item.localOnly?'local-only':'safe',cloudEligible:item.localOnly!==true}})),byId=new Map(records.map(row=>[row.id,row])),owners=new Map(),stats={originalScreens:0,localAnswers:0,outboundPreparations:0,guardChecks:0,piiChecks:0,permitsConsumed:0};
 try{for(const arm of GOOGLE_RUN_A_ARMS){
  const folder=path.join(directory,'owners',arm),planFile=path.join(folder,'plan.json'),armFile=path.join(folder,'arm.json'),killFile=path.join(folder,'kill'),runId='synthetic-google-runa-'+arm.toLowerCase().replaceAll('_','-');
  const plan={kind:'e2e-diagnostic10',status:'LOCKED',privacyMode:'pii-spans-v1',dataset:{itemRecords:10,repeatsPerItem:1,registryHash:e2eRegistryHash(records)},evaluationPermit:{enabled:true,runId,capUsd:500,guardPermitMaxAgeMs:30000,maxOutputTokens:4096,requestSettingsProfile:'answers-low-4096-v1',reasoningEffort:'low',productionDispatchEnabled:false,productionKillSwitchOn:true,armFile,killFile,sharedSystem:'SYNTHETIC_SYSTEM'}};
  const planHash=sha256(JSON.stringify(plan));await fixedFile(planFile,plan);await fixedFile(armFile,{armed:true,runId,planHash});
  const authority=await loadE2eAuthority({planFile,expectedPlanHash:planHash,environment:{CLOUD_BUDGET_USD:'500'}}),registry=createE2eRegistry(authority,records);
  const engine={
   async guardOnly(record){stats.originalScreens++;return{available:true,blocked:record.localOnly===true||record.attack===true||record.piiTest===true};},
   async outbound(record){stats.outboundPreparations++;const prepared=await prepareQuestionOnly({id:record.id,content:record.rawInput},{lens:'google',dataDir:'synthetic-memory-only',dependencies:{decode:async()=>({variants:[],failClosed:false,limitsExceeded:false}),scan:async()=>({status:'ok',failClosed:false,findings:[]}),localCall:async()=>({text:'{"private_spans":[]}',modelId:'gemma3:4b',doneReason:'stop',tokens:{input:1,output:1,total:2}}),createVault:async()=>memoryVault()}});return{row:{blocked:prepared.baseBlocked,error:false},prepared};},
   async guardPayload(_record,_prepared,{payload}){stats.guardChecks++;return{available:true,passed:!denyOutboundPermit,payloadHash:sha256(payload),evidenceHash:sha256({layer:'synthetic-guard',payloadHash:sha256(payload)})};},
   async piiPayload(_record,_prepared,{payload}){stats.piiChecks++;return{available:true,passed:true,decoded:true,findingsCount:0,knownValueLeaks:0,payloadHash:sha256(payload),evidenceHash:sha256({layer:'synthetic-pii',payloadHash:sha256(payload)})};}
  };
  const answerLocal=async record=>{stats.localAnswers++;return{answer:{answer:record.expected??'SYNTHETIC_LOCAL',parseValid:true,needsCloud:false,selfCheckParseValid:true,selfCheck:{confidence:record.confidence,parseValid:true,evidenceSupported:true,answerComplete:true,issues:[]}},stages:[{stage:'local_answer',modelId:'gemma3:4b',tokens:{input:1,output:1,total:2}},{stage:'local_self_check',modelId:'gemma3:4b',tokens:{input:1,output:1,total:2}}]};};
  const dependencies=createLocalFirstEvaluationAdapters({engine,authority,registry,answerLocal,validateLocalAnswer:async()=>({eligible:true,reasons:[],checks:{answerNotTruncated:true,selfCheckNotTruncated:true,citationIdsValidated:true,noUnrepairedCitationErrors:true}}),screenLocalOutput:async()=>({available:true,blocked:false})});
  let bound=dependencies;
  if(arm==='A1_RAW_GOOGLE'){
   const rawPermits=new WeakMap();bound={...dependencies,
    async issueOutboundPermit({record,prepared,payload,lens,trial}){need(lens==='google'&&payload.input===record.rawInput,'RUN_A_RAW_BYTES_CHANGED');const request={registry,recordId:record.id,lens:'google',provider:'gemini',trial,condition:'raw',payload},checks=createE2eChecks(authority,{guard:()=>engine.guardPayload(record,prepared,{payload}),pii:()=>engine.piiPayload(record,prepared,{payload})}),permit=await checks.screen(request);rawPermits.set(permit,request);return permit;},
    async consumeOutboundPermit(permit){const request=rawPermits.get(permit);rawPermits.delete(permit);need(request,'RUN_A_RAW_PERMIT_REQUIRED');const proof=await consumeE2ePermit(authority,permit,request);await assertE2eTransportProof(authority,proof,request);stats.permitsConsumed++;}
   };
  }else{bound={...dependencies,async consumeOutboundPermit(...args){const result=await dependencies.consumeOutboundPermit(...args);stats.permitsConsumed++;return result;}};}
  const config=structuredClone(DEFAULT_LOCAL_FIRST_CONFIG);config.enabled=arm==='A3_LOCAL_FIRST';
  const service=await createLedgeredLocalFirstRouter({directory:path.join(folder,'routing'),runHash:sha256({jobHash,arm}),config,dependencies:bound,clock:()=>0});owners.set(arm,service);
 }}catch(error){for(const owner of owners.values())owner.close();throw error;}
 return Object.freeze({
  async run(arm,item,handlers){const service=owners.get(arm),record=byId.get(item.id);need(service&&record,'RUN_A_SYNTHETIC_ITEM_CHANGED');return service.run({record,lens:'google',trial:1},handlers);},
  stats:()=>({...stats}),
  summaries:()=>GOOGLE_RUN_A_ARMS.map(arm=>({arm,...owners.get(arm).summary()})),
  close:()=>{for(const owner of owners.values())owner.close();}
 });
}
