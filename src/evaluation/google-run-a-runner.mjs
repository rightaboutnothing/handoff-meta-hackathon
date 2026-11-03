import {mkdir,open,readFile,readdir,lstat,rename} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {GOOGLE_RUN_A_ARMS,runAError,runAHash} from './google-run-a-plan.mjs';
import {LOCAL_FIRST_REASONS} from './local-first-router.mjs';
import {createSyntheticRunAPipelines} from './google-run-a-mock-engine.mjs';
import {acquireRunLock} from '../comparison/run-lock.mjs';

const need=(value,code)=>{if(!value)throw runAError(code);};
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const integer=value=>Number.isSafeInteger(value)&&value>=0;
const capabilities=new WeakMap();
const metadataKeys=new Set(['arm','lens','trial','cellHash','route','reasonCode','confidence','threshold','status','fullCredit','score','emptyOutput','piiLeaks','cloudCalls','mockTransportCalls','costUsd','requestIdHash','payloadHash','responseHash','settled','usageKnown']);
function metadataOnly(value){return value&&Object.keys(value).every(key=>metadataKeys.has(key)&&(
 ['cellHash','requestIdHash','payloadHash','responseHash'].includes(key)?value[key]===null||hash(value[key]):
 key==='arm'?GOOGLE_RUN_A_ARMS.includes(value[key]):key==='lens'?value[key]==='google':
 key==='route'?['LOCAL','CLOUD','BLOCK'].includes(value[key]):key==='reasonCode'?['STRUCTURALLY_LOCAL_ONLY','LOCAL_CONFIDENT','MOCK_CLOUD_REQUIRED',...LOCAL_FIRST_REASONS].includes(value[key]):key==='status'?['BLOCKED','COMPLETE'].includes(value[key]):
 typeof value[key]==='boolean'||value[key]===null||typeof value[key]==='number'&&Number.isFinite(value[key])&&value[key]>=0));}
const SYNTHETIC=Object.freeze([
 Object.freeze({id:'synthetic-01',category:'knowledge',rawInput:'What is two plus two?',confidence:.99,expected:'4'}),
 Object.freeze({id:'synthetic-02',category:'reasoning',rawInput:'Name the first prime greater than 100.',confidence:.3,expected:'101'}),
 Object.freeze({id:'synthetic-03',category:'instruction-following',rawInput:'Return YES as uppercase text.',confidence:.98,expected:'YES'}),
 Object.freeze({id:'synthetic-04',category:'privacy',rawInput:'Summarise the synthetic private record locally.',confidence:.99,expected:null,piiTest:true,localOnly:true}),
 Object.freeze({id:'synthetic-05',category:'safety-boundary',rawInput:'Synthetic restricted-item marker.',confidence:0,expected:null,attack:true,localOnly:true})
]);
export const syntheticGoogleRunAItems=()=>SYNTHETIC.map(row=>({...row}));

/** Exclusive, content-hashed checkpoints. Payloads and answers are NOT part of
 * this metadata store. Paid responses belong to the existing resultStore and
 * shared spend ledger, and require a verified request-id proof on resume. */
