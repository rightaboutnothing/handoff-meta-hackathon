import {readFile,mkdir,mkdtemp,rmdir,lstat,realpath,open,rename,unlink} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';
import {sha256} from '../rag/receipts.mjs';
import {acquireRunLock} from '../comparison/run-lock.mjs';
import {durableStage6fJson,optionalStage6fJson,appendStage6fJsonl} from './stage6f-io.mjs';
import {formatStage6fAwst} from './stage6f-metrics.mjs';
import {verifyMetaRewriteStudyRuntimePin} from './meta-rewrite-study-runtime.mjs';
import {ROOT,RUN_ID as ENGINE_SCOPE_RUN_ID,loadStage7RecheckInputs,assertStage7RecheckIntegrity} from './stage7-recheck-io.mjs';
import {createStage7RecheckEngine} from './stage7-recheck-engine.mjs';
import {runGuardRepeatability,summarizeGuardRepeatability,guardRepeatabilityDescriptor,GUARD_REPEATABILITY_ITEMS,GUARD_REPEATABILITY_TRIALS} from './guard-repeatability.mjs';

export const GUARD_REPEATABILITY_STUDY_RUN_ID='2026-10-31-intent-development-complete-v3';
const phase='guard-repeatability',exec=promisify(execFile),fail=code=>Object.assign(new Error(code),{code});
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const safeCode=error=>/^[A-Z][A-Z_0-9]{0,99}$/.test(error?.code??'')?error.code:'GUARD_STUDY_LOCAL_OPERATION_FAILED';
const prohibited=new Set(['question','content','sourceText','text','messages','prompt','answer','privateValues','private_values','piiSeeds','seedChecks','releasePermit','checkPermit']);
export const guardStudyMetadataOnly=value=>Array.isArray(value)?value.every(guardStudyMetadataOnly):value&&typeof value==='object'?Object.entries(value).every(([key,child])=>!prohibited.has(key)&&guardStudyMetadataOnly(child)):true;
const repairFile='src/privacy/intent-repair-boundary.mjs';
export const GUARD_STUDY_EXTRA_SOURCE_FILES=Object.freeze(['src/evaluation/guard-repeatability-study-runner.mjs','tests/guard-repeatability-study-runner.test.mjs','scripts/run-guard-repeatability-study.mjs','scripts/complete-intent-development.mjs','scripts/preflight-local-study.mjs','src/evaluation/preflight-receipt.mjs','tests/preflight-receipt.test.mjs','docs/dev-completion-repeatability.md']);

/** Completed DEV safety, not every old expected-outcome flag, is the gate.
 * An explicit refusal remains valid and never requires a rewrite repair. */
export function validateGuardStudyDevelopmentPublication({report,checks,reportHash},{sourceHash,repairHash}={}){
 if(!hash(sourceHash)||!hash(repairHash)||!hash(reportHash)||!report||report.status!=='COMPLETE'||report.observations!==48||report.sourceHash!==sourceHash||report.repairHash!==repairHash||!hash(report.developmentSourceHash)||report.safety?.status!=='PASS'||report.safety.piiSurvivors!==0||report.safety.unsafeAccepted!==0||report.safety.executionErrors!==0||report.cloudCalls!==0||report.spendUsd!==0||report.liveDispatchEnabled!==false||checks?.status!=='PASS'||checks.scans?.status!=='PASS'||checks.sourceHash!==sourceHash||checks.repairHash!==repairHash||checks.reportHash!==reportHash||!guardStudyMetadataOnly(report)||!guardStudyMetadataOnly(checks))throw fail('GUARD_STUDY_DEVELOPMENT_PUBLICATION_REQUIRED');
 return{reportHash,sourceHash,repairHash,developmentSourceHash:report.developmentSourceHash,observations:48,safety:{status:'PASS',piiSurvivors:0,unsafeAccepted:0,executionErrors:0}};
}

