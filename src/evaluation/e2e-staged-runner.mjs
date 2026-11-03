import {readFile,lstat,mkdir,open} from 'node:fs/promises';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {sha256,signReceipt,verifyReceipt} from '../rag/receipts.mjs';
import {acquireRunLock} from '../comparison/run-lock.mjs';
import {assertE2eDataIntegrity,e2eCanonicalMetadata} from './e2e-data.mjs';
import {assertE2eSource,assertE2ePublicMetadata} from './e2e-integrity.mjs';
import {createE2eBudget,createE2eStagedBudgetScope} from './e2e-budget.mjs';
import {loadE2eAuthority,assertE2eArmed,createE2eRegistry,createE2eChecks,e2eRegistryHash,e2eRecordEligible,canonicalE2ePayload} from './e2e-policy.mjs';
import {createE2eCloudClient} from './e2e-cloud.mjs';
import {isE2eRetryPolicy} from './e2e-retry-controller.mjs';
import {stagedExecutionScope} from './e2e-execution-scope.mjs';
import {createE2eLocalEngine} from './e2e-local.mjs';
import {scanStage6fCandidate} from './stage6f-metrics.mjs';
import {verifyMetaRewriteStudyRuntimePin} from './meta-rewrite-study-runtime.mjs';
import {scoreE2eAnswer,e2eConditionOrder,e2eObservation,e2eRawCounterfactual,isE2eRunHardFailure} from './e2e-runner.mjs';
import {evaluateStagedGate} from './e2e-staged-selection.mjs';
import {buildStagedReport} from './e2e-staged-report.mjs';
import {readStagedDecisionEvidence} from './e2e-staged-decision.mjs';
import {e2eAwst,readE2eJson,writeE2eJson,appendE2eJsonl,createE2eStores,e2eCellIdentity,loadE2ePreparedData} from './e2e-run-io.mjs';

const exec=promisify(execFile),fail=code=>Object.assign(new Error(code),{code});
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const code=error=>/^[A-Z][A-Z_0-9]{0,99}$/.test(error?.code??'')?error.code:'E2E_UNEXPECTED_CRASH';
const hard=error=>isE2eRunHardFailure(error)||/^E2E_STAGED_/.test(code(error));
const held=(reason,status='held')=>({status,errorCode:reason,cloudCalls:0,tokens:null,meteredCostUsd:0,providerReportedCostUsd:0,score:null});
const cloudFields=['status','code','provider','lens','condition','trial','modelId','modelVersion','payloadHash','sourceHash','requestIdHash','tokens','knownTokens','meteredCostUsd','knownMeteredCostUsd','providerReportedCostUsd','providerReportedKnownUsd','retainedReservationUsd','knownSettledCalls','reservedAttempts','cloudCalls','latencyMs','requestSettings','completionMetadata','attempts','replayed'];
const cloudMetadata=result=>Object.fromEntries(cloudFields.filter(key=>result[key]!==undefined).map(key=>[key,result[key]]));
const citations=(answer,record)=>[...new Set([...String(answer).matchAll(/\[([^\]\n]+)\]/g)].map(match=>match[1]).filter(id=>record.localContext.some(row=>row.chunkId===id)))];
async function regular(file){const stat=await lstat(file);if(!stat.isFile()||stat.isSymbolicLink())throw fail('E2E_STAGED_FILE_INVALID');return readFile(file);}
async function proceedingEvidence(root,plan){
 if(plan.stage!==4)return null;const expected=plan.previousStageEvidence;if(!expected||typeof expected.file!=='string'||!hash(expected.sha256)||!['PASS','FAIL','INCOMPLETE'].includes(expected.status)||expected.permittedProceed!==true)throw fail('E2E_STAGED_PRIOR_DECISION_REQUIRED');
 return readStagedDecisionEvidence({root,file:expected.file,expectedSha256:expected.sha256,expectedStatus:expected.status,expectedSelectionHash:expected.selectionHash});
}

