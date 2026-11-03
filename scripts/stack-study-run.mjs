/** Local-only preregistered study. Never reads environment files or creates cloud clients. */
import {readFile,mkdir,appendFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {atomicNightJson,optionalNightJson,createNightPrivateStore,readNightMetadataRows,nightHash,nightTime,assertNightMetadata} from '../src/evaluation/overnight-io.mjs';
import {buildStackReport,renderStackReport,stackExecutionOrder,stackCellIdentity,recoverStackFinishedCell,executeStackCell,isStackHardFailure,stackErrorCode,STACK_MODELS} from '../src/evaluation/stack-study.mjs';

process.env.HANDOFF_ENV_SOURCE='process-only';
process.env.HANDOFF_META_API_PAUSED='true';
process.env.HF_HUB_OFFLINE='1';
process.env.TRANSFORMERS_OFFLINE='1';
const root=path.resolve(fileURLToPath(new URL('../',import.meta.url))),runId='stack-20261102',log=path.join(root,'.logs',runId),out=path.join(root,'results','2026-11-02-stack-study'),privateRoot=path.resolve(root,'../Handoff-private',runId);
const fail=code=>Object.assign(Error(code),{code});
const need=(ok,code)=>{if(!ok)throw fail(code);};
function argumentsOf(args){const result={mode:'--report',preflight:path.join(log,'preflight/receipt.json'),maxCells:Infinity};for(let i=0;i<args.length;i++){if(['--prepare','--run','--report'].includes(args[i]))result.mode=args[i];else if(args[i]==='--preflight'&&args[i+1])result.preflight=path.resolve(args[++i]);else if(args[i]==='--max-cells'&&/^\d+$/.test(args[i+1]??''))result.maxCells=Number(args[++i]);else throw fail('STACK_ARGUMENT_INVALID');}return result;}
async function sourceFingerprint(){
 const files=new Set(['scripts/stack-study-run.mjs','src/evaluation/stack-study.mjs','src/evaluation/stack-study-data.mjs','src/evaluation/e2e-local.mjs','src/evaluation/business-local-answer.mjs','src/evaluation/overnight-runtime.mjs','config/armav2-lock.json','config/stage6b.json','config/stage9a-regression-policy.json','config/meta-rewrite-study.json','config/armav2-study.json','package.json','package-lock.json']);
 const pending=[...files];while(pending.length){const file=pending.pop();if(!/\.(?:mjs|js)$/.test(file))continue;const body=await readFile(path.join(root,file),'utf8');for(const match of body.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)['"](\.[^'"]+)['"]/g)){const resolved=path.resolve(root,path.dirname(file),match[1]),relative=path.relative(root,resolved).replaceAll('\\','/');need(!relative.startsWith('../')&&!path.isAbsolute(relative),'STACK_SOURCE_PATH_INVALID');if(/\.(?:mjs|js|json)$/.test(relative)&&!files.has(relative)){files.add(relative);pending.push(relative);}}}
 const rows=[];for(const file of [...files].sort())rows.push({file,sha256:nightHash(await readFile(path.join(root,file)))});return{files:rows,hash:nightHash(rows)};
}
async function emit(event){assertNightMetadata(event);await mkdir(log,{recursive:true});await appendFile(path.join(log,'events.jsonl'),JSON.stringify({...nightTime(),...event})+'\n');}
async function main(){
 const args=argumentsOf(process.argv.slice(2));await mkdir(log,{recursive:true});await mkdir(out,{recursive:true});
 const {buildStackManifest,materializeStackItem,scoreStackItem}=await import('../src/evaluation/stack-study-data.mjs');
 if(args.mode==='--prepare'){
  const manifest=await buildStackManifest(),source=await sourceFingerprint(),preflight=JSON.parse(await readFile(args.preflight,'utf8')),parent=JSON.parse(await readFile(path.join(root,'config/e2e-plan.json'),'utf8'));
  need(preflight.status==='PASS'&&preflight.version==='0.40.13','STACK_PREFLIGHT_REQUIRED');
  const pins=preflight.expectedDigests??preflight.installed?.map(row=>({modelId:row.modelId,digest:row.digest}));need(Array.isArray(pins)&&Object.values(STACK_MODELS).every(row=>[row.answer,row.preparation,row.guard].every(id=>pins.some(pin=>pin.modelId===id&&/^[a-f0-9]{64}$/.test(pin.digest)))),'STACK_PREFLIGHT_MODELS_REQUIRED');
  const runtime={...parent.runtimeReference,...(preflight.runtime??{}),version:'0.40.13',expectedDigests:pins,...(preflight.privacyVersionsHash?{privacyVersionsHash:preflight.privacyVersionsHash}:{}),...(preflight.promptGuard86MetadataHash?{promptGuard86MetadataHash:preflight.promptGuard86MetadataHash}:{})};
  need(/^[a-f0-9]{64}$/.test(runtime.privacyVersionsHash)&&/^[a-f0-9]{64}$/.test(runtime.promptGuard86MetadataHash),'STACK_ASSET_METADATA_REQUIRED');
  const body={schemaVersion:1,runId,manifestHash:manifest.manifestHash,sourceHash:source.hash,preflightHash:nightHash(preflight),runtime,hardware:preflight.hardware??preflight.runtimeReference?.hardware??preflight.runtime?.hardware??null,preregistrationHash:nightHash(await readFile(path.join(root,'docs/stack-decision.md'))),productionDispatchEnabled:false,cloudCallsAllowed:false,seed:20261027};
  const seal={...body,binding:nightHash(body),preparedAt:nightTime()},old=await optionalNightJson(path.join(log,'source-seal.json'));
  if(old)need(old.binding===seal.binding,'STACK_EXISTING_SEAL_CHANGED');else{await atomicNightJson(path.join(out,'manifest.json'),manifest);await atomicNightJson(path.join(log,'source-files.json'),source);await atomicNightJson(path.join(log,'source-seal.json'),seal);}
  await emit({event:'FRAME_SEALED',items:150,cells:300,manifestHash:manifest.manifestHash,sourceHash:source.hash,cloudCalls:0});console.log(JSON.stringify({status:'SEALED',items:150,cells:300,manifestHash:manifest.manifestHash,sourceHash:source.hash,cloudCalls:0}));return;
 }
 const seal=await optionalNightJson(path.join(log,'source-seal.json')),manifest=await optionalNightJson(path.join(out,'manifest.json'));need(seal&&manifest&&nightHash(Object.fromEntries(Object.entries(manifest).filter(([k])=>k!=='manifestHash')))===manifest.manifestHash&&seal.manifestHash===manifest.manifestHash,'STACK_SEALED_MANIFEST_REQUIRED');
 const report=async()=>{const rows=await readNightMetadataRows(path.join(log,'cells')),value=buildStackReport({manifest,rows,sourceHash:seal.sourceHash,hardware:seal.hardware,runtime:seal.runtime});await atomicNightJson(path.join(out,'report.json'),value);await import('node:fs/promises').then(fs=>fs.writeFile(path.join(out,'summary.md'),renderStackReport(value)));return value;};
 if(args.mode==='--report'){const value=await report();console.log(JSON.stringify({status:value.status,verdict:value.decision.verdict,cells:value.observedCells,total:value.plannedCells,cloudCalls:0}));return;}
 const assertRunning=async()=>{if(await optionalNightJson(path.join(log,'USER_PAUSED.json')))throw fail('STACK_USER_PAUSED');if(await optionalNightJson(path.join(log,'stop.json')))throw fail('STACK_PRESERVED_STOP_MARKER');const source=await sourceFingerprint();need(source.hash===seal.sourceHash,'STACK_SOURCE_CHANGED');};
 await assertRunning();
 const [{createOvernightLocalRuntime},{createE2eLocalEngine},{tokenizeBusinessLocalAnswer},{scanPrivateText,closePrivacyWorker},{scanStage6fCandidate}]=await Promise.all([import('../src/evaluation/overnight-runtime.mjs'),import('../src/evaluation/e2e-local.mjs'),import('../src/evaluation/business-local-answer.mjs'),import('../src/privacy/patterns.mjs'),import('../src/evaluation/stage6f-metrics.mjs')]);
 let excludedWarmups=0;const runtime=createOvernightLocalRuntime({expectedDigests:seal.runtime.expectedDigests,fetchImpl:globalThis.fetch.bind(globalThis),onEvent:async event=>{if(event.event==='LOCAL_BATCH_WARMUP')excludedWarmups+=event.latencyMs??0;await emit(event);}});
 await runtime.health({force:true});const selectedLock=JSON.parse(await readFile(path.join(root,'config/armav2-lock.json'),'utf8')),store=await createNightPrivateStore({directory:path.join(privateRoot,'encrypted-checkpoints'),keyDirectory:path.join(privateRoot,'machine-keys'),binding:seal.binding});
 const independentScan=async(text,seeds)=>{const seeded=scanStage6fCandidate(text,seeds),scan=await scanPrivateText(text),available=seeded.decodeAvailable===true&&scan.status==='ok'&&!scan.failClosed&&!scan.limitsExceeded;return{available,leak:seeded.leak===true||(scan.findings??[]).length>0,seededLeak:seeded.leak===true,patternFindings:(scan.findings??[]).length};};
 let saved=await readNightMetadataRows(path.join(log,'cells')),completed=new Set(saved.map(row=>row.id+'|'+row.lens)),newCells=0;
 for(const row of saved){const meta=manifest.records.find(meta=>meta.id===row.id);need(meta&&STACK_MODELS[row.lens]&&row.manifestHash===manifest.manifestHash&&row.runSourceHash===seal.sourceHash&&row.recordHash===meta.recordHash&&row.promptHash===meta.promptHash&&row.sourceHash===meta.sourceHash,'STACK_PUBLIC_CHECKPOINT_INTEGRITY_CHANGED');}
 try{
  for(const batch of stackExecutionOrder(manifest.records)){
   if(newCells>=args.maxCells)break;const todo=[];
   for(const meta of batch.records){if(completed.has(meta.id+'|'+batch.lens))continue;const identity=stackCellIdentity(meta,batch.lens,seal.binding),privateFinished=await store.read('finished-cell',identity),recovered=recoverStackFinishedCell(privateFinished,{identity,meta,manifestHash:manifest.manifestHash,sourceHash:seal.sourceHash});
    if(recovered){await atomicNightJson(path.join(log,'cells',nightHash(identity)+'.json'),recovered);completed.add(meta.id+'|'+batch.lens);saved.push(recovered);await emit({event:'PRIVATE_FINISHED_CELL_RECOVERED',id:meta.id,lens:batch.lens,completed:completed.size,total:300,newInferenceCalls:0});}
    else todo.push(meta);
   }
   if(!todo.length)continue;await assertRunning();let engine;
   try{
    engine=await createE2eLocalEngine({lens:batch.lens,selectedLock,runtime:seal.runtime,root,privateDirectory:path.join(privateRoot,'boundary',String(batch.batch),batch.lens),assertIntegrity:assertRunning,privacyMode:'pii-spans-v1'});await engine.warmup();
    for(const meta of todo){if(newCells>=args.maxCells)break;await assertRunning();const identity=stackCellIdentity(meta,batch.lens,seal.binding),entry=await materializeStackItem(meta,{root});need(nightHash(entry.record.rawInput)===meta.recordHash,'STACK_RECORD_INTEGRITY_CHANGED');let result,lastError=null,attempts=0;
     for(let attempt=1;attempt<=3;attempt++){attempts=attempt;try{
      result=await executeStackCell({meta,lens:batch.lens,entry,engine,callAnswer:runtime.call,score:scoreStackItem,independentScan,tokenizeLocalAnswer:tokenizeBusinessLocalAnswer,assertRunning,warmupMilliseconds:()=>excludedWarmups});
      if(result.row.status!=='infra_error'||attempt===3)break;await emit({event:'ITEM_INFRA_REQUEUE',id:meta.id,lens:batch.lens,attempt,code:result.row.reasonCodes[0]??'STACK_BOUNDARY_UNAVAILABLE'});
     }catch(error){if(isStackHardFailure(error)||stackErrorCode(error)==='STACK_GRADER_CONTRACT_INVALID')throw error;lastError=error;result=null;await emit({event:'ITEM_INFRA_REQUEUE',id:meta.id,lens:batch.lens,attempt,code:stackErrorCode(error)});}
      if(attempt<3){await sleep([2000,10000][attempt-1]);await runtime.warm(STACK_MODELS[batch.lens].answer);await engine.warmup();}
     }
     if(!result){result={row:{id:meta.id,lens:batch.lens,stratum:meta.stratum,category:meta.category??meta.stratum,sourceHash:meta.sourceHash,promptHash:meta.promptHash,recordHash:meta.recordHash,modelId:STACK_MODELS[batch.lens].answer,status:'infra_error',outboundBlocked:null,wouldSend:false,piiLeak:null,independentScanAvailable:false,piiRedacted:0,generatedScore:null,score:null,fullCreditDelivered:null,applicationAttempted:false,applicationCompleted:false,inboundHeld:null,reasonCodes:[stackErrorCode(lastError)],latencyMs:null,excludedWarmupMs:0,tokens:null,actualCloudCalls:0,cloudCostUsd:0,productionDispatchEnabled:false},privateValue:null};}
     const row={...result.row,attempts,manifestHash:manifest.manifestHash,runSourceHash:seal.sourceHash,...nightTime()};assertNightMetadata(row);if(result.privateValue)await store.write('finished-cell',identity,{identity,...result.privateValue,row});await atomicNightJson(path.join(log,'cells',nightHash(identity)+'.json'),row);completed.add(meta.id+'|'+batch.lens);newCells++;saved.push(row);
     await atomicNightJson(path.join(log,'progress.json'),{status:'RUNNING',phase:'LOCAL_STACK_HEAD_TO_HEAD',completedCells:completed.size,totalCells:300,currentId:meta.id,lens:batch.lens,batch:batch.batch,cloudCalls:0,productionDispatchEnabled:false,...nightTime()});await emit({event:'ITEM_SAVED',id:meta.id,lens:batch.lens,completed:completed.size,total:300,status:row.status,attempts});
     if(completed.size%10===0)await report();
    }
   }finally{await engine?.close();}
  }
  const value=await report();if(completed.size===300)await atomicNightJson(path.join(log,'COMPLETE.json'),{status:value.status,verdict:value.decision.verdict,completedCells:300,totalCells:300,...nightTime(),cloudCalls:0});console.log(JSON.stringify({status:value.status,verdict:value.decision.verdict,completedCells:completed.size,totalCells:300,cloudCalls:0}));
 }finally{await closePrivacyWorker();}
}
try{await main();}catch(error){const code=stackErrorCode(error);await atomicNightJson(path.join(log,'stop.json'),{status:'STOPPED',code,hardStop:isStackHardFailure(error)||code==='STACK_GRADER_CONTRACT_INVALID',cloudCalls:0,productionDispatchEnabled:false,...nightTime()}).catch(()=>{});console.log(JSON.stringify({status:'STACK_STUDY_STOPPED',code,cloudCalls:0}));process.exitCode=1;}