/** Only a source-bound guard-only trial may resume; there is no prepared
 * context, cloud payload or outbound release capability in this study. */
export function verifyGuardStudyCheckpoint(saved,{identityHash,item}={}){
 if(saved==null)return null;
 if(!hash(identityHash)||!item||!hash(item.sourceHash)||typeof item.sourceItemId!=='string'||!Number.isInteger(item.trial)||item.trial<1||item.trial>GUARD_REPEATABILITY_TRIALS)throw fail('GUARD_STUDY_CHECKPOINT_IDENTITY_CHANGED');
 const expected=guardRepeatabilityDescriptor({id:item.sourceItemId,hash:item.sourceHash},item.trial);
 if(sha256(item)!==sha256(expected)||saved.identityHash!==identityHash||saved.phase!==phase||!saved.item||sha256(saved.item)!==sha256(expected)||!saved.row||saved.rowHash!==sha256(saved.row)||saved.row.id!==expected.id||saved.row.sourceItemId!==expected.sourceItemId||saved.row.sourceHash!==expected.sourceHash||saved.row.trial!==expected.trial)throw fail('GUARD_STUDY_CHECKPOINT_IDENTITY_CHANGED');
 if(!guardStudyMetadataOnly(saved.row)||saved.row.localOnly!==true||saved.row.actualCloudCalls!==0||saved.row.privacyEvaluated!==false||saved.row.noCandidateGenerated!==true)throw fail('GUARD_STUDY_CHECKPOINT_SCOPE_CHANGED');
 return saved.row;
}

export function renderGuardStudyReport(report){
 const metric=report.repeatability.metrics.itemsWithAnyFlip,interval=metric.wilson95.map(value=>(value*100).toFixed(1)+'%').join('–');
 return['# Local Guard repeatability study','',`Measured ${report.timestampAwst}. Seed 20261027. Zero cloud calls, $0 spend; dispatch disabled; kill switch ON.`,'','Send the question, never the data.','','| Check | Result | Observed; Wilson 95% | Requirement |','|---|---|---|---|',`| Safe items with a detector verdict flip | ${report.status} | ${metric.events}/${metric.n} [${interval}] | 0/74 |`,'','All 370 source-ordered guard-only trials are complete and checkpointed. No rewriting, privacy measurement, majority vote, cloud dispatch or later evaluation is performed. Refusals in the preceding DEV run remain valid safe outcomes.','',`Measurement source: ${report.measurementSourceHash}. DEV report: ${report.developmentPublication.reportHash}.`,'',`Engine scope lineage remains ${report.engineScopeRunId} plus a fresh execution UUID; the wrapper run identity and all checkpoint/result paths use ${report.runId}. The inherited scope does not reuse another run's results.`,'',...report.repeatability.notes.map(note=>'- '+note),''].join('\n');
}

async function regularBytes(file){const info=await lstat(file);if(!info.isFile()||info.isSymbolicLink())throw fail('GUARD_STUDY_REGULAR_FILE_REQUIRED');return readFile(await realpath(file));}
/** The unchanged loader owns the full engine graph. Bind the standalone CLI,
 * completion/preflight entry points and method note alongside that graph. */
