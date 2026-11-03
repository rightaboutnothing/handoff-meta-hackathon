import {setTimeout as sleep} from 'node:timers/promises';

// Transport policy only. No prompt, classifier, privacy or scoring setting is
// controlled here. SDK retries remain disabled; every attempt uses the paid
// client's fresh checks, reservation, audit and immutable request identity.
export const E2E_RETRY_POLICY=Object.freeze({version:'meta-transient-403-429-v1',maxAttempts:3,retryStatuses:Object.freeze([403,429]),retryDelaysMs:Object.freeze([30000,120000]),metaMinimumIntervalMs:2000,consecutiveMeta403Limit:3,maxFinalMeta403FailureRate:.05,failureRateDenominator:'completed-dispatched-meta-logical-requests',sdkRetries:0});
// An opt-in version: old plans and their timeout behavior remain unchanged.
export const E2E_RETRY_POLICY_V2=Object.freeze({...E2E_RETRY_POLICY,version:'meta-transient-403-429-5xx-timeout-v2',retryStatuses:Object.freeze([403,429,...Array.from({length:100},(_,index)=>500+index)]),retryTimeouts:true});
const controllers=new WeakSet();
const fail=code=>Object.assign(new Error(code),{code});
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const id=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,180}$/.test(value);
const provider=value=>['muse-spark','gemini'].includes(value);
const stopCodes=new Set(['E2E_STAGED_HTTP_403_STREAK','E2E_STAGED_HTTP_403_RATE']);
const storageFailure=caught=>typeof caught?.code==='string'&&/^E2E_[A-Z_0-9]{1,90}$/.test(caught.code)?caught:fail('E2E_AUDIT_UNAVAILABLE');
const matchesPolicy=(value,policy)=>Boolean(value&&Object.keys(value).sort().join(',')===Object.keys(policy).sort().join(',')&&Object.entries(policy).every(([key,expected])=>Array.isArray(expected)?Array.isArray(value[key])&&value[key].length===expected.length&&value[key].every((part,index)=>part===expected[index]):value[key]===expected));
export function canonicalE2eRetryPolicy(value){return matchesPolicy(value,E2E_RETRY_POLICY)?E2E_RETRY_POLICY:matchesPolicy(value,E2E_RETRY_POLICY_V2)?E2E_RETRY_POLICY_V2:null;}
export function isE2eRetryPolicy(value){return canonicalE2eRetryPolicy(value)!==null;}
export function isE2eTimeoutError(error){let current=error,timeout=false;for(let depth=0;depth<6&&current;depth++,current=current.cause){if(current.status===400)return false;if(['APIConnectionTimeoutError','TimeoutError','AbortError'].includes(current.name)||['ETIMEDOUT','ESOCKETTIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT'].includes(current.code))timeout=true;}return timeout;}
export function assertE2eRetryController(controller){if(!controllers.has(controller))throw fail('E2E_RETRY_CONTROLLER_CAPABILITY_REQUIRED');return true;}
function validState(state,{runId,planHash,policy}){
 if(!state||Object.keys(state).sort().join(',')!=='completed,consecutiveMeta403,http,kind,lastMetaActivityAt,planHash,runId,schemaVersion,stop'||state.schemaVersion!==1||state.kind!==policy.version||state.runId!==runId||state.planHash!==planHash||!Number.isSafeInteger(state.consecutiveMeta403)||state.consecutiveMeta403<0||state.consecutiveMeta403>3||!Number.isFinite(state.lastMetaActivityAt)||state.lastMetaActivityAt<0||!Array.isArray(state.http)||!Array.isArray(state.completed)||state.stop!==null&&(!stopCodes.has(state.stop?.code)||!['THREE_CONSECUTIVE_META_403','FINAL_META_403_FAILURE_RATE_ABOVE_5_PERCENT'].includes(state.stop?.reason)||Object.keys(state.stop).sort().join(',')!=='code,reason'))throw fail('E2E_RETRY_STATE_INVALID');
 const seen=new Set();let streak=0;for(const row of state.http){if(!row||Object.keys(row).sort().join(',')!=='httpStatus,provider,requestIdHash'||!hash(row.requestIdHash)||seen.has(row.requestIdHash)||!provider(row.provider)||!Number.isInteger(row.httpStatus)||row.httpStatus<100||row.httpStatus>599)throw fail('E2E_RETRY_STATE_INVALID');seen.add(row.requestIdHash);if(row.provider==='muse-spark')streak=row.httpStatus===403?streak+1:0;if(streak>3)throw fail('E2E_RETRY_STATE_INVALID');}
 if(streak!==state.consecutiveMeta403)throw fail('E2E_RETRY_STATE_INVALID');const completed=new Set();for(const row of state.completed){if(!row||Object.keys(row).sort().join(',')!=='final403,logicalIdHash'||!hash(row.logicalIdHash)||completed.has(row.logicalIdHash)||typeof row.final403!=='boolean')throw fail('E2E_RETRY_STATE_INVALID');completed.add(row.logicalIdHash);}
 const rate=state.completed.length?state.completed.filter(row=>row.final403).length/state.completed.length:0;
 if(streak>=3&&state.stop?.code!=='E2E_STAGED_HTTP_403_STREAK'||rate>.05&&!state.stop||state.stop?.code==='E2E_STAGED_HTTP_403_STREAK'&&streak!==3||state.stop?.code==='E2E_STAGED_HTTP_403_RATE'&&rate<=.05)throw fail('E2E_RETRY_STATE_INVALID');return state;
}
/** Persistence and error-body storage are trusted operator adapters. Raw error
 * content is redacted before that private journal and never enters state,
 * public progress, attempts or checkpoint metadata. */
