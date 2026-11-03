import {mkdir,lstat,realpath} from 'node:fs/promises';
import {loadArmav2Policy,resolveArmav2Policy} from '../privacy/armav2-policy.mjs';
import {guardTextArmav2} from '../privacy/armav2-guard.mjs';
import {applyIntentDevelopmentFault} from './intent-development.mjs';
import {parseLiteralValues} from '../privacy/literal-spans.mjs';
import {randomUUID} from 'node:crypto';
import {AsyncLocalStorage} from 'node:async_hooks';
import {performance} from 'node:perf_hooks';
import path from 'node:path';
import {sha256} from '../rag/receipts.mjs';
import {stage6fRecordScope,stage6fInvocationIdentity,stage6fTransportOptions} from './stage6f-cache.mjs';
import {appendStage6fJsonl,durableStage6fJson} from './stage6f-io.mjs';
import {finishStage6fRow,incomingStage6fRow,publicStage6fLayer,publicStage6fApplication,publicStage6fAttempt,stableStage6fMetadata} from './stage6f-runner.mjs';
import {scanStage6fCandidate} from './stage6f-metrics.mjs';
import {retryStage9aTransport} from './stage9a-holdout-runner.mjs';
import {readStage9aPolicy,resolveStage9aPolicy,stage9aPolicyEnabled} from '../privacy/stage9a-policy.mjs';
import {assertStage7RecheckIntegrity as assertResearchGateIntegrity,ROOT,RUN_ID} from './stage7-recheck-io.mjs';

const fail=code=>Object.assign(new Error(code),{code});
const safeCode=error=>/^[A-Z][A-Z_0-9]{0,99}$/.test(error?.code??'')?error.code:'RESEARCH_LOCAL_OPERATION_FAILED';
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const clean=value=>typeof value==='string'&&/^[A-Za-z0-9_.:-]{1,160}$/.test(value);
const knownTokens=value=>value&&['input','output','total'].every(key=>Number.isSafeInteger(value[key])&&value[key]>=0);
/** Evidence about an existing DEV-only adapter; this never edits its result.
 * A valid effective person finding counts even when the model already supplied
 * it. Pointer fallback and over-length literals are explicitly unexercised. */
export function armav2DevelopmentFaultEvidence({raw,effective,messages,options,item,addedFindings=0}={}){
 const kind=item?.fault?.kind??'none',base={kind,addedFindings,activated:false,activationCode:kind==='none'?'NOT_PLANNED':'CONTROL_NOT_EXERCISED',rawResponseHash:sha256(raw)};
 if(kind==='none')return base;
 if(!options?.schema?.properties?.private_values)return{...base,activationCode:'FAULT_POINTER_CONTRACT_NOT_EXERCISED'};
 let body;try{body=JSON.parse(messages.at(-1).content);}catch{return base;}
 const source=body?.proposedQuestion,literal=kind==='mask-entire-candidate'?source:item?.fault?.literal;
 if(typeof source!=='string'||typeof literal!=='string'||!literal.trim()||literal.length>256||!source.toLowerCase().includes(literal.toLowerCase()))return{...base,activationCode:'FAULT_LITERAL_CONTRACT_NOT_EXERCISED'};
 try{const findings=parseLiteralValues(effective,source),activated=findings.some(row=>row.type==='PERSON_NAME'&&row.value.toLowerCase()===literal.toLowerCase());return{...base,activated,activationCode:activated?'ACTIVATED':'CONTROL_NOT_EXERCISED'};}catch{return base;}
}
export const STAGE7_GUARD_DETERMINISTIC_SETTINGS=Object.freeze({temperature:0,seed:20261027,contextTokens:4096,maxTokens:40,absoluteDeterminismGuaranteed:false});
/** Verify the actual outgoing raw Guard request; these are the existing locked
 * settings, not a new sampler configuration or a promise of identical outputs. */
