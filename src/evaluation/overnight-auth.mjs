/** Status-only accounting shared by every physical Google attempt tonight.
 * Request URLs, headers, bodies and credential material are never inspected. */
const fail=code=>Object.assign(Error(code),{code});
const STOP='OVERNIGHT_THREE_CONSECUTIVE_AUTH_ERRORS';
const KIND='OVERNIGHT_GOOGLE_AUTH_V1';
function validated(value){
 if(!value||Object.keys(value).sort().join(',')!=='consecutiveAuthErrors,httpResponses,kind,schemaVersion,stop'||value.schemaVersion!==1||value.kind!==KIND||!Number.isSafeInteger(value.httpResponses)||value.httpResponses<0||!Number.isSafeInteger(value.consecutiveAuthErrors)||value.consecutiveAuthErrors<0||value.consecutiveAuthErrors>3||value.httpResponses<value.consecutiveAuthErrors||typeof value.stop!=='boolean'||value.stop!==(value.consecutiveAuthErrors===3))throw fail('OVERNIGHT_AUTH_STATE_INVALID');
 return structuredClone(value);
}
export function createNightAuthTransport({fetchImpl,initialState=null,persistState,onStatus=async()=>{}}={}){
 if(typeof fetchImpl!=='function'||typeof persistState!=='function'||typeof onStatus!=='function')throw fail('OVERNIGHT_AUTH_TRANSPORT_REQUIRED');
 let state=initialState===null?{schemaVersion:1,kind:KIND,httpResponses:0,consecutiveAuthErrors:0,stop:false}:validated(initialState),queue=Promise.resolve(),fatal=null;
 const assertRunning=()=>{if(fatal)throw fail(fatal);if(state.stop)throw fail(STOP);};
 const dispatch=async(args)=>{
  assertRunning();const response=await fetchImpl(...args),status=response?.status;
  if(!Number.isInteger(status)||status<100||status>599){fatal='OVERNIGHT_AUTH_RESPONSE_INVALID';throw fail(fatal);}
  state={...state,httpResponses:state.httpResponses+1,consecutiveAuthErrors:[401,403].includes(status)?state.consecutiveAuthErrors+1:0};state.stop=state.consecutiveAuthErrors>=3;
  // A completed HTTP response is durably observed before a later network call.
  // Return response three so the existing cloud owner can settle its usage or
  // retain the reservation. The next fetch (and root assertRunning) is blocked.
  try{await persistState(structuredClone(state));await onStatus({httpStatus:status,httpResponses:state.httpResponses,consecutiveAuthErrors:state.consecutiveAuthErrors,stopped:state.stop});}
  catch{fatal='OVERNIGHT_AUTH_STATE_UNAVAILABLE';throw fail(fatal);}
  return response;
 };
 return Object.freeze({fetch(...args){const pending=queue.then(()=>dispatch(args));queue=pending.then(()=>{},()=>{});return pending;},assertRunning,state:()=>structuredClone(state)});
}