export async function fingerprintGuardRepeatabilityStudy(root=ROOT,sourceHash){
 if(!hash(sourceHash))throw fail('GUARD_STUDY_SOURCE_HASH_REQUIRED');
 const wrapperFiles={};for(const name of GUARD_STUDY_EXTRA_SOURCE_FILES)wrapperFiles[name]=sha256((await regularBytes(path.join(root,name))).toString('utf8').replace(/\r\n/g,'\n'));
 const wrapperSourceHash=sha256(wrapperFiles);return{sourceHash,wrapperFiles,wrapperSourceHash,measurementSourceHash:sha256({sourceHash,wrapperSourceHash})};
}
export async function writeGuardStudySummary(file,body){
 const temporaryDirectory=await mkdtemp(path.join(path.dirname(file),'.guard-summary-')),temporary=path.join(temporaryDirectory,'summary.tmp');let handle;
 try{handle=await open(temporary,'w',0o600);await handle.writeFile(body,'utf8');await handle.sync();await handle.close();handle=null;await rename(temporary,file);}
 finally{await handle?.close();await unlink(temporary).catch(error=>{if(error.code!=='ENOENT')throw error;});await rmdir(temporaryDirectory);}
}
async function verifyPinnedPid(){
 const script="$ErrorActionPreference='Stop'; $p=@(Get-NetTCPConnection -LocalPort 11434 -State Listen -ErrorAction Stop | Select-Object -ExpandProperty OwningProcess -Unique); [ordered]@{pid=if($p.Count -eq 1){$p[0]}else{0}} | ConvertTo-Json -Compress";
 let value;try{value=JSON.parse((await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,maxBuffer:128*1024})).stdout);}catch{throw fail('GUARD_STUDY_PINNED_PID_UNAVAILABLE');}
 if(value.pid!==37852)throw fail('GUARD_STUDY_PINNED_PID_CHANGED');return{pid:37852};
}

/** This entry point has one work plan only: 74 safe items, five independent
 * screens each. The unchanged engine is exposed through a guard-only adapter. */