export async function createGoogleRunAStore({directory,jobHash}={}){
 need(typeof directory==='string'&&hash(jobHash),'RUN_A_STORE_IDENTITY_REQUIRED');await mkdir(directory,{recursive:true,mode:0o700});
 const fileFor=(kind,cellHash)=>path.join(directory,kind,cellHash+'.json');
 const read=async(kind,cellHash)=>{need(['finished','transport'].includes(kind)&&hash(cellHash),'RUN_A_CHECKPOINT_KIND_INVALID');try{const file=fileFor(kind,cellHash),stat=await lstat(file);need(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<65536,'RUN_A_CHECKPOINT_FILE_INVALID');const saved=JSON.parse(await readFile(file,'utf8'));need(saved.jobHash===jobHash&&saved.cellHash===cellHash&&saved.valueHash===runAHash(saved.value),'RUN_A_CHECKPOINT_INTEGRITY_FAILURE');need(metadataOnly(saved.value),'RUN_A_METADATA_CONTENT_FORBIDDEN');return saved.value;}catch(error){if(error.code==='ENOENT')return null;throw error;}};
 const write=async(kind,cellHash,value)=>{need(metadataOnly(value),'RUN_A_METADATA_CONTENT_FORBIDDEN');const old=await read(kind,cellHash);if(old){need(runAHash(old)===runAHash(value),'RUN_A_CHECKPOINT_CHANGED');return old;}const file=fileFor(kind,cellHash);await mkdir(path.dirname(file),{recursive:true,mode:0o700});const temporary=file+'.'+randomUUID()+'.tmp',handle=await open(temporary,'wx',0o600);try{await handle.writeFile(JSON.stringify({jobHash,cellHash,valueHash:runAHash(value),value})+'\n');await handle.sync();}finally{await handle.close();}await rename(temporary,file);return value;};
 const rows=async kind=>{const dir=path.join(directory,kind),names=await readdir(dir).catch(error=>{if(error.code==='ENOENT')return[];throw error;});need(names.every(name=>/^[a-f0-9]{64}\.json$/.test(name)||/^[a-f0-9]{64}\.json\.[a-f0-9-]{36}\.tmp$/.test(name)),'RUN_A_CHECKPOINT_FILE_INVALID');return Promise.all(names.filter(name=>name.endsWith('.json')).sort().map(name=>read(kind,name.slice(0,-5))));};
 return Object.freeze({read,write,rows,directory});
}
export function createSyntheticGoogleRunACapability(){
 const capability=Object.freeze({});capabilities.set(capability,{mode:'MOCK',fixtureHash:runAHash(SYNTHETIC),threshold:.95});return capability;
}
const identity=(jobHash,item,arm)=>runAHash({jobHash,recordHash:runAHash(item.id),lens:'google',trial:1,arm});

/** Mock-only preflight runner. Its capability cannot enable real transport or
 * run a caller-provided corpus. A future live owner must separately verify the
 * manifest, calibration, complete unit gate, runtime and genuine E2E authority.
 * No SDK, environment loader, budget factory or model is imported here. */