export function createE2eRetryController({runId,planHash,initialState=null,persistState,on403,redactErrorBody,clock=Date.now,sleepImpl=sleep,policy:E2ePolicy=E2E_RETRY_POLICY}={}){
 if(!id(runId)||!hash(planHash)||typeof persistState!=='function'||typeof on403!=='function'||typeof redactErrorBody!=='function'||typeof clock!=='function'||typeof sleepImpl!=='function')throw fail('E2E_RETRY_CONTROLLER_CONFIGURATION_INVALID');
 const policy=canonicalE2eRetryPolicy(E2ePolicy);if(!policy)throw fail('E2E_RETRY_CONTROLLER_CONFIGURATION_INVALID');
 let state=initialState?structuredClone(validState(initialState,{runId,planHash,policy})):{schemaVersion:1,kind:policy.version,runId,planHash,consecutiveMeta403:0,lastMetaActivityAt:0,http:[],completed:[],stop:null};
 const seen=new Map(state.http.map(row=>[row.requestIdHash,row])),completed=new Map(state.completed.map(row=>[row.logicalIdHash,row]));
 const assertRunning=()=>{if(state.stop)throw fail(state.stop.code);};
 const save=async()=>{try{await persistState(structuredClone(state));}catch(caught){throw storageFailure(caught);}};
 const wait=async(ms,assertArmed)=>{if(typeof assertArmed!=='function')throw fail('E2E_RETRY_ARM_CHECK_REQUIRED');const start=clock();if(!Number.isFinite(start))throw fail('E2E_RETRY_CLOCK_INVALID');const deadline=start+ms;let previous=start;for(;;){assertRunning();await assertArmed();const now=clock();if(!Number.isFinite(now)||now<previous)throw fail('E2E_RETRY_CLOCK_INVALID');previous=now;const remaining=deadline-now;if(remaining<=0)break;await sleepImpl(Math.min(1000,remaining));}assertRunning();await assertArmed();};
 const controller=Object.freeze({
  assertRunning,
  async beforeDispatch({provider:which,requestIdHash,assertArmed}={}){assertRunning();if(!provider(which)||!hash(requestIdHash))throw fail('E2E_RETRY_DISPATCH_INVALID');await wait(which==='muse-spark'&&state.lastMetaActivityAt>0?Math.max(0,state.lastMetaActivityAt+2000-clock()):0,assertArmed);if(which==='muse-spark'){state.lastMetaActivityAt=clock();await save();}},
  async observeTransportFailure({provider:which,requestIdHash}={}){if(!provider(which)||!hash(requestIdHash))throw fail('E2E_RETRY_DISPATCH_INVALID');if(which==='muse-spark'){state.lastMetaActivityAt=clock();await save();}},
  async observeHttp({provider:which,httpStatus,headers,body=null,requestIdHash,recordId,condition,trial,payload,secrets=[]}={}){
   if(!provider(which)||!hash(requestIdHash)||!Number.isInteger(httpStatus)||httpStatus<100||httpStatus>599)throw fail('E2E_RETRY_HTTP_METADATA_INVALID');
   const previous=seen.get(requestIdHash);if(previous){if(previous.provider!==which||previous.httpStatus!==httpStatus)throw fail('E2E_INTEGRITY_RETRY_HTTP_CHANGED');return;}
   if(httpStatus===403){if(!id(recordId)||!['raw','handoff'].includes(condition)||trial!==1)throw fail('E2E_RETRY_HTTP_METADATA_INVALID');try{const header=new Headers(headers),context={payload,secrets,headers:header},requestId=header.get('x-request-id')??header.get('request-id')??null;const entry={timestamp:new Date(clock()).toISOString(),provider:which,httpStatus,requestIdHash,recordId,condition,trial,requestId:requestId===null?null:await redactErrorBody(requestId,context),body:await redactErrorBody(body,context)};await on403(entry);}catch(caught){throw storageFailure(caught);}}
   const row={provider:which,httpStatus,requestIdHash};state.http.push(row);seen.set(requestIdHash,row);
   if(which==='muse-spark'){state.lastMetaActivityAt=clock();state.consecutiveMeta403=httpStatus===403?state.consecutiveMeta403+1:0;if(state.consecutiveMeta403>=3)state.stop={code:'E2E_STAGED_HTTP_403_STREAK',reason:'THREE_CONSECUTIVE_META_403'};}
   await save();
  },
  async waitBeforeRetry({provider:which,httpStatus,error,attempt,assertArmed}={}){if(!provider(which)||!Number.isInteger(attempt)||attempt<1||attempt>3)throw fail('E2E_RETRY_ATTEMPT_INVALID');const eligible=policy.retryStatuses.includes(httpStatus)||policy.retryTimeouts===true&&!Number.isInteger(httpStatus)&&isE2eTimeoutError(error);if(state.stop||!eligible||attempt>=3)return false;await wait(policy.retryDelaysMs[attempt-1],assertArmed);return true;},
  async completeRequest({logicalIdHash,provider:which,result}={}){
   if(!hash(logicalIdHash)||!provider(which))throw fail('E2E_RETRY_COMPLETION_INVALID');if(which!=='muse-spark'||!Number.isSafeInteger(result?.cloudCalls)||result.cloudCalls<=0)return;
   const last=result.attempts?.at(-1),final403=result.status==='error'&&last?.httpStatus===403,row={logicalIdHash,final403};
   const previous=completed.get(logicalIdHash);if(previous){if(previous.final403!==final403)throw fail('E2E_INTEGRITY_RETRY_COMPLETION_CHANGED');return;}
   state.completed.push(row);completed.set(logicalIdHash,row);
   if(!state.stop&&state.completed.filter(value=>value.final403).length/state.completed.length>.05)state.stop={code:'E2E_STAGED_HTTP_403_RATE',reason:'FINAL_META_403_FAILURE_RATE_ABOVE_5_PERCENT'};
   await save();
  },
  status(){return{...structuredClone(state),metaCompletedLogicalRequests:state.completed.length,metaFailed403LogicalRequests:state.completed.filter(row=>row.final403).length,metaFinal403FailureRate:state.completed.length?state.completed.filter(row=>row.final403).length/state.completed.length:0,productionDispatchEnabled:false};},
  state(){return structuredClone(state);},
 });controllers.add(controller);return controller;
}