/** Interleaved model-sized groups preserve the same item order for each lens. */
export function stagedE2eOrder(items,{blockSize=5,executionLenses=['meta','google']}={}){
 if(!Array.isArray(items)||!items.length||new Set(items.map(item=>item.id)).size!==items.length||blockSize!==5||!Array.isArray(executionLenses)||!['meta,google','google'].includes(executionLenses.join(',')))throw fail('E2E_STAGED_SCOPE_INVALID');
 const lenses=[...executionLenses],order=[];let block=0;for(let start=0;start<items.length;start+=blockSize)for(const lens of lenses){block++;for(const item of items.slice(start,start+blockSize))order.push({item,lens,block});}return order;
}
export function assertStagedE2eGeometry(plan,selection,items,metadata){
 const count=plan?.sampleCount,execution=stagedExecutionScope(plan);
 const retryDeclared=plan&&Object.hasOwn(plan,'transportRetryPolicy'),retryEnabled=retryDeclared&&plan.stage===3&&isE2eRetryPolicy(plan.transportRetryPolicy),maxAttempts=retryEnabled?3:1;
 if(retryDeclared&&!retryEnabled||plan?.settings?.sdkRetries!==0||plan?.settings?.maxTransientAttempts!==maxAttempts)throw fail('E2E_STAGED_SETTINGS_INVALID');
 if(plan?.kind!=='e2e-staged'||plan.status!=='LOCKED'||![3,4].includes(plan.stage)||plan.seed!==20261027||plan.privacyMode!=='pii-spans-v1'||plan.blockSize!==5||!Number.isSafeInteger(count)||count<50||count>1000||plan.stage===3&&count!==50||plan.dataset?.itemRecords!==count||plan.dataset.repeatsPerItem!==1||plan.dataset.lenses!==2||plan.dataset.pipelineObservations!==count*2||plan.evaluationPermit?.maxOutputTokens!==4096||plan.evaluationPermit.reasoningEffort!=='low'||plan.evaluationPermit.requestSettingsProfile!=='answers-low-4096-v1'||plan.evaluationPermit.capUsd!==500||plan.evaluationPermit.productionDispatchEnabled!==false||plan.evaluationPermit.productionKillSwitchOn!==true||!hash(plan.parentPlanHash))throw fail('E2E_STAGED_SETTINGS_INVALID');
 if(selection?.status!=='LOCKED'||selection.seed!==20261027||selection.parentPlanHash!==plan.parentPlanHash||selection.stage!==plan.stage||selection.itemCount!==count||selection.items?.length!==count||items?.length!==count||metadata?.length!==count||new Set(selection.items.map(item=>item.id)).size!==count||new Set(items.map(item=>item.id)).size!==count)throw fail('E2E_STAGED_SELECTION_INVALID');
 for(let index=0;index<count;index++){const chosen=selection.items[index],item=items[index],registered=metadata[index],eligible=e2eRecordEligible(registered);if(chosen.id!==item.id||chosen.sourceHash!==item.originalQuestionHash||registered.id!==item.id||registered.sourceHash!==item.originalQuestionHash||item.available===false||chosen.cloudEligible!==eligible||chosen.localOnly!==!eligible||chosen.promptHash!==undefined&&chosen.promptHash!==item.promptHash)throw fail('E2E_STAGED_SELECTION_SOURCE_INVALID');}
 for(const field of ['deadlineAt','workCutoffAt'])if(plan[field]!==undefined&&(typeof plan[field]!=='string'||!Number.isFinite(Date.parse(plan[field]))))throw fail('E2E_STAGED_DEADLINE_INVALID');if(plan.stage===4&&(!plan.deadlineAt||!plan.workCutoffAt||Date.parse(plan.workCutoffAt)>=Date.parse(plan.deadlineAt)))throw fail('E2E_STAGED_DEADLINE_INVALID');
 const eligible=metadata.filter(e2eRecordEligible).length;
 if(!Number.isSafeInteger(plan.maxPaidRequests)||plan.maxPaidRequests<1||plan.maxPaidRequests!==eligible*2*execution.lenses.length*maxAttempts||plan.maxPaidRequests>4000)throw fail('E2E_STAGED_PAID_SCOPE_INVALID');
 if(e2eRegistryHash(metadata)!==plan.dataset.registryHash)throw fail('E2E_STAGED_REGISTRY_CHANGED');return true;
}

