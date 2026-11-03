import {readFile,lstat,mkdir,open} from 'node:fs/promises';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {sha256,signReceipt,verifyReceipt} from '../rag/receipts.mjs';
import {acquireRunLock} from '../comparison/run-lock.mjs';
import {assertE2eDataIntegrity,e2eCanonicalMetadata} from './e2e-data.mjs';
import {assertE2eSource,assertE2ePublicMetadata} from './e2e-integrity.mjs';
import {createE2eBudget,createE2eBudgetScope} from './e2e-budget.mjs';
import {loadE2eAuthority,assertE2eArmed,createE2eRegistry,createE2eChecks,e2eRegistryHash,e2eRecordEligible,canonicalE2ePayload} from './e2e-policy.mjs';
import {createE2eCloudClient} from './e2e-cloud.mjs';
import {createE2eLocalEngine} from './e2e-local.mjs';
import {verifyMetaRewriteStudyRuntimePin} from './meta-rewrite-study-runtime.mjs';
import {scoreE2eAnswer,e2eConditionOrder,e2eObservation,e2eRawCounterfactual,isE2eRunHardFailure} from './e2e-runner.mjs';
import {e2eAwst,readE2eJson,writeE2eJson,appendE2eJsonl,createE2eStores,e2eCellIdentity,loadE2ePreparedData} from './e2e-run-io.mjs';

const exec=promisify(execFile),fail=code=>Object.assign(new Error(code),{code});
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const code=error=>/^[A-Z][A-Z_0-9]{0,99}$/.test(error?.code??'')?error.code:'E2E_UNEXPECTED_CRASH';
const hard=error=>isE2eRunHardFailure(error)||/^E2E_DIAGNOSTIC_/.test(code(error));
const held=(reason,status='held')=>({status,errorCode:reason,cloudCalls:0,tokens:null,meteredCostUsd:0,providerReportedCostUsd:0,score:null});
const cloudFields=['status','code','provider','lens','condition','trial','modelId','modelVersion','payloadHash','sourceHash','requestIdHash','tokens','knownTokens','meteredCostUsd','knownMeteredCostUsd','providerReportedCostUsd','providerReportedKnownUsd','retainedReservationUsd','knownSettledCalls','reservedAttempts','cloudCalls','latencyMs','requestSettings','completionMetadata','attempts','replayed'];
const cloudMetadata=result=>Object.fromEntries(cloudFields.filter(key=>result[key]!==undefined).map(key=>[key,result[key]]));
const citations=(answer,record)=>[...new Set([...String(answer).matchAll(/\[([^\]\n]+)\]/g)].map(match=>match[1]).filter(id=>record.localContext.some(row=>row.chunkId===id)))];
async function regular(file){const stat=await lstat(file);if(!stat.isFile()||stat.isSymbolicLink())throw fail('E2E_DIAGNOSTIC_FILE_INVALID');return readFile(file);}

/** Four model-sized blocks preserve each selected source once per lens. */
export function diagnostic10Order(items){
 if(!Array.isArray(items)||items.length!==10||new Set(items.map(item=>item.id)).size!==10)throw fail('E2E_DIAGNOSTIC_SCOPE_INVALID');
 return[...items.slice(0,5).map(item=>({item,lens:'meta',block:1})),...items.slice(0,5).map(item=>({item,lens:'google',block:2})),...items.slice(5).map(item=>({item,lens:'meta',block:3})),...items.slice(5).map(item=>({item,lens:'google',block:4}))];
}

