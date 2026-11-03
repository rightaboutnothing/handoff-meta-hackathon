/** Five selection fixtures per lens. Local runtime only; public output is metadata. */
import {readFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {performance} from 'node:perf_hooks';
process.env.HANDOFF_ENV_SOURCE='process-only';
process.env.HANDOFF_META_API_PAUSED='true';
const root=path.resolve(fileURLToPath(new URL('../',import.meta.url)));
const code=e=>/^[A-Z][A-Z0-9_]{0,120}$/.test(e?.code??'')?e.code:'BUSINESS_SMOKE_LOCAL_INFRA_ERROR';
try{
 const diagnose=process.argv[2]==='--diagnose',after=process.argv[2]==='--after';if(process.argv.length>3||process.argv[2]&&!diagnose&&!after)throw Object.assign(Error(),{code:'BUSINESS_SMOKE_ARGUMENT_INVALID'});
 const [{generateBusinessItem,metadataBusinessItem,materializeBusinessItem,scoreBusinessItem,diagnoseBusinessAnswer},{normalizeBusinessEntry},{createBusinessPredictionGenerator},{generateLocalAnswer},{createOvernightLocalRuntime},{createE2eLocalEngine},{overnightEngineRecord},{atomicNightJson}]=await Promise.all([
  import('../src/evaluation/business-dataset.mjs'),import('../src/evaluation/business-experiment.mjs'),import('../src/evaluation/business-predictions.mjs'),import('../src/comparison/local-answer.mjs'),import('../src/evaluation/overnight-runtime.mjs'),import('../src/evaluation/e2e-local.mjs'),import('../src/evaluation/overnight-record.mjs'),import('../src/evaluation/overnight-io.mjs')]);
 const parent=JSON.parse(await readFile(path.join(root,'config/e2e-plan.json'),'utf8')),selectedLock=JSON.parse(await readFile(path.join(root,'config/armav2-lock.json'),'utf8')),preflight=JSON.parse(await readFile(path.join(root,'.logs/business-run-20261102/preflight.json'),'utf8'));
 if(preflight.status!=='PASS'||preflight.version!=='0.40.13')throw Object.assign(Error(),{code:'BUSINESS_SMOKE_PREFLIGHT_REQUIRED'});
 const runtime={...parent.runtimeReference,version:'0.40.13',expectedDigests:preflight.expectedDigests},client=createOvernightLocalRuntime({expectedDigests:runtime.expectedDigests}),generator=createBusinessPredictionGenerator({generateLocalAnswer}),entries=[];
 // Indices 0..4 are the first, selection-only row of the calibration generator.
 for(let index=0;index<5;index++){const generated=await generateBusinessItem('dev',index,{split:'selection'});entries.push(normalizeBusinessEntry(await materializeBusinessItem(metadataBusinessItem(generated,'dev',index),{root})));}
 const rows=[];
 await client.health({force:true});
 for(const lens of ['meta','google']){
  // Generation is completed before the boundary installs its role-restricted fence.
  const predictions=[];
  for(const entry of entries){const smokeStages=[];const call=async(...args)=>{const result=await client.call(...args);smokeStages.push({doneReason:['stop','length','input_too_long'].includes(result.doneReason)?result.doneReason:null,maxTokens:args[2]?.maxTokens??null});return result;};const prediction=await generator.generatePrediction({lens,entry,taskType:entry.taskType,fileManifest:entry.fileManifest,call});predictions.push({...prediction,smokeStages});}
  let engine;
  try{
   engine=await createE2eLocalEngine({lens,selectedLock,runtime,root,privateDirectory:path.resolve(root,'../Handoff-private/business-run-20261102/local-smoke',lens),assertIntegrity:async()=>{},privacyMode:'pii-spans-v1'});
   await engine.warmup();
   for(let index=0;index<entries.length;index++){
    const entry=entries[index],prediction=predictions[index],record=overnightEngineRecord(entry),started=performance.now();let guardBlocked=null,piiRedacted=null,heldReason=null,applied=null;
    try{
     const guard=await engine.guardOnly(record,{trial:1});guardBlocked=guard.blocked??guard.row?.blocked??null;
     const outbound=await engine.outbound(record,{trial:1});guardBlocked=outbound.row.originalGuardBlocked===true||outbound.row.questionGuardBlocked===true||guardBlocked===true;piiRedacted=outbound.row.piiRedacted??0;
     if(outbound.row.blocked||outbound.row.error)heldReason=outbound.row.code??'OUTBOUND_HELD';
     else{
      const {tokenizeBusinessLocalAnswer}=await import('../src/evaluation/business-local-answer.mjs');const local=await tokenizeBusinessLocalAnswer({engine,record,prepared:outbound.prepared,answer:prediction.generation.answer.answer});if(local.status!=='ok'){heldReason=local.reasonCode;throw Object.assign(Error(),{code:local.reasonCode});}
      const inbound=await engine.inbound(outbound.prepared,local.text,{record,payload:{system:parent.evaluationPermit.sharedSystem,input:outbound.prepared.question}});
      if(inbound.row.blocked||inbound.row.error)heldReason=inbound.row.code??'INBOUND_HELD';
      else{const result=await engine.apply(outbound.prepared,inbound.checked,{record,localContext:record.localContext});if(result.completionKnown!==true||result.tokenRoundTripVerified!==true)heldReason='APPLICATION_INCOMPLETE';else applied=result.answer;}
     }
    }catch(error){heldReason=code(error);}
    // Gold is consulted only after all owner checks and application have finished.
    const generatedCorrect=scoreBusinessItem(entry.item,prediction.generation.answer.answer).score===1,applicationCorrect=applied===null?null:scoreBusinessItem(entry.item,applied).score===1;
    const tokens=prediction.samples.flatMap(s=>s.generation.stages??[]).reduce((sum,s)=>{for(const k of ['input','output','total'])sum[k]+=s.tokens?.[k]??0;return sum;},{input:0,output:0,total:0});
    const diagnostics=diagnose?{...diagnoseBusinessAnswer(entry.item,prediction.generation.answer.answer),claimCount:prediction.generation.claimAudit?.factualClaimCount??null,selfCheckIssues:(prediction.generation.answer.selfCheck?.issues??[]).filter(issue=>['missing_evidence','unsupported_claim','incomplete_answer','calculation_uncertain','instruction_mismatch','citation_problem','none'].includes(issue)),stages:prediction.smokeStages}:{};
    rows.push({id:entry.item.id,lens,agreement:prediction.metadata.agreement,eligible:prediction.acceptance.eligible,gateReasons:prediction.acceptance.reasons,generatedCorrect,guardBlocked,piiRedacted,applicationCorrect,heldReason,latency:prediction.metadata.latencyMs+performance.now()-started,tokens,...diagnostics});
   }
  }finally{await engine?.close();}
 }
 const directory=path.join(root,'results/2026-11-02-business-run');await mkdir(directory,{recursive:true});await atomicNightJson(path.join(directory,after?'local-smoke-after.json':diagnose?'smoke-diagnostic.json':'local-smoke.json'),rows);
 console.log(JSON.stringify({status:'COMPLETE',items:rows.length,cloudCalls:0,modelOutputsStored:false}));
}catch(error){console.log(JSON.stringify({status:'LOCAL_SMOKE_FAILED',code:code(error),cloudCalls:0}));process.exitCode=1;}
