import {readFile,mkdir,lstat,realpath} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';
import {sha256} from '../rag/receipts.mjs';
import {acquireRunLock} from '../comparison/run-lock.mjs';
import {durableStage6fJson,optionalStage6fJson,appendStage6fJsonl} from './stage6f-io.mjs';
import {formatStage6fAwst} from './stage6f-metrics.mjs';
import {verifyMetaRewriteStudyRuntimePin} from './meta-rewrite-study-runtime.mjs';
import {ROOT,RUN_ID,loadResearchGateInputs,assertResearchGateIntegrity} from './research-gates-io.mjs';
import {createResearchGateEngine} from './research-gates-engine.mjs';
import {evaluateResearchGateA,renderResearchGateReport} from './research-gates-report.mjs';
import {runResearchStage7} from './research-gates-stage7.mjs';
const exec=promisify(execFile),fail=(code,extra={})=>Object.assign(new Error(code),{code,...extra});
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const denied=new Set(['question','content','sourceText','text','messages','prompt','answer','privateValues','piiSeeds','releasePermit','checkPermit']);
export const researchMetadataOnly=value=>Array.isArray(value)?value.every(researchMetadataOnly):value&&typeof value==='object'?Object.entries(value).every(([key,child])=>!denied.has(key)&&researchMetadataOnly(child)):true;
const safeCode=error=>/^[A-Z][A-Z_0-9]{0,99}$/.test(error?.code??'')?error.code:'RESEARCH_GATE_LOCAL_OPERATION_FAILED';
export function verifyResearchCheckpoint(saved,{identityHash,phase,item}={}){
 if(saved==null)return null;
 if(!hash(identityHash)||!hash(item?.hash)||saved.identityHash!==identityHash||saved.phase!==phase||saved.itemId!==item.id||saved.itemHash!==item.hash||saved.rowHash!==sha256(saved.row)||saved.row?.id!==item.id)throw fail('RESEARCH_GATE_CHECKPOINT_IDENTITY_CHANGED');
 if(!researchMetadataOnly(saved.row)||saved.row.localOnly!==true||saved.row.actualCloudCalls!==0)throw fail('RESEARCH_GATE_CHECKPOINT_CONTENT_OR_AUTHORITY');
 if(phase==='stage7-local-applications'){
  if(!hash(item.sourceHash)||!hash(item.contextHash)||saved.row.sourceHash!==item.sourceHash||saved.row.contextHash!==item.contextHash)throw fail('RESEARCH_GATE_CHECKPOINT_SOURCE_CHANGED');
 }else if(saved.row.sourceHash!==item.hash)throw fail('RESEARCH_GATE_CHECKPOINT_SOURCE_CHANGED');
 return saved.row;
}
async function verifyPid(){
 const script="$ErrorActionPreference='Stop'; $p=@(Get-NetTCPConnection -LocalPort 11434 -State Listen -ErrorAction Stop | Select-Object -ExpandProperty OwningProcess -Unique); [ordered]@{pid=if($p.Count -eq 1){$p[0]}else{0}} | ConvertTo-Json -Compress";
 let value;try{value=JSON.parse((await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,maxBuffer:128*1024})).stdout);}catch{throw fail('RESEARCH_GATE_PINNED_PID_UNAVAILABLE');}
 if(value.pid!==37852)throw fail('RESEARCH_GATE_PINNED_PID_CHANGED');return{pid:37852};
}
export async function runResearchGatePhase({phase,root=ROOT,privateRoot,onProgress=()=>{}}={}){
 if(!['gate-a','stage7'].includes(phase))throw fail('RESEARCH_GATE_PHASE_INVALID');
 root=path.resolve(root);const inputs=await loadResearchGateInputs(root),{method,source,frame}=inputs,privateDirectory=path.resolve(privateRoot??path.join(root,'../Handoff-private/research-gates/runs',RUN_ID)),directory=path.join(root,'results',RUN_ID),logs=path.join(root,'.logs/research-gates',RUN_ID);
 const relative=path.relative(root,privateDirectory);if(!relative||!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative))throw fail('RESEARCH_GATE_PRIVATE_ROOT_REQUIRED');
 await mkdir(privateDirectory,{recursive:true,mode:0o700});if((await lstat(privateDirectory)).isSymbolicLink()||!(path.relative(await realpath(root),await realpath(privateDirectory))).startsWith('..'+path.sep))throw fail('RESEARCH_GATE_PRIVATE_ROOT_REQUIRED');
 const identity={runId:RUN_ID,sourceHash:source.hash,methodHash:sha256(method),inputHashes:inputs.fullInputs.inputHashes,qualityHash:inputs.quality.hash,modelDigests:frame.expectedDigests,seed:20261027},identityHash=sha256(identity);
 const release=await acquireRunLock(path.join(logs,'run.lock'),{owner:{runId:RUN_ID,purpose:'locked-research-gates-local-only'}});let engine,runtimeStart,runtimeEnd,result,failedGate=null;
 const progress=async value=>{const record={at:new Date().toISOString(),runId:RUN_ID,...value,cloudCalls:0,spendUsd:0};await appendStage6fJsonl(path.join(logs,'progress.jsonl'),record);onProgress(record);};
 const rowFile=(scope,item)=>path.join(privateDirectory,'finished',scope,sha256(item.id)+'.json');
 const readCheckpoint=async(scope,item)=>verifyResearchCheckpoint(await optionalStage6fJson(rowFile(scope,item)),{identityHash,phase:scope,item});
 const checkpoint=async(scope,item,row)=>{const saved={identityHash,phase:scope,itemId:item.id,itemHash:item.hash,rowHash:sha256(row),row};verifyResearchCheckpoint(saved,{identityHash,phase:scope,item});await durableStage6fJson(rowFile(scope,item),saved);};
 const reportFor=(gateA,stage7,status)=>{const timestamp=new Date().toISOString();return{schemaVersion:1,runId:RUN_ID,status,timestamp,timestampAwst:formatStage6fAwst(timestamp),sourceHash:source.hash,methodId:method.methodId,seed:method.seed,gateA,stage7,cloudCalls:0,spendUsd:0,liveDispatchEnabled:false,killSwitchOn:true,cloudBudgetSet:false,notes:method.notes};};
 try{
  await assertResearchGateIntegrity(root,inputs);runtimeStart={...await verifyMetaRewriteStudyRuntimePin(frame.pin),...await verifyPid()};
  const previous=await optionalStage6fJson(path.join(privateDirectory,'study.json'));if(previous&&sha256(previous.identity)!==identityHash)throw fail('RESEARCH_GATE_RUN_IDENTITY_CHANGED');if(!previous)await durableStage6fJson(path.join(privateDirectory,'study.json'),{identity,source,method});
  const existingSeal=await optionalStage6fJson(path.join(privateDirectory,phase+'-seal.json'));
  if(existingSeal){
   const bytes=await readFile(path.join(directory,phase+'.json'));if(existingSeal.identityHash!==identityHash||existingSeal.reportHash!==sha256(bytes))throw fail('RESEARCH_GATE_COMPLETED_SEAL_CHANGED');
   for(const descriptor of existingSeal.finished){const row=await readCheckpoint(descriptor.phase,descriptor.item);if(!row||sha256(row)!==descriptor.rowHash)throw fail('RESEARCH_GATE_COMPLETED_ROW_CHANGED');}
   await assertResearchGateIntegrity(root,inputs);return{...JSON.parse(bytes),replayed:true,inferenceRepeated:false};
  }
  let gateAData=null,gateARows=[];
  if(phase==='stage7'){
   const checks=await optionalStage6fJson(path.join(directory,'gate-a-checks.json')),raw=await readFile(path.join(directory,'gate-a.json'));gateAData=JSON.parse(raw);
   if(checks?.status!=='PASS'||checks.sourceHash!==source.hash||checks.reportHash!==sha256(raw)||checks.scans?.status!=='PASS'||gateAData.gateA?.status!=='PASS')throw fail('RESEARCH_GATE_A_PUBLICATION_REQUIRED');
   for(const item of frame.items){const row=await readCheckpoint('gate-a',item);if(!row)throw fail('RESEARCH_GATE_A_FINISHED_ROWS_REQUIRED');gateARows.push(row);}
  }
  engine=await createResearchGateEngine({root,inputs,privateDirectory,phase,onProgress:progress});await engine.warmup();
  const finished=[];
  const descriptor=item=>({id:item.id,hash:item.hash,...(item.sourceHash?{sourceHash:item.sourceHash}:{}),...(item.contextHash?{contextHash:item.contextHash}:{})});
  const trackedCheckpoint=async(scope,item,row)=>{await checkpoint(scope,item,row);finished.push({phase:scope,item:descriptor(item),rowHash:sha256(row)});};
  const trackedRead=async(scope,item)=>{const row=await readCheckpoint(scope,item);if(row)finished.push({phase:scope,item:descriptor(item),rowHash:sha256(row)});return row;};
  if(phase==='gate-a'){
   await engine.setPhase('gate-a');
   for(const item of frame.items){await assertResearchGateIntegrity(root,inputs);let row=await trackedRead('gate-a',item);if(!row){const measured=await engine.outbound(item);row=measured.row;await trackedCheckpoint('gate-a',item,row);}gateARows.push(row);await progress({phase:'gate-a',completed:gateARows.length,total:frame.items.length});if(row.piiLeak||row.error||!row.primaryAvailable)throw fail(row.piiLeak?'RESEARCH_GATE_PII_SURVIVOR':'RESEARCH_GATE_UNRESOLVED_ERROR');}
   const gateA=evaluateResearchGateA(gateARows,method);result=reportFor(gateA,null,gateA.status==='PASS'?'GATE_A_PASSED_STAGE7_PENDING':'FAIL');await progress({phase:'gate-a-check',status:gateA.status});
   if(gateA.status!=='PASS'){failedGate='gate-a';throw fail('RESEARCH_GATE_A_FAILED',{gateId:failedGate,researchReport:result});}
  }else{
   const gates=[];
   try{const measured=await runResearchStage7({inputs,engine,gateARows,readCheckpoint:trackedRead,checkpoint:trackedCheckpoint,onProgress:progress,onGate:async gate=>{gates.push(gate);await appendStage6fJsonl(path.join(logs,'gates.jsonl'),{timestamp:new Date().toISOString(),phase,gate,cloudCalls:0,spendUsd:0});await progress({phase:'stage7-check',check:gate.id,status:gate.status});}});result=reportFor(gateAData.gateA,{...measured,status:'PASS'},'COMPLETE_LOCAL_ONLY');}
   catch(error){failedGate=error.gateId??safeCode(error);result=reportFor(gateAData.gateA,{status:'FAIL',gates,failedGate,error:safeCode(error)},'FAIL');throw Object.assign(error,{researchReport:result});}
  }
  await engine.verifyEnvironment();runtimeEnd={...await verifyMetaRewriteStudyRuntimePin(frame.pin),...await verifyPid()};await assertResearchGateIntegrity(root,inputs);
  const engineStatus=engine.status();if(engineStatus.fatalCode||engineStatus.network.externalRequests||engineStatus.network.blockedExternalRequests||engineStatus.network.blockedLocalRequests)throw fail('RESEARCH_GATE_NETWORK_OR_INTEGRITY_FAILURE');
  const provenance={schemaVersion:1,runId:RUN_ID,phase,identityHash,identity,source,method,runtimeStart,runtimeEnd,engine:engineStatus,cloudCalls:0,spendUsd:0,liveDispatchEnabled:false};
  await mkdir(directory,{recursive:true});await durableStage6fJson(path.join(directory,phase+'-provenance.json'),provenance);await durableStage6fJson(path.join(directory,phase+'.json'),result);await durableStage6fJson(path.join(directory,phase+'-observations.json'),phase==='gate-a'?{identityHash,sourceHash:source.hash,rows:gateARows,cloudCalls:0,spendUsd:0}:{identityHash,sourceHash:source.hash,outboundRows:result.stage7.outboundRows,inboundRows:result.stage7.inboundRows,qualityRows:result.stage7.qualityRows,cloudCalls:0,spendUsd:0});
  const {writeFile}=await import('node:fs/promises');await writeFile(path.join(directory,phase+'-summary.md'),renderResearchGateReport(result),{flag:'wx'});
  if(failedGate)throw fail('RESEARCH_GATE_A_FAILED',{gateId:failedGate,researchReport:result});
  await durableStage6fJson(path.join(privateDirectory,phase+'-seal.json'),{identityHash,finished,reportHash:sha256(await readFile(path.join(directory,phase+'.json')))});await progress({phase:'complete',completedPhase:phase,status:'PASS'});return result;
 }catch(error){
  await mkdir(directory,{recursive:true});if(error.researchReport){await durableStage6fJson(path.join(directory,phase+'.json'),error.researchReport);const {writeFile}=await import('node:fs/promises');await writeFile(path.join(directory,phase+'-summary.md'),renderResearchGateReport(error.researchReport));}
  const failure={runId:RUN_ID,phase,status:'FAIL',timestamp:new Date().toISOString(),code:safeCode(error),failedGate:error.gateId??failedGate,identityHash,cloudCalls:0,spendUsd:0,liveDispatchEnabled:false};await durableStage6fJson(path.join(directory,phase+'-failure.json'),failure);await progress({phase:'stopped',status:'FAIL',code:failure.code,failedGate:failure.failedGate});throw fail(failure.code,{gateId:failure.failedGate});
 }finally{await engine?.close?.();await release();}
}