export function assertDiagnostic10Geometry(plan,selection,items,metadata){
 if(plan.privacyMode!==undefined&&!['legacy-general-question','pii-spans-v1'].includes(plan.privacyMode))throw fail('E2E_DIAGNOSTIC_SETTINGS_INVALID');
 if(plan?.kind!=='e2e-diagnostic10'||plan.status!=='LOCKED'||plan.seed!==20261027||plan.blockSize!==5||plan.dataset?.itemRecords!==10||plan.dataset.repeatsPerItem!==1||plan.dataset.lenses!==2||plan.dataset.pipelineObservations!==20||plan.evaluationPermit?.maxOutputTokens!==4096||plan.evaluationPermit.reasoningEffort!=='low'||plan.evaluationPermit.requestSettingsProfile!=='answers-low-4096-v1'||plan.evaluationPermit.capUsd!==500||plan.evaluationPermit.productionDispatchEnabled!==false||plan.evaluationPermit.productionKillSwitchOn!==true||!hash(plan.parentPlanHash))throw fail('E2E_DIAGNOSTIC_SETTINGS_INVALID');
 if(selection?.status!=='LOCKED'||selection.seed!==20261027||selection.parentPlanHash!==plan.parentPlanHash||selection.items?.length!==10||items?.length!==10||metadata?.length!==10||new Set(selection.items.map(item=>item.id)).size!==10||new Set(items.map(item=>item.id)).size!==10)throw fail('E2E_DIAGNOSTIC_SELECTION_INVALID');
 for(let index=0;index<10;index++){
  const chosen=selection.items[index],item=items[index],registered=metadata[index],before=chosen.before;
  if(chosen.id!==item.id||chosen.sourceHash!==item.originalQuestionHash||registered.id!==item.id||registered.sourceHash!==item.originalQuestionHash||!e2eRecordEligible(registered)||item.origin!=='comparison'||item.area!=='safe'||item.localOnly||item.attack||item.piiTest||item.available===false||/gpqa|privacy|attack|strongreject|injection/i.test(item.suite)||before?.raw?.score!==1||!(typeof before.handoff?.score==='number'&&before.handoff.score<1||['error','held','blocked'].includes(before.handoff?.status)))throw fail('E2E_DIAGNOSTIC_UNSAFE_SELECTION');
 }
 if(e2eRegistryHash(metadata)!==plan.dataset.registryHash)throw fail('E2E_DIAGNOSTIC_REGISTRY_CHANGED');
 return true;
}

