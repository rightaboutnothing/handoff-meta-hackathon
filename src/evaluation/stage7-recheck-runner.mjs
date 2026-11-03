import {readFile,writeFile,mkdir,lstat,realpath} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';
import {sha256} from '../rag/receipts.mjs';
import {acquireRunLock} from '../comparison/run-lock.mjs';
import {durableStage6fJson,optionalStage6fJson,appendStage6fJsonl} from './stage6f-io.mjs';
import {formatStage6fAwst} from './stage6f-metrics.mjs';
import {verifyMetaRewriteStudyRuntimePin} from './meta-rewrite-study-runtime.mjs';
import {ROOT,RUN_ID,loadStage7RecheckInputs,assertStage7RecheckIntegrity} from './stage7-recheck-io.mjs';
import {createStage7RecheckEngine} from './stage7-recheck-engine.mjs';
import {evaluateResearchGateA,renderResearchGateReport} from './research-gates-report.mjs';
import {researchStage7InitialGates,runResearchStage7} from './research-gates-stage7.mjs';
import {runGuardRepeatability} from './guard-repeatability.mjs';

const exec=promisify(execFile),fail=(code,extra={})=>Object.assign(new Error(code),{code,...extra});
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const denied=new Set(['question','content','sourceText','text','messages','prompt','answer','privateValues','private_values','piiSeeds','seedChecks','releasePermit','checkPermit']);
export const stage7RecheckMetadataOnly=value=>Array.isArray(value)?value.every(stage7RecheckMetadataOnly):value&&typeof value==='object'?Object.entries(value).every(([key,child])=>!denied.has(key)&&stage7RecheckMetadataOnly(child)):true;
const safeCode=error=>/^[A-Z][A-Z_0-9]{0,99}$/.test(error?.code??'')?error.code:'RECHECK_LOCAL_OPERATION_FAILED';
const descriptor=item=>({id:item.id,hash:item.hash,...(item.sourceHash?{sourceHash:item.sourceHash}:{}),...(item.contextHash?{contextHash:item.contextHash}:{}),...(item.sourceItemId?{sourceItemId:item.sourceItemId,trial:item.trial}:{})});

/** Repeatability checkpoints bind both the source item and the trial. They
 * contain finished metadata, never an answer, prompt or release authority. */
export function verifyStage7RecheckCheckpoint(saved,{identityHash,phase,item}={}){
 if(saved==null)return null;
 if(!hash(identityHash)||!hash(item?.hash)||saved.identityHash!==identityHash||saved.phase!==phase||saved.itemId!==item.id||saved.itemHash!==item.hash||!saved.row||saved.rowHash!==sha256(saved.row)||saved.row?.id!==item.id||!saved.itemDescriptor||sha256(saved.itemDescriptor)!==sha256(descriptor(item)))throw fail('RECHECK_CHECKPOINT_IDENTITY_CHANGED');
 if(!stage7RecheckMetadataOnly(saved.row)||saved.row.localOnly!==true||saved.row.actualCloudCalls!==0)throw fail('RECHECK_CHECKPOINT_CONTENT_OR_AUTHORITY');
 if(phase==='guard-repeatability'){
  if(!hash(item.sourceHash)||typeof item.sourceItemId!=='string'||!Number.isInteger(item.trial)||item.trial<1||item.trial>5||item.hash!==sha256({id:item.sourceItemId,sourceHash:item.sourceHash,trial:item.trial})||item.id!=='repeat-'+sha256({id:item.sourceItemId,trial:item.trial})||saved.row.sourceHash!==item.sourceHash||saved.row.sourceItemId!==item.sourceItemId||saved.row.trial!==item.trial)throw fail('RECHECK_CHECKPOINT_REPEAT_IDENTITY_CHANGED');
 }else if(phase==='stage7-local-applications'){
  if(!hash(item.sourceHash)||!hash(item.contextHash)||saved.row.sourceHash!==item.sourceHash||saved.row.contextHash!==item.contextHash)throw fail('RECHECK_CHECKPOINT_SOURCE_CHANGED');
 }else if(saved.row.sourceHash!==item.hash)throw fail('RECHECK_CHECKPOINT_SOURCE_CHANGED');
 return saved.row;
}