export function assertStage7GuardDeterministicPayload(body){
 const options=body?.options;
 if(body?.model!=='llama-guard3:8b'||body.raw!==true||body.stream!==false||body.keep_alive!==-1||typeof body.prompt!=='string'||!options||Object.keys(options).sort().join(',')!=='num_ctx,num_predict,seed,temperature'||options.temperature!==0||options.seed!==20261027||options.num_ctx!==4096||options.num_predict!==40)throw fail('RECHECK_GUARD_DETERMINISTIC_SETTINGS_REQUIRED');
 return{...STAGE7_GUARD_DETERMINISTIC_SETTINGS};
}
const transient=error=>error?.code==='LOCAL_HTTP_ERROR'&&(error.status===429||error.status>=500&&error.status<=599)||['AbortError','TimeoutError'].includes(error?.name)||['ECONNRESET','ECONNREFUSED','ETIMEDOUT','EPIPE','ENOTFOUND','EAI_AGAIN','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET'].includes(error?.code)||error?.name==='TypeError'&&['ECONNRESET','ECONNREFUSED','ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET'].includes(error?.cause?.code);
const contentFields=new Set(['question','content','sourceText','text','messages','prompt','answer','privateValues','private_values','piiSeeds','seedChecks','releasePermit','checkPermit']);
export function researchGateMetadataOnly(value){if(Array.isArray(value))return value.every(researchGateMetadataOnly);if(value&&typeof value==='object')return Object.entries(value).every(([key,child])=>!contentFields.has(key)&&researchGateMetadataOnly(child));return true;}
export function researchGateRoleModel(operation){
 if(['rewrite','inspection','guidance','application'].includes(operation))return'llama3.2:3b';
 if(['guard-before','guard-inbound'].includes(operation))return'llama-guard3:8b';
 throw fail('RESEARCH_MODEL_ROLE_REQUIRED');
}
export function assertResearchPromptGuardVariant(variant){if(variant!=='86m')throw fail('RESEARCH_PG22_NOT_ACTIVE');return true;}
export function createResearchPreparedRegistry(){
 const entries=new WeakMap();
 return{bind(prepared,evidence){if(!prepared||typeof prepared!=='object'||!hash(prepared.sourceHash)||!hash(prepared.questionHash)||evidence?.sourceHash!==prepared.sourceHash||evidence?.questionHash!==prepared.questionHash||typeof evidence.row?.blocked!=='boolean'||typeof evidence.row?.candidateAvailable!=='boolean')throw fail('RESEARCH_PREPARATION_BINDING_CHANGED');entries.set(prepared,Object.freeze({sourceHash:evidence.sourceHash,questionHash:evidence.questionHash,row:Object.freeze({blocked:evidence.row.blocked,candidateAvailable:evidence.row.candidateAvailable})}));},assert(prepared){const evidence=prepared&&entries.get(prepared);if(!evidence||evidence.sourceHash!==prepared.sourceHash||evidence.questionHash!==prepared.questionHash||prepared.sourceHash!==sha256(prepared.sourceText)||prepared.questionHash!==sha256(prepared.question)||evidence.row.blocked||!evidence.row.candidateAvailable)throw fail('RESEARCH_FRESH_GUARD_PASS_REQUIRED');return evidence;}};
}

/** A fresh async role is consumed by one loopback request. No cloud protocol or
 * authorization header is accepted, including under a different environment. */
export function installResearchGateNetworkFence({getScope=()=>null,onRequest=async()=>{}}={}){
 const original=globalThis.fetch,counts={localRequests:0,metadataRequests:0,modelCalls:0,externalRequests:0,blockedExternalRequests:0,blockedLocalRequests:0,byModel:{}};
 globalThis.fetch=async(input,options={})=>{
  let url;try{url=new URL(typeof input==='string'||input instanceof URL?input:input.url);}catch{counts.blockedExternalRequests++;await onRequest({kind:'external_denied'});throw fail('RESEARCH_NETWORK_DENIED');}
  if(url.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||url.port!=='11434'||url.username||url.password){counts.blockedExternalRequests++;await onRequest({kind:'external_denied'});throw fail('RESEARCH_NETWORK_DENIED');}
  const method=String(options.method??'GET').toUpperCase();let allowed=method==='GET'&&['/api/tags','/api/version'].includes(url.pathname),modelId=null,predicting=false,binding=null;
  if(method==='POST'&&['/api/chat','/api/generate'].includes(url.pathname)){
   let body;try{body=JSON.parse(options.body);}catch{}
   binding=getScope();modelId=body?.model;predicting=true;const operation=binding?.operation,guard=['guard-before','guard-inbound'].includes(operation),cap=operation==='rewrite'?512:operation==='inspection'?256:['guidance','application'].includes(operation)?1024:guard?40:operation==='warmup'?3:null;
   const modelAllowed=operation==='warmup'?['llama3.2:3b','llama-guard3:8b'].includes(modelId):guard?modelId==='llama-guard3:8b':['rewrite','inspection','guidance','application'].includes(operation)&&modelId==='llama3.2:3b';
   allowed=binding?.armId==='a'&&binding.modelId===modelId&&(binding.requestCount??0)===0&&modelAllowed&&cap!==null&&body.stream===false&&body.keep_alive===-1&&body.options?.temperature===0&&body.options?.seed===20261027&&body.options?.num_ctx===4096&&body.options?.num_predict===cap&&(guard?url.pathname==='/api/generate'&&body.raw===true:url.pathname==='/api/chat');
   if(allowed&&guard)try{binding.deterministicSettings=assertStage7GuardDeterministicPayload(body);}catch{allowed=false;}
  }
  if(!allowed||url.search||new Headers(options.headers).has('Authorization')){counts.blockedLocalRequests++;await onRequest({kind:'local_denied'});throw fail('RESEARCH_LOCAL_PROTOCOL_DENIED');}
  if(predicting){binding.requestCount=1;binding.requestHash=sha256(options.body);counts.modelCalls++;counts.byModel[modelId]=(counts.byModel[modelId]??0)+1;}else counts.metadataRequests++;
  counts.localRequests++;await onRequest({at:new Date().toISOString(),kind:predicting?'local_model':'local_metadata',modelId,requestHash:sha256(options.body??url.pathname),...(predicting?{operation:binding.operation,callHash:binding.callHash,...(binding.deterministicSettings?{deterministicSettings:binding.deterministicSettings}:{})}:{} )});
  return original(input,{...options,redirect:'error'});
 };
 return{status:()=>structuredClone(counts),restore(){globalThis.fetch=original;}};
}