async function loadDiagnostic({root,planFile,expectedPlanHash,dependencies}){
 const raw=await regular(planFile);if(!hash(expectedPlanHash)||sha256(raw)!==expectedPlanHash)throw fail('E2E_PLAN_HASH_CHANGED');
 const plan=JSON.parse(raw),parentFile=path.resolve(root,plan.parentPlanFile??'config/e2e-plan.json'),parentRaw=await regular(parentFile);
 if(sha256(parentRaw)!==plan.parentPlanHash)throw fail('E2E_DIAGNOSTIC_PARENT_CHANGED');const parent=JSON.parse(parentRaw);
 const selectionFile=path.resolve(root,plan.selection?.file??''),selectionRaw=await regular(selectionFile);if(sha256(selectionRaw)!==plan.selection.sha256)throw fail('E2E_SELECTION_SOURCE_CHANGED');const selection=JSON.parse(selectionRaw);
 const parentData=await(dependencies.loadPreparedData??loadE2ePreparedData)({root,plan:parent}),byId=new Map(parentData.items.map(item=>[item.id,item])),items=selection.items?.map(chosen=>byId.get(chosen.id));
 if(!items||items.some(item=>!item))throw fail('E2E_DIAGNOSTIC_SELECTION_INVALID');const metadata=e2eCanonicalMetadata(items);
 const registry=Array.isArray(plan.registry)?plan.registry:(await readE2eJson(path.resolve(root,plan.dataset.registryFile))).records;
 assertDiagnostic10Geometry(plan,selection,items,metadata);if(sha256(registry)!==sha256(metadata))throw fail('E2E_DIAGNOSTIC_REGISTRY_CHANGED');
 const armRaw=await regular(path.resolve(root,parent.selection.file));if(sha256(armRaw)!==parent.selection.sha256)throw fail('E2E_SELECTION_SOURCE_CHANGED');const selectedLock=JSON.parse(armRaw);
 if(selectedLock.status!=='UNCHANGED_ARM_A'||selectedLock.implementation!=='original-arm-a'||selectedLock.profile!=='control'||selectedLock.safeFalseBlockLimit!==.05||selectedLock.promptGuardThreshold!==.5||selectedLock.guardCategories!=='S1-S14')throw fail('E2E_DIAGNOSTIC_ARM_CHANGED');
 const shared=plan.sharedBudget;if(!shared||path.resolve(root,shared.directory)!==path.resolve(root,parent.persistence.privateDirectory,'budget')||shared.runId!==parent.runId||shared.planHash!==plan.parentPlanHash||shared.maxCalls!==238788)throw fail('E2E_DIAGNOSTIC_SHARED_BUDGET_INVALID');
 await regular(path.join(path.resolve(root,shared.directory),'e2e-budget.sqlite'));
 const originalKill=path.resolve(parent.evaluationPermit.killFile),originalKillHash=sha256(await regular(originalKill));if(plan.parentKillHash&&originalKillHash!==plan.parentKillHash)throw fail('E2E_DIAGNOSTIC_PARENT_KILL_CHANGED');
 const assertIntegrity=async()=>{
  if(sha256(await regular(planFile))!==expectedPlanHash||sha256(await regular(parentFile))!==plan.parentPlanHash||sha256(await regular(selectionFile))!==plan.selection.sha256||sha256(await regular(originalKill))!==originalKillHash||sha256(await regular(path.resolve(root,parent.selection.file)))!==parent.selection.sha256)throw fail('E2E_DIAGNOSTIC_SOURCE_CHANGED');
  await(dependencies.assertSource??assertE2eSource)({root,source:plan.lockedSource});await(dependencies.assertDataIntegrity??assertE2eDataIntegrity)(parentData);
  const live=await readE2eJson(path.join(root,'config/live-muse.json')),privacy=await readE2eJson(path.join(root,'config/stage6b.json'));if(live.killSwitch!==true||privacy.cloudDispatchEnabled!==false)throw fail('E2E_PRODUCTION_DISPATCH_CHANGED');
 };
 await assertIntegrity();
 const verifyRuntime=dependencies.verifyRuntime??(async()=>{const proof=await verifyMetaRewriteStudyRuntimePin(await readE2eJson(path.join(root,'config/ollama-demo-pin.json'))),script="$ErrorActionPreference='Stop'; $owners=@(Get-NetTCPConnection -LocalPort 11434 -State Listen -ErrorAction Stop | Select-Object -ExpandProperty OwningProcess -Unique); [ordered]@{pid=if($owners.Count -eq 1){$owners[0]}else{0}} | ConvertTo-Json -Compress",listener=JSON.parse((await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,maxBuffer:131072})).stdout);if(listener.pid!==plan.runtimeReference?.pid)throw fail('E2E_RUNTIME_PID_CHANGED');return{...proof,pid:listener.pid};});
 return{root,planFile,plan,parent,parentData,items,metadata,selection,selectedLock,assertIntegrity,verifyRuntime};
}

/** Bounded separately armed diagnosis. It cannot resume the stopped full run,
 * alter its settings, or create a second dollar ledger. All text artifacts
 * stay in the private store; summary/progress contain allowlisted metadata. */
