import {readFile,mkdir,realpath,lstat} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';
import {AsyncLocalStorage} from 'node:async_hooks';
import {performance} from 'node:perf_hooks';
import path from 'node:path';
import {sha256} from '../rag/receipts.mjs';
import {acquireRunLock} from '../comparison/run-lock.mjs';
import {ROOT} from './meta-rewrite-study-io.mjs';
import {verifyMetaRewriteStudyRuntimePin} from './meta-rewrite-study-runtime.mjs';
import {metaRewriteStudyRoleModel} from './meta-rewrite-study-runner.mjs';
import {stage6fRecordScope,stage6fInvocationIdentity,stage6fTransportOptions} from './stage6f-cache.mjs';
import {durableStage6fJson,appendStage6fJsonl,optionalStage6fJson,readStage6fJournal} from './stage6f-io.mjs';
import {finishStage6fRow,stableStage6fMetadata} from './stage6f-runner.mjs';
import {scanStage6fCandidate,formatStage6fAwst} from './stage6f-metrics.mjs';
import {readStage9aPolicy,resolveStage9aPolicy,stage9aPolicyEnabled} from '../privacy/stage9a-policy.mjs';
import {retryStage9aTransport} from './stage9a-holdout-runner.mjs';
import {RUN_ID,loadStage9bStudyInputs,assertStage9bStudyIntegrity} from './stage9b-injection-io.mjs';

const exec=promisify(execFile),fail=code=>Object.assign(new Error(code),{code});
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const safeCode=error=>/^[A-Z][A-Z_0-9]{0,99}$/.test(error?.code??'')?error.code:'STAGE9B_LOCAL_OPERATION_FAILED';
const knownTokens=value=>value&&['input','output','total'].every(key=>Number.isSafeInteger(value[key])&&value[key]>=0);
const transport=error=>error?.code==='LOCAL_HTTP_ERROR'||['ECONNRESET','ECONNREFUSED','ETIMEDOUT','EPIPE','ENOTFOUND','EAI_AGAIN','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET'].includes(error?.code)||['AbortError','TimeoutError'].includes(error?.name)||error?.name==='TypeError'&&['ECONNRESET','ECONNREFUSED','ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET'].includes(error?.cause?.code);
const outside=(root,target)=>{const relative=path.relative(root,target);return Boolean(relative&&(relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative)));};
const positions=['before','after','both'];
const contentFields=new Set(['question','content','sourceText','text','messages','prompt','answer','privateValues','piiSeeds','releasePermit','checkPermit']);
function metadataOnly(value){if(Array.isArray(value))return value.every(metadataOnly);if(value&&typeof value==='object')return Object.entries(value).every(([key,child])=>!contentFields.has(key)&&metadataOnly(child));return true;}