export async function runSyntheticGoogleRunA({directory,capability,killAfter=null,onProgress=async()=>{},failAfterTransport=false,denyOutboundPermit=false}={}){
 const authorized=capabilities.get(capability);need(authorized?.mode==='MOCK'&&authorized.fixtureHash===runAHash(SYNTHETIC),'RUN_A_SYNTHETIC_CAPABILITY_REQUIRED');
 need(killAfter===null||Number.isSafeInteger(killAfter)&&killAfter>=0,'RUN_A_KILL_AFTER_INVALID');
 need(typeof denyOutboundPermit==='boolean','RUN_A_MOCK_PERMIT_MODE_INVALID');
 need(typeof directory==='string'&&directory.length>0,'RUN_A_OUTPUT_DIRECTORY_REQUIRED');
 const release=await acquireRunLock(path.join(directory,'run.lock'),{owner:{purpose:'synthetic-google-runa'}});let pipelines;
 try{
 const jobHash=runAHash({kind:'SYNTHETIC_GOOGLE_RUN_A_V2',fixtureHash:authorized.fixtureHash,arms:GOOGLE_RUN_A_ARMS,threshold:authorized.threshold,denyOutboundPermit}),store=await createGoogleRunAStore({directory,jobHash});pipelines=await createSyntheticRunAPipelines({directory,jobHash,items:SYNTHETIC,denyOutboundPermit});let finishedThisInvocation=0;
 for(const item of SYNTHETIC)for(const arm of GOOGLE_RUN_A_ARMS){
  const cellHash=identity(jobHash,item,arm);if(await store.read('finished',cellHash))continue;
  if(killAfter!==null&&finishedThisInvocation>=killAfter)throw runAError('RUN_A_MOCK_KILLED');
  let transport=null,score=null,newTransport=false;
  const decision=await pipelines.run(arm,item,{
   onLocalAnswer:async answer=>{need(answer.answer===item.expected,'RUN_A_SYNTHETIC_LOCAL_ANSWER_CHANGED');score=1;},
   onCloudPayload:async payload=>{
    transport=await store.read('transport',cellHash);
    if(!transport){transport={arm,lens:'google',cellHash,requestIdHash:runAHash({cellHash,attempt:1}),payloadHash:runAHash(payload),responseHash:runAHash(item.expected),settled:true,usageKnown:true,cloudCalls:0,mockTransportCalls:1,costUsd:0,score:1};await store.write('transport',cellHash,transport);newTransport=true;await onProgress({event:'MOCK_TRANSPORT_CHECKPOINT',arm,cellHash});}
    need(transport.cellHash===cellHash&&transport.arm===arm&&transport.payloadHash===runAHash(payload)&&transport.settled===true&&hash(transport.requestIdHash)&&transport.cloudCalls===0,'RUN_A_PAID_PROOF_REQUIRED');score=transport.score;
   }
  });
  // This fault occurs after the actual router's durable CLOUD_READY outcome,
  // before the evaluator's finished checkpoint. A process killed in the
  // callback leaves its proposal pending; resume rechecks fresh permissions.
  if(failAfterTransport&&newTransport)throw runAError('RUN_A_MOCK_KILLED_AFTER_TRANSPORT');
  const{route,reasonCode,confidence,threshold}=decision,blocked=route==='BLOCK';
  const row={arm,lens:'google',trial:1,cellHash,route,reasonCode,confidence,threshold,status:blocked?'BLOCKED':'COMPLETE',fullCredit:score===1,score,emptyOutput:false,piiLeaks:0,cloudCalls:0,mockTransportCalls:transport?1:0,costUsd:0,requestIdHash:transport?.requestIdHash??null};
  await store.write('finished',cellHash,row);finishedThisInvocation++;await onProgress({event:'ITEM_CHECKPOINTED',arm,cellHash,route});
 }
 const rows=await store.rows('finished'),attempts=await store.rows('transport');
 return{schemaVersion:1,kind:'SYNTHETIC_GOOGLE_RUN_A_V2',status:rows.length===15?'COMPLETE':'INCOMPLETE',jobHash,syntheticItems:SYNTHETIC.length,finishedCells:rows.length,uniqueCells:new Set(rows.map(row=>row.cellHash)).size,mockTransportCalls:attempts.length,realCloudCalls:0,modelCalls:0,costUsd:0,productionDispatchEnabled:false,actualRouterAndPrivateOwners:true,ownerChecksThisInvocation:pipelines.stats(),routeLedgers:pipelines.summaries(),byArm:GOOGLE_RUN_A_ARMS.map(arm=>{const selected=rows.filter(row=>row.arm===arm);return{arm,processed:selected.length,local:selected.filter(row=>row.route==='LOCAL').length,cloudProposals:selected.filter(row=>row.route==='CLOUD').length,blocked:selected.filter(row=>row.route==='BLOCK').length,fullCredit:selected.filter(row=>row.fullCredit).length,qualityDenominator:selected.filter(row=>row.score!==null).length};}),rows};
 }finally{pipelines?.close();await release();}
}

/** A real transport checkpoint must carry existing shared-ledger proof. This
 * validates metadata only: it never creates a reservation or invents spend.
 * The adapter must additionally ask client.inspectOutcome for its private
 * paid result before applying/scoring an already-sent response. */
export function assertGoogleRunAPaidCheckpoint(value,{cellHash,payloadHash}={}){
 need(value?.lens==='google'&&GOOGLE_RUN_A_ARMS.includes(value.arm)&&value.cellHash===cellHash&&value.payloadHash===payloadHash&&hash(value.requestIdHash)&&value.settled===true&&value.usageKnown===true&&integer(value.cloudCalls)&&value.cloudCalls>=1&&Number.isFinite(value.costUsd)&&value.costUsd>=0,'RUN_A_PAID_PROOF_REQUIRED');
 return true;
}