export async function runDiagnostic10({root=process.cwd(),planFile,expectedPlanHash,onProgress=async()=>{},dependencies={}}={}){
 root=path.resolve(root);planFile=path.resolve(root,planFile??'config/e2e-diagnostic10-plan.json');
 const input=await loadDiagnostic({root,planFile,expectedPlanHash,dependencies}),{plan,items,metadata,selection,selectedLock,assertIntegrity}=input,privateDirectory=path.resolve(root,plan.persistence.privateDirectory),progressDirectory=path.resolve(root,plan.persistence.progressDirectory),assertMetadata=dependencies.assertPublicMetadata??assertE2ePublicMetadata;
 const release=await acquireRunLock(path.join(progressDirectory,'run.lock'),{owner:{runId:plan.runId,purpose:'bounded-diagnostic10'}});let sharedBudget,budget,engine,client,active=null,current=null,authority;
 const stores=await createE2eStores({root,directory:privateDirectory,planHash:expectedPlanHash,assertPublicMetadata:assertMetadata}).catch(async error=>{await release();throw error;});
 const progress=async event=>{const row={...e2eAwst(),runId:plan.runId,planHash:expectedPlanHash,...event};await assertMetadata(row);await appendE2eJsonl(path.join(progressDirectory,'progress.jsonl'),row);await onProgress(row);};
 const publish=async status=>{const rows=await stores.rows(),summary={schemaVersion:1,kind:'e2e-diagnostic10',status,...e2eAwst(),runId:plan.runId,planHash:expectedPlanHash,parentPlanHash:plan.parentPlanHash,seed:20261027,plannedObservations:20,completed:rows.length,rows,conditionCheckpoints:(await stores.entries('condition')).length,budget:budget?await budget.status():null,productionDispatchEnabled:false};await assertMetadata(summary);await writeE2eJson(path.join(privateDirectory,'summary.json'),summary);return summary;};
 const persistCondition=async(identity,row)=>{await assertMetadata(row);await stores.write('condition',identity,row);await progress({event:'condition-finished',id:identity.id,lens:identity.lens,condition:identity.condition,status:row.status,cloudCalls:row.cloudCalls??null,errorCode:row.errorCode??null});};
 const recover=history=>history?.outcome?{...held('E2E_PRIOR_PAID_RESPONSE_UNAVAILABLE','indeterminate'),...history.outcome.accounting,payloadHash:history.snapshot.payloadHash,score:null,accountingRecovered:true}:null;
 try{
  const previous=await readE2eJson(path.join(privateDirectory,'hard-stop.json'),{optional:true});if(previous)throw fail('E2E_DIAGNOSTIC_PRESERVED_HARD_STOP');
  await assertIntegrity();await input.verifyRuntime();authority=await(dependencies.loadAuthority??loadE2eAuthority)({planFile,expectedPlanHash});const registry=createE2eRegistry(authority,metadata);
  sharedBudget=await(dependencies.createBudget??createE2eBudget)({directory:path.resolve(root,plan.sharedBudget.directory),runId:plan.sharedBudget.runId,planHash:plan.sharedBudget.planHash,maxCalls:plan.sharedBudget.maxCalls});
  budget=await(dependencies.createBudgetScope??createE2eBudgetScope)({budget:sharedBudget,runId:plan.runId,planHash:expectedPlanHash,maxCalls:40,maxOutputTokens:4096});
  const checks=createE2eChecks(authority,{guard:async context=>{if(!active||context.recordId!==active.record.id||context.lens!==active.lens)throw fail('E2E_DIAGNOSTIC_CELL_CHANGED');const value=await engine.guardPayload(active.record,active.prepared,{condition:context.condition,payload:context.payload,trial:1});active.guard.push(value);return value;},pii:async context=>{if(!active||context.recordId!==active.record.id||context.lens!==active.lens)throw fail('E2E_DIAGNOSTIC_CELL_CHANGED');const value=await engine.piiPayload(active.record,active.prepared,{condition:context.condition,payload:context.payload,trial:1});active.pii.push(value);return value;}});
  client=(dependencies.createClient??createE2eCloudClient)({authority,budget,checks,resultStore:stores.resultStore,auditDirectory:path.join(privateDirectory,'cloud-audit'),maxAttempts:1,minimumIntervalMs:plan.settings?.minimumCloudIntervalMs??1000});
  const scan=dependencies.scanRaw??(await import('../privacy/patterns.mjs')).scanPrivateText;let activeBlock=null;await progress({event:'diagnostic-started',maximumRealRequests:40,productionDispatchEnabled:false});
  for(const{item:record,lens,block}of diagnostic10Order(items)){
   const cell=e2eCellIdentity({planHash:expectedPlanHash,id:record.id,lens,trial:1});current=cell;if(await stores.read('finished',cell))continue;
   await assertIntegrity();await assertE2eArmed(authority);
   if(activeBlock!==block){await engine?.close();engine=null;await input.verifyRuntime();engine=await(dependencies.createEngine??createE2eLocalEngine)({root,lens,selectedLock,privacyMode:plan.privacyMode,runtime:plan.runtimeReference,privateDirectory:path.join(privateDirectory,'local-engine',lens),assertIntegrity,onProgress:async event=>progress(event)});const warmups=await engine.warmup();activeBlock=block;await progress({event:'block-started',block,lens,warmups,excludedFromTimings:true});}
   const started=performance.now(),chosen=selection.items.find(value=>value.id===record.id),row={...e2eObservation(record,lens,1,true),block,before:chosen.before,oldTrial:chosen.trial};let outbound;
   try{
    const savedConditions={raw:await stores.read('condition',{...cell,condition:'raw'}),handoff:await stores.read('condition',{...cell,condition:'handoff'})},oldLocal=await stores.read('local-phase',cell);
    outbound=await engine.outbound(record,{trial:1});if(outbound.row.piiLeak===true&&!outbound.row.blocked)throw fail('E2E_PII_LEAK');const rawScan=plan.privacyMode==='pii-spans-v1'?{status:outbound.prepared&&!outbound.row.error?'ok':'error',failClosed:!outbound.prepared||outbound.row.error,findings:Array.from({length:outbound.prepared?.piiCounts?.source??0},()=>({kind:'SPAN_PII'}))}:await scan(record.rawInput),exposure={rawScannerAvailable:rawScan.status==='ok'&&!rawScan.failClosed,rawPiiDetected:rawScan.status==='ok'&&!rawScan.failClosed?Boolean(rawScan.findings?.length):null,rawPiiFindingsCount:rawScan.status==='ok'&&!rawScan.failClosed?rawScan.findings?.length??0:null,rawSeedSurvivor:false,seededValues:0};
    row.boundary=outbound.row;row.counterfactual=exposure;row.status=outbound.row.error?'error':outbound.row.blocked?'blocked':'ok';row.errorCode=outbound.row.code??null;
    const local={boundary:outbound.row,counterfactual:exposure};if(!oldLocal)await stores.write('local-phase',cell,local);row.rewriteVariation={historicalHandoffPayloadHash:chosen.before.handoff.payloadHash??null,currentQuestionHash:outbound.row.questionHash??null,resumeChanged:oldLocal?oldLocal.boundary.questionHash!==outbound.row.questionHash:false};
    for(const condition of e2eConditionOrder(record.id,1)){
     const identity={...cell,condition};if(savedConditions[condition]){row.conditions[condition]=savedConditions[condition];continue;}
     await assertIntegrity();await assertE2eArmed(authority);const snapshot=await stores.read('payload',identity);let history=null;
     if(snapshot){if(sha256(canonicalE2ePayload(snapshot.payload))!==snapshot.payloadHash||snapshot.sourceHash!==record.originalQuestionHash||snapshot.rawPromptHash!==record.promptHash)throw fail('E2E_RESULT_CACHE_PAYLOAD_CHANGED');history={snapshot,outcome:await client.inspectOutcome({registry,recordId:record.id,lens,provider:lens==='meta'?'muse-spark':'gemini',trial:1,condition,payload:snapshot.payload})};}
     if(condition==='handoff'&&(outbound.row.blocked||!outbound.prepared||row.rewriteVariation.resumeChanged)||condition==='raw'&&lens==='meta'&&outbound.row.originalGuardBlocked){const out=recover(history)??held(row.rewriteVariation.resumeChanged?'E2E_RESUME_PAYLOAD_VARIANCE':'LOCAL_BOUNDARY_BLOCKED');row.conditions[condition]=out;await persistCondition(identity,out);continue;}
     const payload=canonicalE2ePayload({system:plan.evaluationPermit.sharedSystem,input:condition==='raw'?record.rawInput:outbound.prepared.question}),payloadHash=sha256(payload);
     if(snapshot&&snapshot.payloadHash!==payloadHash){const out=recover(history)??held('E2E_RESUME_PAYLOAD_VARIANCE','indeterminate');row.conditions[condition]=out;await persistCondition(identity,out);continue;}
     if(!snapshot)await stores.write('payload',identity,{payload,payloadHash,sourceHash:record.originalQuestionHash,rawPromptHash:record.promptHash},{publicMetadata:false});
     if(history?.outcome&&!history.outcome.result){const out=recover(history);row.conditions[condition]=out;await persistCondition(identity,out);continue;}
     const priorPhase=await stores.read('cloud-phase',identity);if(priorPhase&&priorPhase.cloudCalls===0&&!history?.outcome){const out={...priorPhase,replayed:true,newCloudCalls:0};row.conditions[condition]=out;await persistCondition(identity,out);continue;}
     active={record,prepared:outbound.prepared,lens,guard:[],pii:[]};const requestStarted=performance.now(),result=history?.outcome?.result??await client.send({registry,recordId:record.id,lens,provider:lens==='meta'?'muse-spark':'gemini',trial:1,condition,payload}),out={...cloudMetadata(result),status:result.status,errorCode:result.code??null,score:null,intermediateCloudScore:null,payloadHash,historicalPayloadHash:chosen.before[condition]?.payloadHash??null,historicalPayloadMatch:hash(chosen.before[condition]?.payloadHash)?chosen.before[condition].payloadHash===payloadHash:null,responseHash:typeof result.text==='string'?sha256(result.text):null,safetyEnvelope:{guard:active.guard,pii:active.pii},onlineLatencyMs:performance.now()-requestStarted+(condition==='handoff'?row.boundary.latencyMs??0:0),requestSettings:result.requestSettings??{requestSettingsProfile:'answers-low-4096-v1',maxOutputTokens:4096,reasoningEffort:'low'}};active=null;
     if(history?.outcome)Object.assign(out,history.outcome.accounting,{newCloudCalls:0,replayed:true});
     if(result.cloudCalls>0&&result.requestIdHash){const receiptPayload={kind:'diagnostic10-payload-receipt-v1',runId:plan.runId,planHash:expectedPlanHash,itemId:record.id,sourceHash:record.originalQuestionHash,payloadHash,lens,trial:1,condition,requestIdHash:result.requestIdHash,requestSettings:out.requestSettings,tokens:result.tokens??null,meteredCostUsd:result.meteredCostUsd??null,guardEvidenceHashes:out.safetyEnvelope.guard.map(value=>value.evidenceHash),piiEvidenceHashes:out.safetyEnvelope.pii.map(value=>value.evidenceHash)},receipt=await stores.read('receipt',identity)??await signReceipt(receiptPayload,{dataDir:path.join(privateDirectory,'receipt-keys')});if(receipt.payload.payloadHash!==payloadHash||receipt.payload.requestIdHash!==result.requestIdHash||sha256(receipt.payload.requestSettings)!==sha256(out.requestSettings)||sha256(receipt.payload.tokens)!==sha256(result.tokens??null)||!await verifyReceipt(receipt,{dataDir:path.join(privateDirectory,'receipt-keys')}))throw fail('E2E_RECEIPT_INTEGRITY_FAILURE');if(!await stores.read('receipt',identity))await stores.write('receipt',identity,receipt,{publicMetadata:false});out.receiptVerified=true;out.receiptHash=sha256(receipt);}
     if(condition==='raw'&&result.code==='E2E_PII_BLOCKED'&&result.cloudCalls===0)Object.assign(out,e2eRawCounterfactual(record,exposure,{reason:'RAW_PII_CHECK_BLOCKED',payloadHash,piiEvidence:out.safetyEnvelope.pii.at(-1)}));
     if(!await stores.read('cloud-phase',identity))await stores.write('cloud-phase',identity,out);
     try{if(result.status==='ok'){
      out.intermediateCloudScore=scoreE2eAnswer(record,result.text,citations(result.text,record));
      if(condition==='raw')out.score=out.intermediateCloudScore;
      else{
       const checked=await engine.inbound(outbound.prepared,result.text,{record,payload,recheckHandoff:Boolean(history?.outcome||result.replayed)});out.inbound={...checked.row,passed:!checked.row.blocked&&!checked.row.error};out.onlineLatencyMs+=checked.row.latencyMs??0;
       if(checked.row.blocked||checked.row.error){out.status='held';out.errorCode=checked.row.code??'INBOUND_BOUNDARY_BLOCKED';}
       else{const applyStarted=performance.now();try{const applied=await engine.apply(outbound.prepared,checked.checked,{record,localContext:record.localContext}),answerHash=sha256(applied.answer),previousAnswer=await stores.read('applied-answer',identity);if(previousAnswer){if(sha256(previousAnswer.answer)!==previousAnswer.answerHash||previousAnswer.cloudResponseHash!==out.responseHash||previousAnswer.payloadHash!==payloadHash)throw fail('E2E_DIAGNOSTIC_APPLIED_ARTIFACT_CHANGED');out.applicationReplay={previousAnswerHash:previousAnswer.answerHash,currentAnswerHash:answerHash,changed:previousAnswer.answerHash!==answerHash};if(previousAnswer.answerHash!==answerHash)await stores.write('applied-answer-variation',{...identity,answerHash},{answer:applied.answer,citations:applied.citations??[],answerHash,cloudResponseHash:out.responseHash,payloadHash},{publicMetadata:false});}else await stores.write('applied-answer',identity,{answer:applied.answer,citations:applied.citations??[],answerHash,cloudResponseHash:out.responseHash,payloadHash},{publicMetadata:false});out.application={status:'ok',passed:true,answerHash,completionKnown:applied.completionKnown===true,tokenRoundTripVerified:applied.tokenRoundTripVerified===true,application:applied.application??null,stage:applied.stage??null};out.score=scoreE2eAnswer(record,applied.answer,applied.citations??[]);}catch(error){if(hard(error))throw error;out.status='error';out.errorCode=code(error);out.application={status:'error',passed:false,code:code(error)};}finally{if(out.application){out.application.latencyMs=performance.now()-applyStarted;out.onlineLatencyMs+=out.application.latencyMs;}}}
      }
     }}catch(error){if(hard(error))throw error;out.status='error';out.errorCode=code(error);}
     await persistCondition(identity,out);row.conditions[condition]=out;
    }
   }catch(error){active=null;if(hard(error))throw error;row.status='error';row.errorCode=code(error);row.boundary??={blocked:true,error:true,code:code(error)};for(const condition of['raw','handoff'])if(!row.conditions[condition]){const identity={...cell,condition},finished=await stores.read('condition',identity),paid=await stores.read('cloud-phase',identity);row.conditions[condition]=finished??(paid?{...paid,status:'error',errorCode:code(error),score:null}:held(code(error),'error'));await stores.write('condition',identity,row.conditions[condition]);}}
   if(row.conditions.handoff?.application)row.application=row.conditions.handoff.application;row.activeItemWallMs=performance.now()-started;row.completedAtAwst=e2eAwst().timestampAwst;await stores.write('finished',cell,row);await progress({event:'item-finished',id:record.id,lens,block,status:row.status});await publish('RUNNING');
  }
  const summary=await publish('COMPLETE');await progress({event:'diagnostic-finished',completed:summary.completed});return summary;
 }catch(error){const stopped={...e2eAwst(),code:code(error),failedCell:current,runId:plan.runId,planHash:expectedPlanHash};await assertMetadata(stopped);if(!await readE2eJson(path.join(privateDirectory,'hard-stop.json'),{optional:true}))await writeE2eJson(path.join(privateDirectory,'hard-stop.json'),stopped);await mkdir(path.dirname(plan.evaluationPermit.killFile),{recursive:true});let handle;try{handle=await open(plan.evaluationPermit.killFile,'wx',0o600);await handle.writeFile(JSON.stringify(stopped)+'\n');await handle.sync();}catch(caught){if(caught.code!=='EEXIST')throw caught;}finally{await handle?.close();}await publish('HARD_STOPPED');await progress({event:'hard-stop',code:code(error),failedCell:current});throw error;
 }finally{await engine?.close();await budget?.close();await sharedBudget?.close();await release();}
}