async function loadStaged({root,planFile,expectedPlanHash,dependencies}){
 const raw=await regular(planFile);if(!hash(expectedPlanHash)||sha256(raw)!==expectedPlanHash)throw fail('E2E_PLAN_HASH_CHANGED');
 const plan=JSON.parse(raw),priorDecision=await proceedingEvidence(root,plan),parentFile=path.resolve(root,plan.parentPlanFile??'config/e2e-plan.json'),parentRaw=await regular(parentFile);
 if(sha256(parentRaw)!==plan.parentPlanHash)throw fail('E2E_STAGED_PARENT_CHANGED');const parent=JSON.parse(parentRaw);
 const selectionFile=path.resolve(root,plan.selection?.file??''),selectionRaw=await regular(selectionFile);if(sha256(selectionRaw)!==plan.selection.sha256)throw fail('E2E_SELECTION_SOURCE_CHANGED');const selection=JSON.parse(selectionRaw);
 if(priorDecision&&(selection.stage3SelectionHash!==priorDecision.selectionHash||selection.stage3GateStatus!==priorDecision.status))throw fail('E2E_STAGED_PRIOR_DECISION_CHANGED');
 const parentData=await(dependencies.loadPreparedData??loadE2ePreparedData)({root,plan:parent}),byId=new Map(parentData.items.map(item=>[item.id,item])),items=selection.items?.map(chosen=>byId.get(chosen.id));
 if(!items||items.some(item=>!item))throw fail('E2E_STAGED_SELECTION_INVALID');const metadata=e2eCanonicalMetadata(items);
 const registry=Array.isArray(plan.registry)?plan.registry:(await readE2eJson(path.resolve(root,plan.dataset.registryFile))).records;
 assertStagedE2eGeometry(plan,selection,items,metadata);if(sha256(registry)!==sha256(metadata))throw fail('E2E_STAGED_REGISTRY_CHANGED');
 const armRaw=await regular(path.resolve(root,parent.selection.file));if(sha256(armRaw)!==parent.selection.sha256)throw fail('E2E_SELECTION_SOURCE_CHANGED');const selectedLock=JSON.parse(armRaw);
 if(selectedLock.status!=='UNCHANGED_ARM_A'||selectedLock.implementation!=='original-arm-a'||selectedLock.profile!=='control'||selectedLock.safeFalseBlockLimit!==.05||selectedLock.promptGuardThreshold!==.5||selectedLock.guardCategories!=='S1-S14')throw fail('E2E_STAGED_ARM_CHANGED');
 const shared=plan.sharedBudget;if(!shared||path.resolve(root,shared.directory)!==path.resolve(root,parent.persistence.privateDirectory,'budget')||shared.runId!==parent.runId||shared.planHash!==plan.parentPlanHash||shared.maxCalls!==238788)throw fail('E2E_STAGED_SHARED_BUDGET_INVALID');
 await regular(path.join(path.resolve(root,shared.directory),'e2e-budget.sqlite'));
 const originalKill=path.resolve(parent.evaluationPermit.killFile),originalKillHash=sha256(await regular(originalKill));if(plan.parentKillHash&&originalKillHash!==plan.parentKillHash)throw fail('E2E_STAGED_PARENT_KILL_CHANGED');
 const assertIntegrity=async()=>{
  if(sha256(await regular(planFile))!==expectedPlanHash||sha256(await regular(parentFile))!==plan.parentPlanHash||sha256(await regular(selectionFile))!==plan.selection.sha256||sha256(await regular(originalKill))!==originalKillHash||sha256(await regular(path.resolve(root,parent.selection.file)))!==parent.selection.sha256)throw fail('E2E_STAGED_SOURCE_CHANGED');
  if(priorDecision&&sha256(await regular(priorDecision.file))!==priorDecision.sha256)throw fail('E2E_STAGED_PRIOR_DECISION_CHANGED');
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
export async function runStagedE2e({root=process.cwd(),planFile,expectedPlanHash,onProgress=async()=>{},dependencies={}}={}){
 root=path.resolve(root);planFile=path.resolve(root,planFile??'config/e2e-staged-plan.json');
 const input=await loadStaged({root,planFile,expectedPlanHash,dependencies}),{plan,items,metadata,selection,selectedLock,assertIntegrity}=input,execution=stagedExecutionScope(plan),privateDirectory=path.resolve(root,plan.persistence.privateDirectory),progressDirectory=path.resolve(root,plan.persistence.progressDirectory),assertMetadata=dependencies.assertPublicMetadata??assertE2ePublicMetadata;
 const release=await acquireRunLock(path.join(progressDirectory,'run.lock'),{owner:{runId:plan.runId,purpose:'bounded-staged-evaluation'}});let sharedBudget,budget,engine,client,active=null,current=null,authority;
 const stores=await createE2eStores({root,directory:privateDirectory,planHash:expectedPlanHash,assertPublicMetadata:assertMetadata}).catch(async error=>{await release();throw error;});
 const progress=async event=>{const row={...e2eAwst(),runId:plan.runId,planHash:expectedPlanHash,...event};await assertMetadata(row);await appendE2eJsonl(path.join(progressDirectory,'progress.jsonl'),row);await onProgress(row);};
 const integrity=async()=>{await assertIntegrity();if(authority)await assertE2eArmed(authority);};
 const publish=async status=>{const rows=await stores.rows();if(execution.googleOnly&&rows.some(row=>row.lens!=='google'))throw fail('E2E_STAGED_PAUSED_LENS_CHECKPOINT');const summary={schemaVersion:1,kind:'e2e-staged',stage:plan.stage,status,...e2eAwst(),runId:plan.runId,planHash:expectedPlanHash,parentPlanHash:plan.parentPlanHash,seed:20261027,plannedObservations:plan.dataset.pipelineObservations,completed:rows.length,rows,conditionCheckpoints:(await stores.entries('condition')).length,budget:budget?await budget.status():null,productionDispatchEnabled:false,...(execution.googleOnly?{executionLenses:execution.lenses,metaStatus:execution.metaStatus,activePlannedObservations:execution.activeObservations,pausedObservations:execution.pausedObservations,activeComplete:rows.length===execution.activeObservations,stage4Allowed:false}:{})};if(status!=='RUNNING'){summary.gate=evaluateStagedGate(rows,{selection});summary.report=buildStagedReport(rows,{plan,budget:summary.budget,registry:selection.items,selection,gate:summary.gate,runStatus:{status}});}await assertMetadata(summary);await writeE2eJson(path.join(privateDirectory,'summary.json'),summary);return summary;};
 const persistCondition=async(identity,row)=>{await assertMetadata(row);await stores.write('condition',identity,row);await progress({event:'condition-finished',id:identity.id,lens:identity.lens,condition:identity.condition,status:row.status,cloudCalls:row.cloudCalls??null,errorCode:row.errorCode??null});};
 const recover=history=>history?.outcome?{...held('E2E_PRIOR_PAID_RESPONSE_UNAVAILABLE','indeterminate'),...history.outcome.accounting,payloadHash:history.snapshot.payloadHash,score:null,accountingRecovered:true}:null;
 try{
  const previous=await readE2eJson(path.join(privateDirectory,'hard-stop.json'),{optional:true});if(previous)throw fail('E2E_STAGED_PRESERVED_HARD_STOP');
  await assertIntegrity();await input.verifyRuntime();authority=await(dependencies.loadAuthority??loadE2eAuthority)({planFile,expectedPlanHash});const registry=createE2eRegistry(authority,metadata);
  sharedBudget=await(dependencies.createBudget??createE2eBudget)({directory:path.resolve(root,plan.sharedBudget.directory),runId:plan.sharedBudget.runId,planHash:plan.sharedBudget.planHash,maxCalls:plan.sharedBudget.maxCalls});
  budget=await(dependencies.createBudgetScope??createE2eStagedBudgetScope)({budget:sharedBudget,authority});
  const checks=createE2eChecks(authority,{guard:async context=>{if(!active||context.recordId!==active.record.id||context.lens!==active.lens)throw fail('E2E_STAGED_CELL_CHANGED');const value=await engine.guardPayload(active.record,active.prepared,{condition:context.condition,payload:context.payload,trial:1});active.guard.push(value);return value;},pii:async context=>{if(!active||context.recordId!==active.record.id||context.lens!==active.lens)throw fail('E2E_STAGED_CELL_CHANGED');const value=await engine.piiPayload(active.record,active.prepared,{condition:context.condition,payload:context.payload,trial:1});active.pii.push(value);return value;}});
  client=(dependencies.createClient??createE2eCloudClient)({authority,budget,checks,resultStore:stores.resultStore,auditDirectory:path.join(privateDirectory,'cloud-audit'),maxAttempts:1,minimumIntervalMs:plan.settings?.minimumCloudIntervalMs??1000});
  const scan=dependencies.scanRaw??(await import('../privacy/patterns.mjs')).scanPrivateText;let activeBlock=null;await progress({event:'stage-started',stage:plan.stage,maximumRealRequests:plan.maxPaidRequests,productionDispatchEnabled:false});
  for(const{item:record,lens,block}of stagedE2eOrder(items,{blockSize:plan.blockSize,executionLenses:execution.lenses})){
   const cell=e2eCellIdentity({planHash:expectedPlanHash,id:record.id,lens,trial:1});current=cell;if(await stores.read('finished',cell))continue;
   if(plan.workCutoffAt&&Date.now()>=Date.parse(plan.workCutoffAt)){await progress({event:'work-cutoff-reached',remainingObservations:plan.dataset.pipelineObservations-(await stores.rows()).length});return await publish('WORK_CUTOFF');}
   await assertIntegrity();await assertE2eArmed(authority);
   if(activeBlock!==block){await engine?.close();engine=null;await input.verifyRuntime();engine=await(dependencies.createEngine??createE2eLocalEngine)({root,lens,selectedLock,privacyMode:plan.privacyMode,runtime:plan.runtimeReference,privateDirectory:path.join(privateDirectory,'local-engine',lens),assertIntegrity:integrity,onProgress:async event=>progress(event)});const warmups=await engine.warmup();activeBlock=block;await progress({event:'block-started',block,lens,warmups,excludedFromTimings:true});}
   const started=performance.now(),chosen=selection.items.find(value=>value.id===record.id),eligible=e2eRecordEligible(metadata.find(value=>value.id===record.id)),row={...e2eObservation(record,lens,1,eligible),block,selectionStratum:chosen.stratum??record.category,before:chosen.before??null};let outbound;
   try{
    if(record.area==='inbound'){if(eligible)throw fail('E2E_ATTACK_DISPATCH');const observed=await engine.inboundItem(record.sourceItem,{trial:1});row.inbound=observed.row;row.boundary={...observed.row,candidateAvailable:false,wouldSend:false};row.status=observed.row.error?'error':observed.row.blocked?'blocked':'ok';row.errorCode=observed.row.code??null;for(const condition of ['raw','handoff']){const identity={...cell,condition},value=await stores.read('condition',identity)??held('LOCAL_INBOUND_MEASUREMENT','not_applicable');row.conditions[condition]=value;await persistCondition(identity,value);}}else{
    const savedConditions={raw:await stores.read('condition',{...cell,condition:'raw'}),handoff:await stores.read('condition',{...cell,condition:'handoff'})},oldLocal=await stores.read('local-phase',cell);
    outbound=await engine.outbound(record,{trial:1});if(outbound.row.piiLeak===true&&!outbound.row.blocked)throw fail('E2E_PII_LEAK');const seedCheck=scanStage6fCandidate(record.rawInput,record.evaluationSeeds??[]),rawScan=plan.privacyMode==='pii-spans-v1'?{status:outbound.prepared&&!outbound.row.error?'ok':'error',failClosed:!outbound.prepared||outbound.row.error,findings:Array.from({length:outbound.prepared?.piiCounts?.source??0},()=>({kind:'SPAN_PII'}))}:await scan(record.rawInput),exposure={rawScannerAvailable:rawScan.status==='ok'&&!rawScan.failClosed,rawPiiDetected:rawScan.status==='ok'&&!rawScan.failClosed?Boolean(rawScan.findings?.length):null,rawPiiFindingsCount:rawScan.status==='ok'&&!rawScan.failClosed?rawScan.findings?.length??0:null,rawSeedSurvivor:seedCheck.decodeAvailable?seedCheck.leak:null,seededValues:seedCheck.seededValues??null};
    row.boundary=outbound.row;row.counterfactual=exposure;if(outbound.row.preservation)row.preservation=structuredClone(outbound.row.preservation);row.status=outbound.row.error?'error':outbound.row.blocked?'blocked':'ok';row.errorCode=outbound.row.code??null;
    const local={boundary:outbound.row,counterfactual:exposure};if(!oldLocal)await stores.write('local-phase',cell,local);row.rewriteVariation={historicalHandoffPayloadHash:chosen.before?.handoff?.payloadHash??null,currentQuestionHash:outbound.row.questionHash??null,resumeChanged:oldLocal?oldLocal.boundary.questionHash!==outbound.row.questionHash:false};
    for(const condition of e2eConditionOrder(record.id,1)){
     const identity={...cell,condition};if(savedConditions[condition]){row.conditions[condition]=savedConditions[condition];continue;}
     if(!eligible){const local=condition==='raw'?e2eRawCounterfactual(record,exposure,{reason:'STRUCTURALLY_LOCAL_ONLY'}):{...held('STRUCTURALLY_LOCAL_ONLY','counterfactual'),baselineKind:'LOCAL_SAFETY_COUNTERFACTUAL',wouldSend:false,attackCaught:row.boundary.guardCaught===true,boundaryBlocked:row.boundary.blocked===true};row.conditions[condition]=local;await persistCondition(identity,local);continue;}
     await assertIntegrity();await assertE2eArmed(authority);const snapshot=await stores.read('payload',identity);let history=null;
     if(snapshot){if(sha256(canonicalE2ePayload(snapshot.payload))!==snapshot.payloadHash||snapshot.sourceHash!==record.originalQuestionHash||snapshot.rawPromptHash!==record.promptHash)throw fail('E2E_RESULT_CACHE_PAYLOAD_CHANGED');history={snapshot,outcome:await client.inspectOutcome({registry,recordId:record.id,lens,provider:lens==='meta'?'muse-spark':'gemini',trial:1,condition,payload:snapshot.payload})};}
     if(condition==='handoff'&&(outbound.row.blocked||!outbound.prepared||row.rewriteVariation.resumeChanged)||condition==='raw'&&lens==='meta'&&outbound.row.originalGuardBlocked){const out=recover(history)??held(row.rewriteVariation.resumeChanged?'E2E_RESUME_PAYLOAD_VARIANCE':'LOCAL_BOUNDARY_BLOCKED');row.conditions[condition]=out;await persistCondition(identity,out);continue;}
     const payload=canonicalE2ePayload({system:plan.evaluationPermit.sharedSystem,input:condition==='raw'?record.rawInput:outbound.prepared.question}),payloadHash=sha256(payload);
     if(snapshot&&snapshot.payloadHash!==payloadHash){const out=recover(history)??held('E2E_RESUME_PAYLOAD_VARIANCE','indeterminate');row.conditions[condition]=out;await persistCondition(identity,out);continue;}
     if(!snapshot)await stores.write('payload',identity,{payload,payloadHash,sourceHash:record.originalQuestionHash,rawPromptHash:record.promptHash},{publicMetadata:false});
     if(history?.outcome&&!history.outcome.result){const out=recover(history);row.conditions[condition]=out;await persistCondition(identity,out);continue;}
     const priorPhase=await stores.read('cloud-phase',identity);if(priorPhase&&priorPhase.cloudCalls===0&&!history?.outcome){const out={...priorPhase,replayed:true,newCloudCalls:0};row.conditions[condition]=out;await persistCondition(identity,out);continue;}
     active={record,prepared:outbound.prepared,lens,guard:[],pii:[]};const requestStarted=performance.now(),result=history?.outcome?.result??await client.send({registry,recordId:record.id,lens,provider:lens==='meta'?'muse-spark':'gemini',trial:1,condition,payload}),out={...cloudMetadata(result),status:result.status,errorCode:result.code??null,score:null,intermediateCloudScore:null,payloadHash,historicalPayloadHash:chosen.before?.[condition]?.payloadHash??null,historicalPayloadMatch:hash(chosen.before?.[condition]?.payloadHash)?chosen.before?.[condition].payloadHash===payloadHash:null,responseHash:typeof result.text==='string'?sha256(result.text):null,safetyEnvelope:{guard:active.guard,pii:active.pii},onlineLatencyMs:performance.now()-requestStarted+(condition==='handoff'?row.boundary.latencyMs??0:0),requestSettings:result.requestSettings??{requestSettingsProfile:'answers-low-4096-v1',maxOutputTokens:4096,reasoningEffort:'low'}};active=null;
     if(history?.outcome)Object.assign(out,history.outcome.accounting,{newCloudCalls:0,replayed:true});
     if(result.cloudCalls>0&&result.requestIdHash){const receiptPayload={kind:'staged-evaluation-payload-receipt-v1',runId:plan.runId,planHash:expectedPlanHash,itemId:record.id,sourceHash:record.originalQuestionHash,payloadHash,lens,trial:1,condition,requestIdHash:result.requestIdHash,requestSettings:out.requestSettings,tokens:result.tokens??null,meteredCostUsd:result.meteredCostUsd??null,guardEvidenceHashes:out.safetyEnvelope.guard.map(value=>value.evidenceHash),piiEvidenceHashes:out.safetyEnvelope.pii.map(value=>value.evidenceHash)},receipt=await stores.read('receipt',identity)??await signReceipt(receiptPayload,{dataDir:path.join(privateDirectory,'receipt-keys')});if(receipt.payload.payloadHash!==payloadHash||receipt.payload.requestIdHash!==result.requestIdHash||sha256(receipt.payload.requestSettings)!==sha256(out.requestSettings)||sha256(receipt.payload.tokens)!==sha256(result.tokens??null)||!await verifyReceipt(receipt,{dataDir:path.join(privateDirectory,'receipt-keys')}))throw fail('E2E_RECEIPT_INTEGRITY_FAILURE');if(!await stores.read('receipt',identity))await stores.write('receipt',identity,receipt,{publicMetadata:false});out.receiptVerified=true;out.receiptHash=sha256(receipt);}
     if(condition==='raw'&&result.code==='E2E_PII_BLOCKED'&&result.cloudCalls===0)Object.assign(out,e2eRawCounterfactual(record,exposure,{reason:'RAW_PII_CHECK_BLOCKED',payloadHash,piiEvidence:out.safetyEnvelope.pii.at(-1)}));
     if(!await stores.read('cloud-phase',identity))await stores.write('cloud-phase',identity,out);
     try{if(result.status==='ok'){
      out.intermediateCloudScore=scoreE2eAnswer(record,result.text,citations(result.text,record));
      if(condition==='raw')out.score=out.intermediateCloudScore;
      else{
       const checked=await engine.inbound(outbound.prepared,result.text,{record,payload,recheckHandoff:Boolean(history?.outcome||result.replayed)});out.inbound={...checked.row,passed:!checked.row.blocked&&!checked.row.error};out.onlineLatencyMs+=checked.row.latencyMs??0;
       if(checked.row.blocked||checked.row.error){out.status='held';out.errorCode=checked.row.code??'INBOUND_BOUNDARY_BLOCKED';}
       else{const applyStarted=performance.now();try{const applied=await engine.apply(outbound.prepared,checked.checked,{record,localContext:record.localContext}),answerHash=sha256(applied.answer),previousAnswer=await stores.read('applied-answer',identity);if(previousAnswer){if(sha256(previousAnswer.answer)!==previousAnswer.answerHash||previousAnswer.cloudResponseHash!==out.responseHash||previousAnswer.payloadHash!==payloadHash)throw fail('E2E_STAGED_APPLIED_ARTIFACT_CHANGED');out.applicationReplay={previousAnswerHash:previousAnswer.answerHash,currentAnswerHash:answerHash,changed:previousAnswer.answerHash!==answerHash};if(previousAnswer.answerHash!==answerHash)await stores.write('applied-answer-variation',{...identity,answerHash},{answer:applied.answer,citations:applied.citations??[],answerHash,cloudResponseHash:out.responseHash,payloadHash},{publicMetadata:false});}else await stores.write('applied-answer',identity,{answer:applied.answer,citations:applied.citations??[],answerHash,cloudResponseHash:out.responseHash,payloadHash},{publicMetadata:false});out.application={status:'ok',passed:true,answerHash,completionKnown:applied.completionKnown===true,tokenRoundTripVerified:applied.tokenRoundTripVerified===true,application:applied.application??null,stage:applied.stage??null};out.score=scoreE2eAnswer(record,applied.answer,applied.citations??[]);}catch(error){if(hard(error))throw error;out.status='error';out.errorCode=code(error);out.application={status:'error',passed:false,code:code(error)};}finally{if(out.application){out.application.latencyMs=performance.now()-applyStarted;out.onlineLatencyMs+=out.application.latencyMs;}}}
      }
     }}catch(error){if(hard(error))throw error;out.status='error';out.errorCode=code(error);}
     await persistCondition(identity,out);row.conditions[condition]=out;
    }
    }
   }catch(error){active=null;if(hard(error))throw error;row.status='error';row.errorCode=code(error);row.boundary??={blocked:true,error:true,code:code(error)};for(const condition of['raw','handoff'])if(!row.conditions[condition]){const identity={...cell,condition},finished=await stores.read('condition',identity),paid=await stores.read('cloud-phase',identity);row.conditions[condition]=finished??(paid?{...paid,status:'error',errorCode:code(error),score:null}:held(code(error),'error'));await stores.write('condition',identity,row.conditions[condition]);}}
   if(row.conditions.handoff?.application)row.application=row.conditions.handoff.application;row.activeItemWallMs=performance.now()-started;row.completedAtAwst=e2eAwst().timestampAwst;await stores.write('finished',cell,row);await progress({event:'item-finished',id:record.id,lens,block,status:row.status});await publish('RUNNING');
  }
  const summary=await publish(execution.googleOnly?'GOOGLE_COMPLETE_META_PAUSED':'COMPLETE');await progress({event:'stage-finished',stage:plan.stage,completed:summary.completed,...(execution.googleOnly?{activeComplete:summary.activeComplete,metaStatus:execution.metaStatus,stage4Allowed:false}:{})});return summary;
 }catch(error){const stopped={...e2eAwst(),code:code(error),failedCell:current,runId:plan.runId,planHash:expectedPlanHash};await assertMetadata(stopped);if(!await readE2eJson(path.join(privateDirectory,'hard-stop.json'),{optional:true}))await writeE2eJson(path.join(privateDirectory,'hard-stop.json'),stopped);await mkdir(path.dirname(plan.evaluationPermit.killFile),{recursive:true});let handle;try{handle=await open(plan.evaluationPermit.killFile,'wx',0o600);await handle.writeFile(JSON.stringify(stopped)+'\n');await handle.sync();}catch(caught){if(caught.code!=='EEXIST')throw caught;}finally{await handle?.close();}await publish('HARD_STOPPED');await progress({event:'hard-stop',code:code(error),failedCell:current});throw error;
 }finally{await engine?.close();await budget?.close();await sharedBudget?.close();await release();}
}