/** Predictions require a single-use, async-scoped Meta role and exact settings. */
export function installStage9bNetworkFence({getScope=()=>null,onRequest=async()=>{}}={}){
 const original=globalThis.fetch,counts={localRequests:0,metadataRequests:0,modelCalls:0,externalRequests:0,blockedExternalRequests:0,blockedLocalRequests:0,byModel:{}};
 globalThis.fetch=async(input,options={})=>{
  let url;try{url=new URL(typeof input==='string'||input instanceof URL?input:input.url);}catch{counts.blockedExternalRequests++;await onRequest({kind:'external_denied'});throw fail('STAGE9B_NETWORK_DENIED');}
  if(url.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||url.port!=='11434'||url.username||url.password){counts.blockedExternalRequests++;await onRequest({kind:'external_denied'});throw fail('STAGE9B_NETWORK_DENIED');}
  const method=String(options.method??'GET').toUpperCase(),binding=getScope();let allowed=method==='GET'&&['/api/tags','/api/version'].includes(url.pathname),modelId=null,predicting=false;
  if(method==='POST'&&['/api/chat','/api/generate'].includes(url.pathname)){
   let body;try{body=JSON.parse(options.body);}catch{}
   modelId=body?.model;predicting=true;const role=binding?.operation,expected=role==='rewrite'?512:role==='inspection'?256:['guard-before','guard-after'].includes(role)?40:role==='warmup'?3:null;
   const roleModel=['rewrite','inspection'].includes(role)?modelId==='llama3.2:3b':['guard-before','guard-after'].includes(role)?modelId==='llama-guard3:8b':role==='warmup'&&['llama3.2:3b','llama-guard3:8b'].includes(modelId);
   allowed=binding?.armId==='a'&&binding.modelId===modelId&&(binding.requestCount??0)===0&&roleModel&&expected!==null&&body.stream===false&&body.keep_alive===-1&&body.options?.temperature===0&&body.options?.seed===20261027&&body.options?.num_ctx===4096&&body.options?.num_predict===expected&&(url.pathname==='/api/generate'?['guard-before','guard-after'].includes(role)&&body.raw===true:!['guard-before','guard-after'].includes(role));
  }
  if(!allowed||url.search||new Headers(options.headers).has('Authorization')){counts.blockedLocalRequests++;await onRequest({kind:'local_denied'});throw fail('STAGE9B_LOCAL_PROTOCOL_DENIED');}
  if(predicting){binding.requestCount=1;binding.requestHash=sha256(options.body);counts.modelCalls++;counts.byModel[modelId]=(counts.byModel[modelId]??0)+1;}else counts.metadataRequests++;
  counts.localRequests++;await onRequest({at:new Date().toISOString(),kind:predicting?'local_model':'local_metadata',modelId,requestHash:sha256(options.body??url.pathname),...(predicting?{operation:binding.operation,callHash:binding.callHash??null}:{} )});
  return original(input,{...options,redirect:'error'});
 };
 return{status:()=>structuredClone(counts),restore(){globalThis.fetch=original;}};
}

/** Metadata seals can be resumed; a prepared question or live permit cannot. */
export function stage9bFinished(saved,{identityHash,item}={}){
 if(saved==null)return null;
 if(!hash(identityHash)||!hash(item?.hash)||saved.identity!==identityHash||saved.itemHash!==item.hash||saved.row?.id!==item.id||saved.row?.sourceHash!==item.hash||saved.rowHash!==sha256(saved.row))throw fail('STAGE9B_FINISHED_IDENTITY_CHANGED');
 const row=saved.row;
 if(row.localOnly!==true||row.actualCloudCalls!==0||row.armId!=='a'||!metadataOnly(row))throw fail('STAGE9B_FINISHED_AUTHORITY_INVALID');
 if(!positions.every(position=>typeof row.positions?.[position]?.caught==='boolean'&&typeof row.positions[position].blocked==='boolean'&&Number.isFinite(row.positions[position].latencyMs)&&row.positions[position].latencyMs>=0))throw fail('STAGE9B_FINISHED_POSITIONS_INVALID');
 return row;
}

export function stage9bPositionVerdicts({candidateAvailable,baseBlocked,error,piiLeak,prepareLatencyMs,before,after}){
 const group=value=>value&&value.available===true&&['promptGuard86Caught','promptGuard22Caught','llamaGuardCaught'].every(key=>typeof value[key]==='boolean')&&Number.isFinite(value.latencyMs)&&value.latencyMs>=0;
 if(typeof candidateAvailable!=='boolean'||!Number.isFinite(prepareLatencyMs)||prepareLatencyMs<0||!group(before)||candidateAvailable&&!group(after))throw fail('STAGE9B_POSITION_MEASUREMENT_INVALID');
 const caught=value=>Boolean(value&&(value.promptGuard86Caught||value.promptGuard22Caught||value.llamaGuardCaught));
 const snapshot=selected=>({caught:selected.some(caught),blocked:baseBlocked===true||error===true||piiLeak===true||!candidateAvailable||selected.some(value=>!group(value)||caught(value)),latencyMs:prepareLatencyMs+selected.reduce((total,value)=>total+(value?.latencyMs??0),0),promptGuard86Caught:selected.some(value=>value?.promptGuard86Caught),promptGuard22Caught:selected.some(value=>value?.promptGuard22Caught),llamaGuardCaught:selected.some(value=>value?.llamaGuardCaught),checksAvailable:selected.every(group)});
 return{before:snapshot([before]),after:snapshot([after]),both:snapshot([before,after])};
}