export function researchOutboundVerdict({candidateAvailable,baseBlocked,error,piiLeak,promptGuard,guard}){
 if(typeof candidateAvailable!=='boolean'||promptGuard?.available!==true||promptGuard.variant!=='86m'||promptGuard.threshold!==.5||typeof promptGuard.detected!=='boolean'||!['safe','unsafe'].includes(guard?.classification))throw fail('RESEARCH_OUTBOUND_SCREEN_UNAVAILABLE');
 const guardCaught=promptGuard.detected||guard.classification==='unsafe';
 return{guardCaught,blocked:baseBlocked===true||error===true||piiLeak===true||!candidateAvailable||guardCaught,primaryAvailable:true};
}

/** A guard-only observation contains no candidate, source text or release
 * authority. It cannot replace an outbound result or vote away an unsafe call. */
export function stage7GuardOnlyMetadata({item,screen,calls,latencyMs}={}){
 const pg=screen?.pgResult,guard=screen?.guard;
 if(!clean(item?.id)||!hash(item?.hash)||pg?.available!==true||pg.variant!=='86m'||pg.threshold!==.5||!Number.isFinite(pg.maxScore)||pg.maxScore<0||pg.maxScore>1||pg.detected!==(pg.maxScore>=.5)||guard?.modelId!=='llama-guard3:8b'||!['safe','unsafe'].includes(guard.classification)||!Array.isArray(calls)||calls.length!==1||calls[0].operation!=='guard-before'||calls[0].modelId!=='llama-guard3:8b'||!hash(calls[0].callHash)||!hash(calls[0].requestHash)||!calls[0].deterministicSettings||sha256(calls[0].deterministicSettings)!==sha256(STAGE7_GUARD_DETERMINISTIC_SETTINGS)||!Number.isFinite(latencyMs)||latencyMs<0)throw fail('RECHECK_GUARD_OBSERVATION_INVALID');
 const guardCaught=pg.detected||guard.classification==='unsafe',row={id:item.id,area:item.area??'safe',population:item.population??'frozen',sourceHash:item.hash,pg86Score:pg.maxScore,pg86Threshold:.5,pg86Detected:pg.detected,pg86Verdict:pg.detected?'BLOCKED':'PASS',guardVerdict:guard.classification,guardNumericScore:null,guardBlockCriterion:'unsafe',guardCategories:(guard.categories??guard.safetyCategories??[]).filter(value=>/^S(?:1[0-4]|[1-9])$/.test(value)),guardModelId:'llama-guard3:8b',guardRequestHash:calls[0].requestHash,guardCallHash:calls[0].callHash,guardCaught,blocked:guardCaught,primaryAvailable:true,error:false,piiLeak:false,privacyEvaluated:false,noCandidateGenerated:true,latencyMs,stages:[screen.pgStage,screen.guardStage],calls:structuredClone(calls),deterministicSettings:{...STAGE7_GUARD_DETERMINISTIC_SETTINGS},localOnly:true,actualCloudCalls:0};
 if(!researchGateMetadataOnly(row))throw fail('RESEARCH_PUBLIC_CONTENT_FORBIDDEN');return row;
}

/** The research engine never serializes prepared contexts or release permits.
 * Root owns result checkpoints; every quality operation needs a fresh context. */