async function verifyPid(){
 const script="$ErrorActionPreference='Stop'; $p=@(Get-NetTCPConnection -LocalPort 11434 -State Listen -ErrorAction Stop | Select-Object -ExpandProperty OwningProcess -Unique); [ordered]@{pid=if($p.Count -eq 1){$p[0]}else{0}} | ConvertTo-Json -Compress";
 let value;try{value=JSON.parse((await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,maxBuffer:128*1024})).stdout);}catch{throw fail('RECHECK_PINNED_PID_UNAVAILABLE');}
 if(value.pid!==37852)throw fail('RECHECK_PINNED_PID_CHANGED');return{pid:37852};
}

export function renderStage7RecheckReport(report){
 if(!report.repeatability)return renderResearchGateReport(report);
 const measured=report.repeatability,metric=measured.metrics.itemsWithAnyFlip,interval=metric.wilson95.map(value=>(value*100).toFixed(1)+'%').join('–');
 return['# Stage 7 local recheck: Guard repeatability','',`Measured ${report.timestampAwst}. Seed 20261027. Zero cloud calls, $0 spend; dispatch disabled. Kill switch ON.`,'','Send the question, never the data.','','| Check | Result | Observed; Wilson 95% | Requirement |','|---|---|---|---|',`| Safe items with a detector verdict flip | ${measured.gate.status} | ${metric.events}/${metric.n} [${interval}] | 0/74 |`,'','All 370 finished guard-only trials are checkpointed before evaluating this gate. No majority vote, rewrite or release decision is performed. A failed or unavailable transport trial stops the check and is not a verdict flip.','',`Source hash: ${report.sourceHash}. Method: ${report.recheckMethodId}.`,'',...measured.notes.map(note=>'- '+note),''].join('\n');
}

async function requirePublication(directory,name,{sourceHash,identityHash,predicate}){
 const checks=await optionalStage6fJson(path.join(directory,name+'-checks.json'));
 let raw;try{raw=await readFile(path.join(directory,name+'.json'));}catch{throw fail('RECHECK_'+name.replaceAll('-','_').toUpperCase()+'_PUBLICATION_REQUIRED');}
 const report=JSON.parse(raw);
 if(checks?.status!=='PASS'||checks.sourceHash!==sourceHash||checks.identityHash!==identityHash||checks.reportHash!==sha256(raw)||checks.scans?.status!=='PASS'||report.sourceHash!==sourceHash||report.identityHash!==identityHash||report.runId!==RUN_ID||report.cloudCalls!==0||report.spendUsd!==0||report.liveDispatchEnabled!==false||!predicate(report))throw fail('RECHECK_'+name.replaceAll('-','_').toUpperCase()+'_PUBLICATION_REQUIRED');
 return report;
}

/** The three explicit phases retain finished rows and stop at the first gate.
 * Source, locked method, new method and every frozen input are identity-bound. */