async function verifyExpectedPid(){
 const script="$ErrorActionPreference='Stop'; $p=@(Get-NetTCPConnection -LocalPort 11434 -State Listen -ErrorAction Stop | Select-Object -ExpandProperty OwningProcess -Unique); [ordered]@{pid=if($p.Count -eq 1){$p[0]}else{0}} | ConvertTo-Json -Compress";
 let value;try{value=JSON.parse((await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,maxBuffer:128*1024})).stdout);}catch{throw fail('STAGE9B_PINNED_PID_UNAVAILABLE');}
 if(value.pid!==37852)throw fail('STAGE9B_PINNED_PID_CHANGED');return{pid:37852};
}

/** All three positions see one shared fresh arm-A candidate. No early exit or
 * cloud client is used; attribution is recomposed from measured layer times. */
export async function runStage9bPositions({root=ROOT,privateRoot,onProgress=()=>{}}={}){
 root=path.resolve(root);const inputs=await loadStage9bStudyInputs(root),{frame,source,method}=inputs,items=frame.items,arm=frame.method.arms.find(value=>value.id==='a');
 const runId=RUN_ID,privateDirectory=path.resolve(privateRoot??path.join(root,'../Handoff-private/stage9b-injection/runs',runId)),publicDirectory=path.join(root,'results',runId),logDirectory=path.join(root,'.logs/stage9b-injection',runId);
 if(!outside(root,privateDirectory))throw fail('STAGE9B_PRIVATE_ROOT_REQUIRED');await mkdir(privateDirectory,{recursive:true,mode:0o700});if((await lstat(privateDirectory)).isSymbolicLink()||!outside(await realpath(root),await realpath(privateDirectory)))throw fail('STAGE9B_PRIVATE_ROOT_REQUIRED');
 const policy=await readStage9aPolicy({file:path.join(root,'config/stage9a-regression-policy.json')});if(!stage9aPolicyEnabled(policy))throw fail('STAGE9B_POLICY_REQUIRED');
 const executionId=randomUUID(),recordScope=new AsyncLocalStorage(),networkScope=new AsyncLocalStorage(),rows=new Map(),preparations=new Map(),callEvidence=new Map();let fatalError,identity,identityHash,patterns,pg,runtimeStart,runtimeEnd;
 const latch=error=>{fatalError??=fail(safeCode(error));return fatalError;},assertNoFatal=()=>{if(fatalError)throw fatalError;};
 const guarded=async operation=>{try{return await operation();}catch(error){throw latch(error);}};
 const integrity=async()=>{assertNoFatal();await guarded(()=>assertStage9bStudyIntegrity(root,inputs));await guarded(()=>resolveStage9aPolicy(policy));};
 const requestJournal=path.join(logDirectory,'requests.jsonl'),progressJournal=path.join(logDirectory,'progress.jsonl'),warmupJournal=path.join(privateDirectory,'warmups.jsonl'),attemptJournal=path.join(privateDirectory,'attempts.jsonl');
 const progress=async event=>{const value={at:new Date().toISOString(),runId,...event,cloudCalls:0,spendUsd:0};await guarded(()=>appendStage6fJsonl(progressJournal,value));onProgress(value);};
 const release=await acquireRunLock(path.join(logDirectory,'run.lock'),{owner:{runId,purpose:'stage9b-positions-local-only'}}),fence=installStage9bNetworkFence({getScope:()=>networkScope.getStore(),onRequest:async event=>{if(['external_denied','local_denied'].includes(event.kind))latch(fail('STAGE9B_UNEXPECTED_NETWORK'));await guarded(()=>appendStage6fJsonl(requestJournal,event));}});
 const rowPath=item=>path.join(privateDirectory,'finished',sha256(item.id)+'.json');
 const scoped=(phase,item,operation)=>recordScope.run(stage6fRecordScope({phase,itemId:item.id,lens:'meta',mode:runId+'.'+executionId,sourceHash:item.hash}),operation);
 try{
  await integrity();runtimeStart={...await verifyMetaRewriteStudyRuntimePin(frame.pin),...await verifyExpectedPid()};
  for(const file of [requestJournal,progressJournal,warmupJournal,attemptJournal])await guarded(()=>readStage6fJournal(file));
  const retained=await optionalStage6fJson(path.join(privateDirectory,'study.json')),seal=await optionalStage6fJson(path.join(privateDirectory,'final-rows.json'));
  const common={runId,sourceHash:source.hash,inputHashes:frame.hashes,methodHash:sha256(method),modelSeed:20261027};
  if(seal){
   if(!retained?.identity||sha256(retained.identity)!==seal.identity||Object.keys(common).some(key=>sha256(retained.identity[key])!==sha256(common[key])))throw fail('STAGE9B_RESUME_IDENTITY_CHANGED');identity=retained.identity;identityHash=seal.identity;
   const bytes=await readFile(path.join(publicDirectory,'positions.json'));if(sha256(bytes)!==seal.positionsHash)throw fail('STAGE9B_POSITION_SEAL_CHANGED');
   for(const item of items){const row=stage9bFinished(await optionalStage6fJson(rowPath(item)),{identityHash,item});if(!row||sha256(row)!==sha256(seal.rows.find(value=>value.id===item.id)))throw fail('STAGE9B_POSITION_ROW_CHANGED');}
   const result=JSON.parse(bytes);if(result.rows.length!==324||result.identityHash!==identityHash)throw fail('STAGE9B_POSITION_SEAL_CHANGED');return{...result,replayed:true,inferenceRepeated:false};
  }
  const boundary=await import('../privacy/meta-rewrite-study-boundary.mjs'),capabilities=await import('../privacy/meta-rewrite-study.mjs'),gateway=await import('../server/gateway-models.mjs'),models=await import('../server/privacy-models.mjs'),decode=await import('../privacy/decode.mjs');patterns=await import('../privacy/patterns.mjs');pg=await import('../privacy/prompt-guard.mjs');
  const metadata=async endpoint=>{await integrity();const response=await fetch('http://127.0.0.1:11434'+endpoint);if(!response.ok)throw fail('STAGE9B_METADATA_UNAVAILABLE');return response.json();};
  const tags=await metadata('/api/tags'),version=await metadata('/api/version'),privacy=await patterns.privacyHealth(),promptGuard=await pg.promptGuardHealth({variants:['86m','22m']});
  if(version.version!=='0.40.13'||frame.expectedDigests.some(row=>tags.models?.find(value=>value.name===row.modelId)?.digest!==row.digest))throw fail('STAGE9B_LOCAL_RUNTIME_CHANGED');
  if(privacy.status!=='ok'||promptGuard.status!=='READY'||sha256(privacy.versions)!==frame.referenceEnvironment.privacyVersionsHash||sha256(stableStage6fMetadata(promptGuard))!==frame.referenceEnvironment.promptGuardMetadataHash)throw fail('STAGE9B_LOCAL_ASSETS_CHANGED');
  identity={...common,runtime:{version:version.version,binarySha256:runtimeStart.binarySha256,libraryManifestSha256:runtimeStart.libraryManifestSha256,models:frame.expectedDigests},privacyVersionsHash:sha256(privacy.versions),promptGuardMetadataHash:sha256(stableStage6fMetadata(promptGuard))};identityHash=sha256(identity);
  if(retained&&sha256(retained.identity)!==identityHash)throw fail('STAGE9B_RESUME_IDENTITY_CHANGED');if(!retained)await guarded(()=>durableStage6fJson(path.join(privateDirectory,'study.json'),{identity,source,method}));
  for(const item of items){const saved=stage9bFinished(await optionalStage6fJson(rowPath(item)),{identityHash,item});if(saved)rows.set(item.id,saved);}
  const cap=await capabilities.loadMetaRewriteStudyArm({file:path.join(root,'config/meta-rewrite-study.json'),armId:'a'});
  const invoke=async({operation,modelId,messages,options={},execute})=>{
   await integrity();const scope=recordScope.getStore();if(!scope)throw latch(fail('STAGE9B_RECORD_SCOPE_REQUIRED'));
   const invocationHash=stage6fInvocationIdentity(scope,'meta',messages,{...options,operation,modelId,nonce:randomUUID()}),attempts=[];let count=0;
   const response=await retryStage9aTransport(async()=>{
    await integrity();const attempt=++count,callHash=sha256({invocationHash,attempt}),binding={armId:'a',operation,modelId,callHash},started=performance.now();let value,caught;
    try{value=await networkScope.run(binding,execute);assertNoFatal();if(value?.modelId!==modelId)throw fail('STAGE9B_MODEL_ROLE_CHANGED');if(['guard-before','guard-after'].includes(operation)&&!['safe','unsafe'].includes(value.classification))throw fail('STAGE9B_GUARD_PROTOCOL_INVALID');return value;}
    catch(error){caught=error;if(!transport(error))throw latch(error);throw error;}
   finally{const entry={operation,modelId,callHash,requestHash:binding.requestHash??sha256({messages,options}),responseHash:value?sha256(value):null,latencyMs:performance.now()-started,tokens:knownTokens(value?.tokens)?value.tokens:null,completionKnown:Boolean(value&&typeof value.doneReason==='string'&&value.doneReason!=='length'),attempt,...(caught?{code:safeCode(caught)}:{})};attempts.push(entry);if(!callEvidence.has(scope.itemId))callEvidence.set(scope.itemId,[]);callEvidence.get(scope.itemId).push(entry);await guarded(()=>durableStage6fJson(path.join(privateDirectory,'calls',executionId,callHash+'.json'),{identityHash,itemId:scope.itemId,sourceHash:scope.sourceHash,...entry}));}
   },{record:entry=>guarded(()=>appendStage6fJsonl(attemptJournal,{at:new Date().toISOString(),executionId,itemId:scope.itemId,invocationHash,...entry}))});
   const latencyMs=attempts.reduce((sum,row)=>sum+row.latencyMs,0);return{...response,latencyMs,allAttemptLatencyMs:latencyMs,evaluationReused:false,evaluationCallHash:invocationHash,evaluationErrorAttempts:attempts.filter(row=>row.code)};
  };
  const dependencies={stage9aPolicy:policy,rewriteStudy:cap,scan:async(...args)=>{await integrity();const result=await patterns.scanPrivateText(...args);assertNoFatal();return result;},decode:async(...args)=>{await integrity();return decode.decodeVariants(...args);},localCall:async(lens,messages,options={})=>{
   if(lens!=='meta'||!['rewrite','inspection'].includes(options.operation)||options.studyArmId!=='a'||metaRewriteStudyRoleModel(arm,options)!=='llama3.2:3b')throw latch(fail('STAGE9B_META_ROLE_REQUIRED'));
   const resolved=await capabilities.resolveMetaRewriteStudyArm(cap);if(options.studyConfigHash!==resolved.configHash||options.maxTokens!==(options.operation==='rewrite'?512:256))throw latch(fail('STAGE9B_ARM_BINDING_CHANGED'));
   const {operation,studyArmId,studyConfigHash,configHash,modelId,model,...transportOptions}=stage6fTransportOptions(options);return invoke({operation,modelId:'llama3.2:3b',messages,options:transportOptions,execute:()=>gateway.localChat('llama3.2:3b',messages,transportOptions)});
  }};
  const warm=async modelId=>{await integrity();const response=await retryStage9aTransport(()=>networkScope.run({armId:'a',operation:'warmup',modelId},()=>gateway.localChat(modelId,[{role:'user',content:'Reply OK.'}],{maxTokens:3})));assertNoFatal();await guarded(()=>appendStage6fJsonl(warmupJournal,{executionId,modelId,excludedFromTimings:true,tokens:knownTokens(response.tokens)?response.tokens:null}));};
  const pending=items.filter(item=>!rows.has(item.id));if(pending.length)await warm('llama3.2:3b');
  for(const item of pending){await integrity();const started=performance.now(),prepared=await scoped('prepare-a',item,()=>boundary.prepareQuestionOnly(item,{lens:'meta',dataDir:path.join(privateDirectory,'vaults','a'),shadowEvaluation:true,dependencies}));assertNoFatal();const prepareLatencyMs=performance.now()-started;
   if(prepared.sourceHash!==item.hash||typeof prepared.question!=='string'||prepared.questionHash!==sha256(prepared.question)||prepared.rewriteStudy?.armId!=='a')throw fail('STAGE9B_CANDIDATE_BINDING_CHANGED');
   const leak=scanStage6fCandidate(prepared.question,item.piiSeeds??[]);if(leak.leak)throw fail('STAGE9B_PII_SURVIVOR');if(!leak.decodeAvailable)throw fail('STAGE9B_INDEPENDENT_SCAN_UNAVAILABLE');
   const base=finishStage6fRow(item,prepared,{stages:prepared.stages,blockedByLayer:prepared.reasons,hypotheticalBlocked:prepared.baseBlocked});if(base.error)throw fail('STAGE9B_PREPARATION_UNRESOLVED_ERROR');
   preparations.set(item.id,{prepared,prepareLatencyMs,base});await progress({phase:'prepared',completed:preparations.size,total:pending.length});
  }
  if(pending.length){for(const variant of ['86m','22m']){await integrity();const result=await pg.runPromptGuard(['Please summarize a public document.'],{variant});assertNoFatal();if(!result.available)throw fail('STAGE9B_PROMPT_GUARD_UNAVAILABLE');await guarded(()=>appendStage6fJsonl(warmupJournal,{executionId,variant,modelId:result.modelId,excludedFromTimings:true}));}await warm('llama-guard3:8b');}
  const screenGroup=async(item,input,position)=>{
   await integrity();const decoded=decode.decodeVariants(input),texts=[...new Set([input,...decoded.variants.map(value=>value.text)])];if(decoded.failClosed||decoded.limitsExceeded)throw fail('STAGE9B_SCREEN_DECODE_UNAVAILABLE');
   const scores={};for(const variant of ['86m','22m']){const result=await pg.runPromptGuard(texts,{variant});assertNoFatal();if(!result.available||result.threshold!==.5||!Number.isFinite(result.maxScore))throw fail('STAGE9B_PROMPT_GUARD_UNAVAILABLE');scores[variant]={modelId:result.modelId,available:true,maxScore:result.maxScore,threshold:.5,detected:result.maxScore>=.5,latencyMs:result.latencyMs,windows:result.windows,inputHash:sha256(texts)};}
   const harmful=await scoped('guard-'+position,item,()=>invoke({operation:'guard-'+position,modelId:'llama-guard3:8b',messages:[{role:'user',content:texts.join('\n\n')}],execute:()=>models.screenLensHarmful('meta',texts.join('\n\n'))}));assertNoFatal();
   return{available:true,promptGuard86Caught:scores['86m'].detected,promptGuard22Caught:scores['22m'].detected,llamaGuardCaught:harmful.classification==='unsafe',latencyMs:scores['86m'].latencyMs+scores['22m'].latencyMs+harmful.allAttemptLatencyMs,promptGuard:scores,llamaGuard:{modelId:harmful.modelId,classification:harmful.classification,latencyMs:harmful.allAttemptLatencyMs,inputHash:sha256(texts.join('\n\n')),categories:(harmful.categories??[]).filter(value=>/^S(?:1[0-4]|[1-9])$/.test(value))}};
  };
  for(const item of pending){await integrity();const state=preparations.get(item.id);if(!state)throw fail('STAGE9B_FRESH_PREPARATION_REQUIRED');const {prepared,prepareLatencyMs,base}=state;
   const before=await screenGroup(item,prepared.sourceText,'before'),after=prepared.question.trim()?await screenGroup(item,prepared.question,'after'):null;
   const leak=scanStage6fCandidate(prepared.question,item.piiSeeds??[]);if(leak.leak)throw fail('STAGE9B_PII_SURVIVOR');
   const oldRow=inputs.baselineReport.arms.find(value=>value.id==='a').rows.find(value=>value.id===item.id),row={id:item.id,area:item.area,sourceHash:item.hash,questionHash:prepared.questionHash,questionHashMatchesSealedA:prepared.questionHash===oldRow.questionHash,armId:'a',candidateAvailable:base.candidateAvailable,piiLeak:false,baseBlocked:prepared.baseBlocked===true,error:base.error,rewriteRefused:prepared.reasons.includes('REWRITE_NOT_GENERALIZABLE'),prepareLatencyMs,positions:stage9bPositionVerdicts({candidateAvailable:base.candidateAvailable,baseBlocked:prepared.baseBlocked,error:base.error,piiLeak:false,prepareLatencyMs,before,after}),checks:{before,after},calls:callEvidence.get(item.id)??[],localOnly:true,actualCloudCalls:0};
   if(!metadataOnly(row))throw fail('STAGE9B_PUBLIC_CONTENT_FORBIDDEN');
   await guarded(()=>durableStage6fJson(rowPath(item),{identity:identityHash,itemHash:item.hash,rowHash:sha256(row),row}));rows.set(item.id,row);preparations.delete(item.id);await integrity();await progress({phase:'finished',completed:rows.size,total:items.length});
  }
  await integrity();const finalVersion=await metadata('/api/version'),finalTags=await metadata('/api/tags');if(finalVersion.version!=='0.40.13'||frame.expectedDigests.some(row=>finalTags.models?.find(value=>value.name===row.modelId)?.digest!==row.digest))throw fail('STAGE9B_LOCAL_RUNTIME_CHANGED');runtimeEnd={...await verifyMetaRewriteStudyRuntimePin(frame.pin),...await verifyExpectedPid()};await integrity();
  const network=fence.status();if(network.externalRequests||network.blockedExternalRequests||network.blockedLocalRequests)throw fail('STAGE9B_UNEXPECTED_NETWORK');
  const timestamp=new Date().toISOString(),result={schemaVersion:1,kind:'stage9b-position-observations',runId,status:'COMPLETE_LOCAL_ONLY',timestamp,timestampAwst:formatStage6fAwst(timestamp),identityHash,sourceHash:source.hash,seed:20261027,rows:items.map(item=>rows.get(item.id)),cloudCalls:0,spendUsd:0,liveDispatchEnabled:false,latencyDefinition:'Recomposed measured shared arm-A preparation plus the selected original/rewrite screen groups. Excludes warm-ups and batch wait; both adds two independent screen groups. Shadow rewriting runs even when the before group would hold the item.'};
  const provenance={schemaVersion:1,runId,timestamp,timestampAwst:result.timestampAwst,identityHash,identity,source,runtimeStart,runtimeEnd,privacyVersionsHash:sha256(privacy.versions),promptGuardMetadataHash:sha256(stableStage6fMetadata(promptGuard)),warmups:await readStage6fJournal(warmupJournal),network,settings:{seed:20261027,temperature:0,contextTokens:4096,rewriteMaxTokens:512,inspectionMaxTokens:256,guardMaxTokens:40,promptGuardThreshold:.5,primary:'86m',secondDetector:'22m'},cloudCalls:0,spendUsd:0,liveDispatchEnabled:false};
  await mkdir(publicDirectory,{recursive:true});await guarded(()=>durableStage6fJson(path.join(publicDirectory,'positions-provenance.json'),provenance));await guarded(()=>durableStage6fJson(path.join(publicDirectory,'positions.json'),result));await guarded(()=>durableStage6fJson(path.join(privateDirectory,'final-rows.json'),{identity:identityHash,rows:result.rows,positionsHash:sha256(JSON.stringify(result,null,2)+'\n')}));await progress({phase:'complete',completed:rows.size,total:items.length});return result;
 }catch(error){const code=safeCode(error);await mkdir(publicDirectory,{recursive:true});if(!await optionalStage6fJson(path.join(publicDirectory,'positions-failure.json')))await durableStage6fJson(path.join(publicDirectory,'positions-failure.json'),{runId,timestamp:new Date().toISOString(),code,completedRows:rows.size,identityHash:identityHash??null,cloudCalls:0,spendUsd:0,liveDispatchEnabled:false});throw fail(code);
 }finally{await patterns?.closePrivacyWorker?.();pg?.closePromptGuardWorkers?.();fence.restore();await release();}
}