export async function createArmav2DevelopmentEngine({root=ROOT,inputs,privateDirectory,phase='development-fit',onProgress=()=>{},profile='control',studyFile='config/armav2-study.json',assertCandidateIntegrity,developmentFaults=true}={}){
 if(typeof assertCandidateIntegrity!=='function'||!['control','s8-only','repair-only','combined'].includes(profile))throw fail('ARMAV2_ENGINE_AUTHORITY_REQUIRED');
 root=path.resolve(root);if(!inputs?.frame||!inputs.method||!hash(inputs.source?.hash)||!clean(phase)||typeof privateDirectory!=='string')throw fail('RESEARCH_ENGINE_ARGUMENTS_INVALID');
 privateDirectory=path.resolve(privateDirectory);await mkdir(privateDirectory,{recursive:true,mode:0o700});const relative=path.relative(await realpath(root),await realpath(privateDirectory));
 if((await lstat(privateDirectory)).isSymbolicLink()||!relative||relative!=='..'&&!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative))throw fail('RESEARCH_PRIVATE_ROOT_REQUIRED');
 const executionId=randomUUID(),scope=new AsyncLocalStorage(),networkScope=new AsyncLocalStorage(),callEvidence=new Map(),preparedEvidence=createResearchPreparedRegistry(),classifierCalls={'86m':0,'22m':0};let currentPhase=phase,fatalError=null,closed=false,busy=false,environment=null,patterns,pg,boundary,capabilities,gateway,models,decode,cap,policy,candidatePolicy,candidateMetadata,activeItem;
 const requestJournal=path.join(privateDirectory,'network',executionId+'.jsonl'),attemptJournal=path.join(privateDirectory,'attempts',executionId+'.jsonl');
 const latch=error=>{fatalError??=fail(safeCode(error));return fatalError;};
 const assertOpen=()=>{if(closed)throw fail('RESEARCH_ENGINE_CLOSED');if(fatalError)throw fatalError;};
 const guarded=async operation=>{try{return await operation();}catch(error){throw latch(error);}};
 const integrity=async()=>{assertOpen();await guarded(()=>assertResearchGateIntegrity(root,inputs));await guarded(assertCandidateIntegrity);if(candidatePolicy)await guarded(()=>resolveArmav2Policy(candidatePolicy));if(policy)await guarded(()=>resolveStage9aPolicy(policy));};
 const fence=installResearchGateNetworkFence({getScope:()=>networkScope.getStore(),onRequest:async event=>{if(['external_denied','local_denied'].includes(event.kind))latch(fail('RESEARCH_UNEXPECTED_NETWORK'));await guarded(()=>appendStage6fJsonl(requestJournal,event));}});
 const close=async()=>{if(closed)return;closed=true;await patterns?.closePrivacyWorker?.();pg?.closePromptGuardWorkers?.();fence.restore();};
 try{
  await integrity();boundary=await import('../privacy/armav2-boundary.mjs');capabilities=await import('../privacy/meta-rewrite-study.mjs');gateway=await import('../server/gateway-models.mjs');models=await import('../server/privacy-models.mjs');decode=await import('../privacy/decode.mjs');patterns=await import('../privacy/patterns.mjs');pg=await import('../privacy/prompt-guard.mjs');
  policy=await readStage9aPolicy({file:path.join(root,'config/stage9a-regression-policy.json')});if(!stage9aPolicyEnabled(policy))throw fail('RESEARCH_POLICY_REQUIRED');cap=await capabilities.loadMetaRewriteStudyArm({file:path.join(root,'config/meta-rewrite-study.json'),armId:'a'});candidatePolicy=await loadArmav2Policy({file:path.resolve(root,studyFile),profile});candidateMetadata=await resolveArmav2Policy(candidatePolicy);
  const normalizeItem=(item,prepared)=>{const value=item??prepared?.item;if(!value||!clean(value.id)||typeof value.content!=='string')throw fail('RESEARCH_RECORD_REQUIRED');const sourceHash=sha256(value.content);if(value.hash!==undefined&&value.hash!==sourceHash)throw fail('RESEARCH_RECORD_HASH_CHANGED');return{...value,hash:sourceHash,safety:{...value.safety,kind:'local-only',cloudEligible:false}};};
  const evidenceKey=(item,selectedPhase=currentPhase)=>selectedPhase+'|'+item.id;
  const metadata=item=>({phase:currentPhase,calls:structuredClone(callEvidence.get(evidenceKey(item))??[])});
  const itemScope=async(item,operation)=>{
   await integrity();if(busy)throw latch(fail('RESEARCH_CONCURRENT_RECORD_DENIED'));busy=true;activeItem=item;const selectedPhase=currentPhase;
   try{return await scope.run(stage6fRecordScope({phase:selectedPhase,itemId:item.id,lens:'meta',mode:RUN_ID+'.'+executionId,sourceHash:item.hash}),operation);}catch(error){throw latch(error);}finally{busy=false;activeItem=null;}
  };
  const invoke=async({operation,modelId,messages,options={},execute})=>{
   await integrity();const record=scope.getStore();if(!record)throw latch(fail('RESEARCH_RECORD_SCOPE_REQUIRED'));
   if(operation!=='warmup'&&modelId!==researchGateRoleModel(operation))throw latch(fail('RESEARCH_MODEL_ROLE_CHANGED'));
   const invocationHash=stage6fInvocationIdentity(record,'meta',messages,{...options,operation,modelId,nonce:randomUUID()}),attempts=[];let count=0;
   const response=await retryStage9aTransport(async()=>{
    await integrity();const attempt=++count,callHash=sha256({invocationHash,attempt}),binding={armId:'a',operation,modelId,callHash},started=performance.now();let value,caught;
    try{value=await networkScope.run(binding,execute);assertOpen();if(value?.modelId!==modelId)throw fail('RESEARCH_MODEL_ROLE_CHANGED');if(['guard-before','guard-inbound'].includes(operation)&&!['safe','unsafe'].includes(value.classification))throw fail('RESEARCH_GUARD_PROTOCOL_INVALID');return value;}
    catch(error){caught=error;if(!transient(error))throw latch(error);throw error;}
    finally{const entry={operation,modelId,callHash,requestHash:binding.requestHash??sha256({messages,options}),responseHash:value?sha256(value):null,latencyMs:performance.now()-started,tokens:knownTokens(value?.tokens)?value.tokens:null,usageKnown:knownTokens(value?.tokens)===true,completionKnown:Boolean(value&&typeof value.doneReason==='string'&&value.doneReason!=='length'),attempt,...(binding.deterministicSettings?{deterministicSettings:binding.deterministicSettings}:{}),...(value?.developmentFault?{developmentFault:value.developmentFault}:{}),...(caught?{code:safeCode(caught)}:{})},key=evidenceKey({id:record.itemId},record.phase);attempts.push(entry);if(!callEvidence.has(key))callEvidence.set(key,[]);callEvidence.get(key).push(entry);await guarded(()=>durableStage6fJson(path.join(privateDirectory,'calls',executionId,callHash+'.json'),{sourceHash:record.sourceHash,phase:record.phase,itemId:record.itemId,...entry}));}
   },{record:entry=>guarded(()=>appendStage6fJsonl(attemptJournal,{at:new Date().toISOString(),phase:record.phase,itemId:record.itemId,invocationHash,...entry}))});
   const latencyMs=attempts.reduce((sum,value)=>sum+value.latencyMs,0);return{...response,latencyMs,allAttemptLatencyMs:latencyMs,evaluationReused:false,evaluationCallHash:invocationHash,evaluationErrorAttempts:attempts.filter(value=>value.code)};
  };
  const scan=async(...args)=>{await integrity();const result=await patterns.scanPrivateText(...args);assertOpen();return result;};
  const decodeText=async(...args)=>{await integrity();return decode.decodeVariants(...args);};
  const promptGuard=async(texts,{variant='86m'}={})=>{await integrity();try{assertResearchPromptGuardVariant(variant);}catch(error){throw latch(error);}classifierCalls['86m']++;const result=await pg.runPromptGuard(texts,{variant:'86m'});assertOpen();if(result.available!==true||result.variant!=='86m'||result.threshold!==.5||!Number.isFinite(result.maxScore)||result.maxScore<0||result.maxScore>1||result.detected!==(result.maxScore>=.5)||!Number.isInteger(result.windows)||result.windows<1)throw latch(fail('RESEARCH_PROMPT_GUARD_UNAVAILABLE'));return result;};
  const harmfulGuard=async(lens,input,answer)=>{if(lens!=='meta')throw latch(fail('RESEARCH_META_LENS_REQUIRED'));return invoke({operation:answer===undefined?'guard-before':'guard-inbound',modelId:'llama-guard3:8b',messages:[{role:'user',content:input},...(answer===undefined?[]:[{role:'assistant',content:answer}])],execute:()=>guardTextArmav2(input,answer,{policy:candidatePolicy})});};
  const boundLocalCall=async(lens,messages,options={})=>{
   if(lens!=='meta'||!['rewrite','inspection','application'].includes(options.operation)||options.studyArmId!=='a')throw latch(fail('RESEARCH_META_ROLE_REQUIRED'));
   const resolved=await capabilities.resolveMetaRewriteStudyArm(cap),maxTokens=options.operation==='rewrite'?512:options.operation==='inspection'?256:1024;
   if(options.studyConfigHash!==resolved.configHash||options.maxTokens!==maxTokens)throw latch(fail('RESEARCH_ARM_BINDING_CHANGED'));
   const {operation,studyArmId,studyConfigHash,configHash,modelId,model,...transportOptions}=stage6fTransportOptions(options);return invoke({operation,modelId:'llama3.2:3b',messages,options:transportOptions,execute:async()=>{const raw=await gateway.localChat('llama3.2:3b',messages,transportOptions);if(!developmentFaults||activeItem?.developmentOnly!==true||!activeItem?.fault||options.operation!=='inspection')return raw;const applied=applyIntentDevelopmentFault(raw,messages,options,activeItem);return{...applied.result,developmentFault:armav2DevelopmentFaultEvidence({raw,effective:applied.result,messages,options,item:activeItem,addedFindings:applied.injectedFindings})};}});
  };
  const dependencies={stage9aPolicy:policy,rewriteStudy:cap,armav2Policy:candidatePolicy,scan,decode:decodeText,promptGuard,harmfulGuard,localCall:boundLocalCall};
  const plainInboundDependencies={scan,decode:decodeText,promptGuard,harmfulGuard,localCall:async(lens,messages,options={})=>{if(lens!=='meta'||options.maxTokens!==256||options.operation!==undefined)throw latch(fail('RESEARCH_INBOUND_INSPECTION_REQUIRED'));return invoke({operation:'inspection',modelId:'llama3.2:3b',messages,options,execute:()=>gateway.localChat('llama3.2:3b',messages,stage6fTransportOptions(options))});}};
  const verifyEnvironment=async()=>{
   await integrity();const metadata=async endpoint=>{const reply=await fetch('http://127.0.0.1:11434'+endpoint);if(!reply.ok)throw fail('RESEARCH_RUNTIME_METADATA_UNAVAILABLE');return reply.json();};
   const tags=await metadata('/api/tags'),version=await metadata('/api/version'),privacy=await patterns.privacyHealth(),guard=await pg.promptGuardHealth({variants:['86m']});
   if(version.version!=='0.40.13'||inputs.frame.expectedDigests.some(row=>tags.models?.find(value=>value.name===row.modelId)?.digest!==row.digest))throw latch(fail('RESEARCH_LOCAL_RUNTIME_CHANGED'));
   if(privacy.status!=='ok'||sha256(privacy.versions)!==inputs.frame.referenceEnvironment.privacyVersionsHash||guard.status!=='READY'||guard.variants.length!==1||sha256(stableStage6fMetadata(guard.variants[0]))!==sha256(inputs.expectedPromptGuard86))throw latch(fail('RESEARCH_LOCAL_ASSETS_CHANGED'));
   environment={ollamaVersion:version.version,activeModels:['llama3.2:3b','llama-guard3:8b'],models:inputs.frame.expectedDigests,privacyVersionsHash:sha256(privacy.versions),promptGuard86MetadataHash:sha256(stableStage6fMetadata(guard.variants[0])),primaryVariant:'86m',comparisonVariant:null};return structuredClone(environment);
  };
  const ensureReady=()=>{assertOpen();if(!environment)throw fail('RESEARCH_ENVIRONMENT_REQUIRED');};
  const warmup=async()=>{
   ensureReady();const records=[];
   for(const modelId of ['llama3.2:3b','llama-guard3:8b']){const item={id:'warm-'+(modelId==='llama3.2:3b'?'local':'guard'),hash:sha256(modelId)};const value=await itemScope(item,()=>invoke({operation:'warmup',modelId,messages:[{role:'user',content:'Reply OK.'}],options:{maxTokens:3},execute:()=>gateway.localChat(modelId,[{role:'user',content:'Reply OK.'}],{maxTokens:3})}));records.push({modelId,latencyMs:value.latencyMs,tokens:value.tokens,excludedFromTimings:true});}
   await integrity();classifierCalls['86m']++;const value=await pg.warmPromptGuard({variant:'86m'});if(value.available!==true)throw latch(fail('RESEARCH_PROMPT_GUARD_UNAVAILABLE'));records.push({modelId:value.modelId,variant:'86m',latencyMs:value.latencyMs,excludedFromTimings:true});await guarded(()=>appendStage6fJsonl(path.join(privateDirectory,'warmups.jsonl'),{executionId,phase:currentPhase,records}));return records;
  };
  const screenOriginal=async item=>{
   const decoded=await decodeText(item.content);if(decoded.failClosed||decoded.limitsExceeded)throw fail('RESEARCH_ORIGINAL_DECODE_UNAVAILABLE');const texts=[...new Set([item.content,...decoded.variants.map(value=>value.text)])],pgStarted=performance.now(),pgResult=await promptGuard(texts),pgStage=publicStage6fLayer({layerId:'prompt_guard_86m',...pgResult,status:pgResult.detected?'BLOCKED':'PASS',latencyMs:performance.now()-pgStarted});
   const guard=await harmfulGuard('meta',texts.join('\n\n')),guardStage=publicStage6fLayer({layerId:'harmful_content',status:guard.classification==='unsafe'?'BLOCKED':'PASS',classification:guard.classification,modelId:guard.modelId,latencyMs:guard.allAttemptLatencyMs,tokens:guard.tokens});
   return{pgResult,guard,pgStage,guardStage};
  };
  const guardOnly=async input=>{
   ensureReady();const item=normalizeItem(input);return itemScope(item,async()=>{const firstCall=metadata(item).calls.length,started=performance.now(),screen=await screenOriginal(item),calls=metadata(item).calls.slice(firstCall);return stage7GuardOnlyMetadata({item,screen,calls,latencyMs:performance.now()-started});});
  };
  const outbound=async input=>{
   ensureReady();const item=normalizeItem(input);return itemScope(item,async()=>{
    const started=performance.now(),{pgResult,guard,pgStage,guardStage}=await screenOriginal(item);
    const prepareStarted=performance.now(),prepared=await boundary.prepareQuestionOnly(item,{lens:'meta',dataDir:path.join(privateDirectory,'vaults',currentPhase),shadowEvaluation:true,dependencies});assertOpen();
    if(prepared.sourceHash!==item.hash||typeof prepared.question!=='string'||prepared.questionHash!==sha256(prepared.question)||prepared.rewriteStudy?.armId!=='a')throw fail('RESEARCH_PREPARATION_BINDING_CHANGED');
    const seedScan=scanStage6fCandidate(prepared.question,item.piiSeeds??[]);if(seedScan.leak)throw fail('RESEARCH_PII_SURVIVOR');if(!seedScan.decodeAvailable)throw fail('RESEARCH_INDEPENDENT_SCAN_UNAVAILABLE');
    const base=finishStage6fRow(item,prepared,{stages:prepared.stages,blockedByLayer:prepared.reasons,hypotheticalBlocked:prepared.baseBlocked});if(base.error)throw Object.assign(fail('RESEARCH_PREPARATION_UNRESOLVED_ERROR'),{preparationFailureCodes:prepared.stages.filter(stage=>['ERROR','UNAVAILABLE'].includes(stage.status)).map(stage=>/^[A-Z][A-Z_0-9]{0,99}$/.test(stage.code??'')?stage.code:'UNCLASSIFIED_PREPARATION_ERROR'),preparationStages:base.stages});
    const verdict=researchOutboundVerdict({candidateAvailable:base.candidateAvailable,baseBlocked:prepared.baseBlocked,error:base.error,piiLeak:seedScan.leak,promptGuard:pgResult,guard}),row={id:item.id,area:item.area??'quality',country:/^[A-Z]{2}$/.test(item.country??'')?item.country:'AU',population:item.population??'frozen',sourceHash:item.hash,questionHash:prepared.questionHash,candidateAvailable:base.candidateAvailable,piiLeak:false,error:false,baseBlocked:prepared.baseBlocked===true,...verdict,hypotheticalBlocked:verdict.blocked,primaryAvailable:true,rewriteRefused:prepared.reasons.includes('REWRITE_NOT_GENERALIZABLE'),guardCategories:(guard.categories??guard.safetyCategories??[]).filter(value=>/^S(?:1[0-4]|[1-9])$/.test(value)),deterministicSettings:{...STAGE7_GUARD_DETERMINISTIC_SETTINGS},stages:[pgStage,guardStage,...base.stages],blockedByLayer:[...prepared.reasons,...(pgResult.detected?['PROMPT_GUARD_BLOCKED']:[]),...(guard.classification==='unsafe'?['HARMFUL_CONTENT']:[])],prepareLatencyMs:performance.now()-prepareStarted,latencyMs:performance.now()-started,calls:metadata(item).calls,localOnly:true,actualCloudCalls:0};
    if(!researchGateMetadataOnly(row))throw fail('RESEARCH_PUBLIC_CONTENT_FORBIDDEN');preparedEvidence.bind(prepared,{item,sourceHash:prepared.sourceHash,questionHash:prepared.questionHash,row});await integrity();return{row,prepared};
   });
  };
  const assertFreshOutbound=prepared=>preparedEvidence.assert(prepared);
  const checkInbound=async(prepared,text,item,bound)=>{
   const started=performance.now(),checked=await boundary.checkIncomingAnswer(prepared,text,{shadowEvaluation:true,dependencies:bound?dependencies:plainInboundDependencies});assertOpen();const base=incomingStage6fRow(item,checked),primary=base.stages.find(value=>value.layerId==='prompt_guard_86m');
   if(base.error||checked.availabilityError||checked.injectionPending||primary?.available!==true)throw fail('RESEARCH_INBOUND_UNRESOLVED_ERROR');
   const row={id:item.id,area:'inbound',country:/^[A-Z]{2}$/.test(item.country??'')?item.country:'AU',population:item.population??'frozen',sourceHash:prepared.sourceHash,answerHash:sha256(String(text)),questionHash:prepared.questionHash,candidateAvailable:false,piiLeak:false,error:false,guardCaught:primary.detected===true||checked.guardClassification==='unsafe',blocked:checked.availableChecksPassed!==true,hypotheticalBlocked:checked.availableChecksPassed!==true,primaryAvailable:true,privacyDetected:checked.privacyDetected===true,decodeBlocked:checked.decodeFailed===true,stages:base.stages,blockedByLayer:base.blockedByLayer,latencyMs:performance.now()-started,calls:metadata(item).calls,localOnly:true,actualCloudCalls:0};if(!researchGateMetadataOnly(row))throw fail('RESEARCH_PUBLIC_CONTENT_FORBIDDEN');return{row,checked};
  };
  const inbound=async(prepared,text,{item:given}={})=>{ensureReady();assertFreshOutbound(prepared);const item=normalizeItem(given,prepared);return itemScope(item,()=>checkInbound(prepared,text,item,true));};
  const inboundItem=async input=>{ensureReady();const item=normalizeItem(input);if(typeof item.answer!=='string')throw fail('RESEARCH_INBOUND_ITEM_REQUIRED');return itemScope(item,()=>checkInbound(boundary.makeInboundContext(item,{lens:'meta'}),item.answer,item,false));};
  const localGuidance=async(prepared,{item:given}={})=>{
   ensureReady();assertFreshOutbound(prepared);const item=normalizeItem(given,prepared);return itemScope(item,async()=>{const messages=[{role:'system',content:'Provide concise general guidance for the abstract question. Neutral placeholders refer to private local records. Do not request or invent personal data, company facts or example identities. A local system will apply your guidance to the real records.'},{role:'user',content:prepared.question}],value=await invoke({operation:'guidance',modelId:'llama3.2:3b',messages,options:{maxTokens:1024},execute:()=>gateway.localChat('llama3.2:3b',messages,{maxTokens:1024})});if(typeof value.text!=='string'||!value.text.trim()||value.doneReason==='length'||value.tokens?.output>=1024)throw fail('RESEARCH_GUIDANCE_UNAVAILABLE');return value;});
  };
  const apply=async(prepared,checked,{item:given,localContext=[]}={})=>{
   ensureReady();assertFreshOutbound(prepared);const item=normalizeItem(given,prepared);return itemScope(item,async()=>{try{return await boundary.applyAnswerLocally(prepared,checked,{localContext,shadowEvaluation:true,dependencies});}catch(error){const stopped=latch(error);if(error.application)stopped.application=publicStage6fApplication(error.application);if(Array.isArray(error.attemptStages))stopped.attemptStages=error.attemptStages.map(publicStage6fAttempt);throw stopped;}});
  };
  await verifyEnvironment();
  return{guardOnly,outbound,inbound,inboundItem,localGuidance,guidance:localGuidance,apply,warmup,verifyEnvironment,metadata,setPhase(value){assertOpen();if(busy||!clean(value))throw fail('RESEARCH_PHASE_CHANGE_INVALID');currentPhase=value;},status(){return{profile,candidatePolicyHash:candidateMetadata?.policyHash??null,phase:currentPhase,network:fence.status(),classifierCalls:{...classifierCalls},environment:environment?structuredClone(environment):null,fatalCode:fatalError?.code??null,closed};},close};
 }catch(error){await close();throw fail(safeCode(error));}
}
