/** Content-free availability taxonomy. Unknown holds remain held; neither a
 * model-format failure nor a privacy refusal is relabelled infrastructure. */
const fixed=new Set(['OVERNIGHT_LOCAL_RETRIES_EXHAUSTED','LOCAL_WARMUP_RETRIES_EXHAUSTED','LOCAL_HEALTH_UNAVAILABLE','LOCAL_TRANSPORT_TIMEOUT','LOCAL_REQUEST_TIMEOUT','ENGINE_LOCAL_TRANSPORT_TIMEOUT','ETIMEDOUT','ESOCKETTIMEDOUT','ECONNREFUSED','ECONNRESET','EPIPE','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT','PRIVACY_WORKER_EXITED','PRIVACY_WORKER_DEAD','PRIVACY_WORKER_LAUNCH_FAILED','PROMPT_GUARD_WORKER_EXITED','PROMPT_GUARD_WORKER_DEAD','PROMPT_GUARD_WORKER_LAUNCH_FAILED','ENGINE_SANDBOX_LAUNCH_FAILED','ENGINE_SANDBOX_STDIN_FAILED']);
export function classifyEngineInfra(value){
 const code=value?.reasonCode??value?.code??null;if(typeof code!=='string')return{proven:false,code:null};
 if(/^LOCAL_HTTP_(?:500|502|503|504)$/.test(code)||fixed.has(code))return{proven:true,code};
 const status=value.httpStatus??value.statusCode??(typeof value.status==='number'?value.status:null);if(['LOCAL_HTTP_ERROR','LOCAL_GUARD_HTTP_ERROR'].includes(code)&&[500,502,503,504].includes(status))return{proven:true,code:'LOCAL_HTTP_'+status};
 return{proven:false,code};
}
export const isEngineInfraOutcome=value=>classifyEngineInfra(value).proven;