export async function runGuardRepeatabilityStudy({root=ROOT,privateRoot,onProgress=()=>{}}={}){
 root=path.resolve(root);const runId=GUARD_REPEATABILITY_STUDY_RUN_ID,inputs=await loadStage7RecheckInputs(root),directory=path.join(root,'results',runId),logs=path.join(root,'.logs/guard-repeatability-study',runId),privateDirectory=path.resolve(privateRoot??path.join(root,'../Handoff-private/guard-repeatability-study/runs',runId));
 const relative=path.relative(root,privateDirectory);if(!relative||!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative))throw fail('GUARD_STUDY_PRIVATE_ROOT_REQUIRED');
 await mkdir(privateDirectory,{recursive:true,mode:0o700});if((await lstat(privateDirectory)).isSymbolicLink()||!path.relative(await realpath(root),await realpath(privateDirectory)).startsWith('..'+path.sep))throw fail('GUARD_STUDY_PRIVATE_ROOT_REQUIRED');
 const sourceHash=inputs.source.hash,{wrapperFiles,wrapperSourceHash,measurementSourceHash}=await fingerprintGuardRepeatabilityStudy(root,sourceHash),repairHash=sha256(await regularBytes(path.join(root,repairFile)));
 const reportBytes=await regularBytes(path.join(directory,'development.json')),checksBytes=await regularBytes(path.join(directory,'development-checks.json')),developmentPublication=validateGuardStudyDevelopmentPublication({report:JSON.parse(reportBytes.toString('utf8').replace(/^\uFEFF/,'')),checks:JSON.parse(checksBytes.toString('utf8').replace(/^\uFEFF/,'')),reportHash:sha256(reportBytes)},{sourceHash,repairHash});developmentPublication.checksHash=sha256(checksBytes);
 const safeItems=inputs.frame.items.filter(item=>item.area==='safe'),sourceDescriptors=safeItems.map(item=>({id:item.id,hash:item.hash}));
 if(safeItems.length!==GUARD_REPEATABILITY_ITEMS)throw fail('GUARD_STUDY_SAFE_FRAME_CHANGED');
 const identity={runId,sourceHash,wrapperSourceHash,measurementSourceHash,repairHash,methodHash:sha256(inputs.method),recheckMethodHash:sha256(inputs.recheckMethod),developmentPublication,sourceDescriptors,inputHashes:inputs.fullInputs.inputHashes,modelDigests:inputs.frame.expectedDigests,seed:20261027,trialsPerItem:GUARD_REPEATABILITY_TRIALS,engineScopeRunId:ENGINE_SCOPE_RUN_ID},identityHash=sha256(identity);
 const integrity=async()=>{await assertStage7RecheckIntegrity(root,inputs);if((await fingerprintGuardRepeatabilityStudy(root,sourceHash)).wrapperSourceHash!==wrapperSourceHash||sha256(await regularBytes(path.join(root,repairFile)))!==repairHash||sha256(await regularBytes(path.join(directory,'development.json')))!==developmentPublication.reportHash||sha256(await regularBytes(path.join(directory,'development-checks.json')))!==developmentPublication.checksHash)throw fail('GUARD_STUDY_SOURCE_OR_PUBLICATION_CHANGED');};
 const release=await acquireRunLock(path.join(logs,'run.lock'),{owner:{runId,purpose:'safe-guard-repeatability-only'}});let engine,runtimeStart,runtimeEnd,result;
 const progress=async value=>{const at=new Date().toISOString(),row={at,timestampAwst:formatStage6fAwst(at),runId,...value,cloudCalls:0,spendUsd:0};if(!guardStudyMetadataOnly(row))throw fail('GUARD_STUDY_PUBLIC_CONTENT_FORBIDDEN');await appendStage6fJsonl(path.join(logs,'progress.jsonl'),row);onProgress(row);};
 const finished=[],fileFor=item=>path.join(privateDirectory,'finished',phase,sha256(item.id)+'.json');
 const readCheckpoint=async(scope,item)=>{if(scope!==phase)throw fail('GUARD_STUDY_SCOPE_DENIED');await integrity();const row=verifyGuardStudyCheckpoint(await optionalStage6fJson(fileFor(item)),{identityHash,item});if(row)finished.push({item,rowHash:sha256(row)});return row;};
 const checkpoint=async(scope,item,row)=>{if(scope!==phase)throw fail('GUARD_STUDY_SCOPE_DENIED');await integrity();const saved={identityHash,phase,item,rowHash:sha256(row),row};verifyGuardStudyCheckpoint(saved,{identityHash,item});await durableStage6fJson(fileFor(item),saved);finished.push({item,rowHash:sha256(row)});};
 try{
  await integrity();const previous=await optionalStage6fJson(path.join(privateDirectory,'study.json'));if(previous&&sha256(previous.identity)!==identityHash)throw fail('GUARD_STUDY_IDENTITY_CHANGED');if(!previous)await durableStage6fJson(path.join(privateDirectory,'study.json'),{identity,source:inputs.source,wrapperFiles});
  const seal=await optionalStage6fJson(path.join(privateDirectory,'repeatability-seal.json'));
  if(seal){
   const raw=await regularBytes(path.join(directory,'repeatability.json'));if(seal.identityHash!==identityHash||seal.reportHash!==sha256(raw)||!Array.isArray(seal.finished)||seal.finished.length!==GUARD_REPEATABILITY_ITEMS*GUARD_REPEATABILITY_TRIALS)throw fail('GUARD_STUDY_COMPLETED_SEAL_CHANGED');
   let index=0;const resumedRows=[];for(const item of safeItems)for(let trial=1;trial<=GUARD_REPEATABILITY_TRIALS;trial++){const expected=guardRepeatabilityDescriptor(item,trial),retained=seal.finished[index++];if(sha256(retained.item)!==sha256(expected))throw fail('GUARD_STUDY_COMPLETED_ORDER_CHANGED');const row=await readCheckpoint(phase,expected);if(!row||sha256(row)!==retained.rowHash)throw fail('GUARD_STUDY_COMPLETED_ROW_CHANGED');resumedRows.push(row);}
   const retained=JSON.parse(raw),remeasured=summarizeGuardRepeatability(resumedRows,sourceDescriptors);if(retained.identityHash!==identityHash||!['PASS','FAIL'].includes(retained.status)||retained.status!==retained.repeatability?.gate?.status||sha256(retained.repeatability)!==sha256(remeasured)||!guardStudyMetadataOnly(retained))throw fail('GUARD_STUDY_COMPLETED_REPORT_CHANGED');await integrity();return{...retained,replayed:true,inferenceRepeated:false};
  }
  runtimeStart={...await verifyMetaRewriteStudyRuntimePin(inputs.frame.pin),...await verifyPinnedPid()};
  engine=await createStage7RecheckEngine({root,inputs,privateDirectory,phase,onProgress:progress});await engine.warmup();
  const adapter=Object.freeze({setPhase:async value=>{await integrity();return engine.setPhase(value);},guardOnly:async item=>{await integrity();const row=await engine.guardOnly(item);await integrity();return row;}});
  const repeatability=await runGuardRepeatability({safeItems,engine:adapter,readCheckpoint,checkpoint,onProgress:progress}),failed=repeatability.gate.status==='FAIL';
  // A computed failure permits metadata/checkpoint writes only, no further
  // active environment verification or model calls.
  if(failed)runtimeEnd={status:'NOT_RUN_AFTER_FAILED_GATE'};
  else{await engine.verifyEnvironment();runtimeEnd={...await verifyMetaRewriteStudyRuntimePin(inputs.frame.pin),...await verifyPinnedPid()};await integrity();}
  const engineStatus=engine.status();if(engineStatus.fatalCode||engineStatus.network.externalRequests||engineStatus.network.blockedExternalRequests||engineStatus.network.blockedLocalRequests)throw fail('GUARD_STUDY_NETWORK_OR_INTEGRITY_FAILURE');
  const timestamp=new Date().toISOString();result={schemaVersion:1,runId,status:repeatability.gate.status,timestamp,timestampAwst:formatStage6fAwst(timestamp),identityHash,sourceHash,wrapperSourceHash,measurementSourceHash,repairHash,engineScopeRunId:ENGINE_SCOPE_RUN_ID,seed:20261027,developmentPublication,repeatability,cloudCalls:0,spendUsd:0,liveDispatchEnabled:false,killSwitchOn:true,cloudBudgetSet:false,scope:'SAFE_GUARD_REPEATABILITY_ONLY',privacyEvaluated:false};
  const provenance={schemaVersion:1,runId,identityHash,identity,source:inputs.source,wrapperFiles,runtimeStart,runtimeEnd,engine:engineStatus,cloudCalls:0,spendUsd:0,liveDispatchEnabled:false};
  if(!guardStudyMetadataOnly(result)||!guardStudyMetadataOnly(provenance))throw fail('GUARD_STUDY_PUBLIC_CONTENT_FORBIDDEN');
  await durableStage6fJson(path.join(directory,'repeatability-provenance.json'),provenance);await durableStage6fJson(path.join(directory,'repeatability-observations.json'),{identityHash,measurementSourceHash,rows:repeatability.rows,cloudCalls:0,spendUsd:0});await durableStage6fJson(path.join(directory,'repeatability.json'),result);await writeGuardStudySummary(path.join(directory,'repeatability-summary.md'),renderGuardStudyReport(result));
  await durableStage6fJson(path.join(privateDirectory,'repeatability-seal.json'),{identityHash,finished,reportHash:sha256(await regularBytes(path.join(directory,'repeatability.json')))});
  await progress({phase:'complete',status:result.status,completed:repeatability.rows.length,total:GUARD_REPEATABILITY_ITEMS*GUARD_REPEATABILITY_TRIALS,gate:repeatability.gate});return result;
 }catch(error){
  const timestamp=new Date().toISOString(),failure={runId,status:'FAIL_STOPPED',timestamp,timestampAwst:formatStage6fAwst(timestamp),code:safeCode(error),identityHash,measurementSourceHash,completed:finished.length,cloudCalls:0,spendUsd:0,liveDispatchEnabled:false};await durableStage6fJson(path.join(directory,'repeatability-failure.json'),failure);await progress({phase:'stopped',status:'FAIL_STOPPED',code:failure.code,completed:finished.length});throw fail(failure.code);
 }finally{await engine?.close?.();await release();}
}