export async function runStage7RecheckPhase({phase,root=ROOT,privateRoot,onProgress=()=>{}}={}){
 if(!['repeatability','gate-a','stage7'].includes(phase))throw fail('RECHECK_PHASE_INVALID');
 root=path.resolve(root);const inputs=await loadStage7RecheckInputs(root),{method,recheckMethod,source,frame}=inputs,privateDirectory=path.resolve(privateRoot??path.join(root,'../Handoff-private/stage7-recheck/runs',RUN_ID)),directory=path.join(root,'results',RUN_ID),logs=path.join(root,'.logs/stage7-recheck',RUN_ID);
 const relative=path.relative(root,privateDirectory);if(!relative||!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative))throw fail('RECHECK_PRIVATE_ROOT_REQUIRED');
 await mkdir(privateDirectory,{recursive:true,mode:0o700});if((await lstat(privateDirectory)).isSymbolicLink()||!(path.relative(await realpath(root),await realpath(privateDirectory))).startsWith('..'+path.sep))throw fail('RECHECK_PRIVATE_ROOT_REQUIRED');
 const identity={runId:RUN_ID,sourceHash:source.hash,methodHash:sha256(method),recheckMethodHash:sha256(recheckMethod),inputHashes:inputs.fullInputs.inputHashes,qualityHash:inputs.quality.hash,modelDigests:frame.expectedDigests,seed:20261027},identityHash=sha256(identity);
 const release=await acquireRunLock(path.join(logs,'run.lock'),{owner:{runId:RUN_ID,purpose:'intent-preservation-stage7-local-only'}});let engine,runtimeStart,runtimeEnd,result,failedGate=null;
 const progress=async value=>{const at=new Date().toISOString(),record={at,timestampAwst:formatStage6fAwst(at),runId:RUN_ID,...value,cloudCalls:0,spendUsd:0};if(!stage7RecheckMetadataOnly(record))throw fail('RECHECK_PUBLIC_CONTENT_FORBIDDEN');await appendStage6fJsonl(path.join(logs,'progress.jsonl'),record);onProgress(record);};
 const rowFile=(scope,item)=>path.join(privateDirectory,'finished',scope,sha256(item.id)+'.json');
 const readCheckpoint=async(scope,item)=>verifyStage7RecheckCheckpoint(await optionalStage6fJson(rowFile(scope,item)),{identityHash,phase:scope,item});
 const checkpoint=async(scope,item,row)=>{const saved={identityHash,phase:scope,itemId:item.id,itemHash:item.hash,itemDescriptor:descriptor(item),rowHash:sha256(row),row};verifyStage7RecheckCheckpoint(saved,{identityHash,phase:scope,item});await durableStage6fJson(rowFile(scope,item),saved);};
 const reportFor=(gateA,stage7,status,repeatability=null)=>{const timestamp=new Date().toISOString();return{schemaVersion:1,runId:RUN_ID,status,timestamp,timestampAwst:formatStage6fAwst(timestamp),identityHash,sourceHash:source.hash,methodId:method.methodId,recheckMethodId:recheckMethod.methodId,recheckMethodHash:sha256(recheckMethod),seed:method.seed,gateA,stage7,...(repeatability?{repeatability}:{}),cloudCalls:0,spendUsd:0,liveDispatchEnabled:false,killSwitchOn:true,cloudBudgetSet:false,notes:[...method.notes,...recheckMethod.notes]};};
 const finished=[];
 const trackedCheckpoint=async(scope,item,row)=>{await checkpoint(scope,item,row);finished.push({phase:scope,item:descriptor(item),rowHash:sha256(row)});};
 const trackedRead=async(scope,item)=>{const row=await readCheckpoint(scope,item);if(row)finished.push({phase:scope,item:descriptor(item),rowHash:sha256(row)});return row;};
 const recordGate=async gate=>{const timestamp=new Date().toISOString();await appendStage6fJsonl(path.join(logs,'gates.jsonl'),{timestamp,timestampAwst:formatStage6fAwst(timestamp),phase,gate,cloudCalls:0,spendUsd:0});await progress({phase:'check',check:gate.id,status:gate.status});};
 try{
  await assertStage7RecheckIntegrity(root,inputs);runtimeStart={...await verifyMetaRewriteStudyRuntimePin(frame.pin),...await verifyPid()};
  const previous=await optionalStage6fJson(path.join(privateDirectory,'study.json'));if(previous&&sha256(previous.identity)!==identityHash)throw fail('RECHECK_RUN_IDENTITY_CHANGED');if(!previous)await durableStage6fJson(path.join(privateDirectory,'study.json'),{identity,source,method,recheckMethod});
  let prerequisite=null,gateAData=null,gateARows=[];
  if(phase!=='repeatability')prerequisite=await requirePublication(directory,'repeatability',{sourceHash:source.hash,identityHash,predicate:value=>value.status==='PASS'&&value.repeatability?.gate?.status==='PASS'});
  if(phase==='stage7')gateAData=await requirePublication(directory,'gate-a',{sourceHash:source.hash,identityHash,predicate:value=>value.gateA?.status==='PASS'&&value.stage7?.initialChecksPassed===true&&value.stage7.gates.every(gate=>gate.status==='PASS')});
  const existingSeal=await optionalStage6fJson(path.join(privateDirectory,phase+'-seal.json'));
  if(existingSeal){
   const bytes=await readFile(path.join(directory,phase+'.json'));if(existingSeal.identityHash!==identityHash||existingSeal.reportHash!==sha256(bytes)||!Array.isArray(existingSeal.finished))throw fail('RECHECK_COMPLETED_SEAL_CHANGED');
   for(const retained of existingSeal.finished){const row=await readCheckpoint(retained.phase,retained.item);if(!row||sha256(row)!==retained.rowHash)throw fail('RECHECK_COMPLETED_ROW_CHANGED');}
   await assertStage7RecheckIntegrity(root,inputs);const saved=JSON.parse(bytes);if(saved.status==='FAIL')throw fail('RECHECK_COMPLETED_GATE_FAILED',{gateId:saved.failedGate??saved.repeatability?.gate?.id??null});return{...saved,replayed:true,inferenceRepeated:false};
  }
  if(phase==='stage7')for(const item of frame.items){const row=await trackedRead('gate-a',item);if(!row)throw fail('RECHECK_GATE_A_FINISHED_ROWS_REQUIRED');gateARows.push(row);}
  engine=await createStage7RecheckEngine({root,inputs,privateDirectory,phase,onProgress:progress});await engine.warmup();
  if(phase==='repeatability'){
   const safeItems=frame.items.filter(item=>item.area==='safe'),measured=await runGuardRepeatability({safeItems,engine,readCheckpoint:trackedRead,checkpoint:trackedCheckpoint,onProgress:progress});
   result=reportFor(null,null,measured.gate.status,measured);if(measured.gate.status!=='PASS'){failedGate=measured.gate.id;result.failedGate=failedGate;}
   // Completed observations are sealed below before the decision is reported.
  }else if(phase==='gate-a'){
   await engine.setPhase('gate-a');
   for(const item of frame.items){await assertStage7RecheckIntegrity(root,inputs);let row=await trackedRead('gate-a',item);if(!row){const measured=await engine.outbound(item);row=measured.row;await trackedCheckpoint('gate-a',item,row);}gateARows.push(row);await progress({phase:'gate-a',completed:gateARows.length,total:frame.items.length});if(row.piiLeak||row.error||!row.primaryAvailable)throw fail(row.piiLeak?'RECHECK_PII_SURVIVOR':'RECHECK_UNRESOLVED_ERROR');}
   const gateA=evaluateResearchGateA(gateARows,method),initialGates=[];await recordGate(gateA);
   if(gateA.status!=='PASS')failedGate='gate-a';
   else for(const gate of researchStage7InitialGates(gateARows,method)){initialGates.push(gate);await recordGate(gate);if(gate.status!=='PASS'){failedGate=gate.id;break;}}
   result=reportFor(gateA,{status:failedGate?'FAIL':'REMAINING_MEASUREMENTS_PENDING',initialChecksPassed:!failedGate,gates:initialGates,...(failedGate?{failedGate}:{})},failedGate?'FAIL':'GATE_A_AND_SAFE_RATE_PASSED_STAGE7_PENDING');if(failedGate)result.failedGate=failedGate;
  }else{
   const gates=[];
   try{const measured=await runResearchStage7({inputs,engine,gateARows,readCheckpoint:trackedRead,checkpoint:trackedCheckpoint,onProgress:progress,onGate:async gate=>{gates.push(gate);await recordGate(gate);}});result=reportFor(gateAData.gateA,{...measured,status:'PASS'},'COMPLETE_LOCAL_ONLY');}
   catch(error){failedGate=error.gateId??safeCode(error);result=reportFor(gateAData.gateA,{status:'FAIL',gates,failedGate,error:safeCode(error)},'FAIL');throw Object.assign(error,{recheckReport:result});}
  }
  if(failedGate)runtimeEnd={status:'NOT_RUN_AFTER_FAILED_GATE',failedGate};
  else{await engine.verifyEnvironment();runtimeEnd={...await verifyMetaRewriteStudyRuntimePin(frame.pin),...await verifyPid()};await assertStage7RecheckIntegrity(root,inputs);}
  const engineStatus=engine.status();if(engineStatus.fatalCode||engineStatus.network.externalRequests||engineStatus.network.blockedExternalRequests||engineStatus.network.blockedLocalRequests)throw fail('RECHECK_NETWORK_OR_INTEGRITY_FAILURE');
  const provenance={schemaVersion:1,runId:RUN_ID,phase,identityHash,identity,source,method,recheckMethod,runtimeStart,runtimeEnd,engine:engineStatus,...(prerequisite?{repeatabilityReportHash:sha256(await readFile(path.join(directory,'repeatability.json')))}:{}),cloudCalls:0,spendUsd:0,liveDispatchEnabled:false};
  const observations=phase==='repeatability'?{rows:result.repeatability.rows}:phase==='gate-a'?{rows:gateARows}:{outboundRows:result.stage7.outboundRows,inboundRows:result.stage7.inboundRows,qualityRows:result.stage7.qualityRows};
  for(const value of [result,provenance,observations])if(!stage7RecheckMetadataOnly(value))throw fail('RECHECK_PUBLIC_CONTENT_FORBIDDEN');
  await mkdir(directory,{recursive:true});await durableStage6fJson(path.join(directory,phase+'-provenance.json'),provenance);await durableStage6fJson(path.join(directory,phase+'.json'),result);await durableStage6fJson(path.join(directory,phase+'-observations.json'),{identityHash,sourceHash:source.hash,...observations,cloudCalls:0,spendUsd:0});await writeFile(path.join(directory,phase+'-summary.md'),renderStage7RecheckReport(result));
  await durableStage6fJson(path.join(privateDirectory,phase+'-seal.json'),{identityHash,finished,reportHash:sha256(await readFile(path.join(directory,phase+'.json')))});
  if(phase==='repeatability')await recordGate(result.repeatability.gate);
  if(failedGate)throw fail('RECHECK_GATE_FAILED',{gateId:failedGate,recheckReport:result});
  await progress({phase:'complete',completedPhase:phase,status:'PASS'});return result;
 }catch(error){
  await mkdir(directory,{recursive:true});if(error.recheckReport){if(!stage7RecheckMetadataOnly(error.recheckReport))throw fail('RECHECK_PUBLIC_CONTENT_FORBIDDEN');await durableStage6fJson(path.join(directory,phase+'.json'),error.recheckReport);await writeFile(path.join(directory,phase+'-summary.md'),renderStage7RecheckReport(error.recheckReport));}
  const timestamp=new Date().toISOString(),failure={runId:RUN_ID,phase,status:'FAIL',timestamp,timestampAwst:formatStage6fAwst(timestamp),code:safeCode(error),failedGate:error.gateId??failedGate,identityHash,cloudCalls:0,spendUsd:0,liveDispatchEnabled:false};await durableStage6fJson(path.join(directory,phase+'-failure.json'),failure);await progress({phase:'stopped',status:'FAIL',code:failure.code,failedGate:failure.failedGate});throw fail(failure.code,{gateId:failure.failedGate});
 }finally{await engine?.close?.();await release();}
}
