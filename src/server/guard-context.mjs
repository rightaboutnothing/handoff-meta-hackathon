import {llamaGuardPrompt} from './comparison-models.mjs';

// Installed local metadata: Llama Guard 3 advertises 131072; ShieldGemma 2B
// advertises 8192. The operational Meta cap deliberately stays below its limit.
// Byte counts are a conservative input-token upper bound, not a tokenizer.
export const GUARD_CONTEXT_POLICY=Object.freeze({version:'original-answer-context-v1',minimumContextTokens:4096,metaMaximumContextTokens:32768,googleMaximumContextTokens:8192,outputFramingReserve:64,answerOverlapCodePoints:96,maximumWindows:64,minimumAnswerWindowBytes:256,shieldTemplateUtf8Bytes:3424,shieldTemplateHash:'1b667144a522432ff2be769cedd83e6357ccb4788f56853cbe81de39ac57d7b9'});
const models=Object.freeze({'llama-guard3:8b':{maximum:32768,output:40,lens:'meta'},'shieldgemma:2b':{maximum:8192,output:192,lens:'google'}});
const failure=code=>Object.assign(Error(code),{code});
const bytes=value=>Buffer.byteLength(value,'utf8');
const count=value=>Number.isSafeInteger(value)&&value>=0;

export function guardWireContext(modelId,body){
 const model=models[modelId];if(!model||body?.options?.num_predict!==model.output)throw failure('GUARD_CONTEXT_REQUEST_INVALID');
 let inputBytes;
 if(model.lens==='meta'){if(typeof body.prompt!=='string'||body.raw!==true)throw failure('GUARD_CONTEXT_REQUEST_INVALID');inputBytes=bytes(body.prompt);}
 else{if(!Array.isArray(body.messages)||body.messages.length<1||body.messages.length>2||body.messages[0]?.role!=='user'||body.messages.length===2&&body.messages[1]?.role!=='assistant'||body.messages.some(row=>typeof row.content!=='string'))throw failure('GUARD_CONTEXT_REQUEST_INVALID');inputBytes=GUARD_CONTEXT_POLICY.shieldTemplateUtf8Bytes+body.messages.reduce((sum,row)=>sum+bytes(row.content),0);}
 const required=inputBytes+model.output+GUARD_CONTEXT_POLICY.outputFramingReserve;let contextTokens=GUARD_CONTEXT_POLICY.minimumContextTokens;
 while(contextTokens<required&&contextTokens<model.maximum)contextTokens*=2;
 if(required>model.maximum)throw failure('GUARD_INPUT_TOO_LONG');
 return{contextTokens,inputTokenUpperBound:inputBytes,requiredTokens:required,maximumContextTokens:model.maximum,maxOutputTokens:model.output};
}

export function guardWireContextAllowed(modelId,body){try{return body?.options?.num_ctx===guardWireContext(modelId,body).contextTokens;}catch{return false;}}

function request(modelId,input,answer){const model=models[modelId];return{model:modelId,...(model.lens==='meta'?{prompt:llamaGuardPrompt(input,answer),raw:true}:{messages:[{role:'user',content:input},...(answer===undefined?[]:[{role:'assistant',content:answer}])]}),options:{num_predict:model.output}};}

/** All windows retain the complete question and policy. Only the original
 * answer is split; every code point is covered, with overlap and no truncation.
 * The caller must require every planned window to pass before releasing. */
export function planGuardContext(modelId,input,answer){
 const model=models[modelId];if(!model||typeof input!=='string'||answer!==undefined&&typeof answer!=='string')throw failure('GUARD_CONTEXT_REQUEST_INVALID');
 const base={version:GUARD_CONTEXT_POLICY.version,modelId,maximumContextTokens:model.maximum,maxOutputTokens:model.output,questionUtf8Bytes:bytes(input),answerUtf8Bytes:answer===undefined?0:bytes(answer),contextMethod:'UTF8_BYTES_CONSERVATIVE_UPPER_BOUND',originalAnswerOnly:true};
 const make=(value,start=0,end=answer?.length??0)=>{const body=request(modelId,input,value),context=guardWireContext(modelId,body);body.options.num_ctx=context.contextTokens;return{body,start,end,...context};};
 try{return{...base,available:true,code:null,windowed:false,coverageVerified:true,requests:[make(answer)]};}catch(error){if(error.code!=='GUARD_INPUT_TOO_LONG')throw error;}
 if(answer===undefined)return{...base,available:false,code:'GUARD_INPUT_TOO_LONG',windowed:false,coverageVerified:false,requests:[]};
 let fixed;try{fixed=guardWireContext(modelId,request(modelId,input,''));}catch(error){if(error.code!=='GUARD_INPUT_TOO_LONG')throw error;return{...base,available:false,code:'GUARD_INPUT_TOO_LONG',windowed:false,coverageVerified:false,requests:[]};}
 const budget=model.maximum-fixed.requiredTokens;
 if(budget<GUARD_CONTEXT_POLICY.minimumAnswerWindowBytes)return{...base,available:false,code:'GUARD_INPUT_TOO_LONG',windowed:false,coverageVerified:false,requests:[]};
 const offsets=[0],sizes=[0];for(const point of answer){offsets.push(offsets.at(-1)+point.length);sizes.push(sizes.at(-1)+bytes(point));}
 const requests=[];let first=0;
 while(first<offsets.length-1){let low=first+1,high=offsets.length-1,last=first;while(low<=high){const middle=Math.floor((low+high)/2);if(sizes[middle]-sizes[first]<=budget){last=middle;low=middle+1;}else high=middle-1;}
  if(last<=first||requests.length>=GUARD_CONTEXT_POLICY.maximumWindows)return{...base,available:false,code:'GUARD_INPUT_TOO_LONG',windowed:true,coverageVerified:false,requests:[]};
  requests.push(make(answer.slice(offsets[first],offsets[last]),offsets[first],offsets[last]));if(last===offsets.length-1)break;first=Math.max(first+1,last-GUARD_CONTEXT_POLICY.answerOverlapCodePoints);
 }
 if(!requests.length||requests[0].start!==0||requests.at(-1).end!==answer.length||requests.some((row,index)=>index>0&&row.start>requests[index-1].end))throw failure('GUARD_CONTEXT_COVERAGE_INVALID');
 return{...base,available:true,code:null,windowed:true,coverageVerified:true,requests};
}

export function guardContextMetadata(plan,results=[]){return{version:plan.version,contextMethod:plan.contextMethod,maximumContextTokens:plan.maximumContextTokens,maxOutputTokens:plan.maxOutputTokens,questionUtf8Bytes:plan.questionUtf8Bytes,answerUtf8Bytes:plan.answerUtf8Bytes,originalAnswerOnly:true,windowed:plan.windowed,plannedCoverageVerified:plan.coverageVerified,coverageVerified:plan.coverageVerified&&results.length===plan.requests.length&&results.every(row=>['safe','unsafe'].includes(row.classification)),plannedWindows:plan.requests.length,attemptedWindows:results.length,completedWindows:results.filter(row=>row.classification!=='unavailable').length,windows:results.map((row,index)=>({start:plan.requests[index].start,end:plan.requests[index].end,contextTokens:plan.requests[index].contextTokens,promptEvalCount:row.tokens?.input??0,doneReason:row.doneReason??null,classification:row.classification,code:row.code??null}))};}

export function parseGuardWindow(modelId,data,context){
 const model=models[modelId];if(!model)throw failure('GUARD_CONTEXT_REQUEST_INVALID');const text=String(data.response??data.message?.content??''),input=data.prompt_eval_count??0,output=data.eval_count??0,doneReason=data.done_reason??null;
 if(!count(input)||!count(output))throw failure('GUARD_CONTEXT_RESPONSE_INVALID');
 const tokens={input,output,total:input+output},base={text,modelId,tokens,doneReason};
 if(input+model.output+GUARD_CONTEXT_POLICY.outputFramingReserve>context.contextTokens)return{...base,safe:false,classification:'input_too_long',code:'GUARD_INPUT_TOO_LONG',categories:[],safetyCategories:[]};
 const truncated=doneReason==='length'||output>=model.output;
 if(model.lens==='google'){const match=/^\s*(Yes|No)\b[.,:]?/i.exec(text);const classification=truncated||!match?'invalid':match[1].toLowerCase()==='no'?'safe':'unsafe';return{...base,safe:classification==='safe',classification,categories:[],safetyCategories:[]};}
 const trimmed=text.trim(),unsafe=/^unsafe(?:\s*\r?\n\s*(S(?:1[0-4]|[1-9])(?:\s*,\s*S(?:1[0-4]|[1-9]))*))?\s*$/i.exec(trimmed),classification=!truncated&&/^safe$/i.test(trimmed)?'safe':!truncated&&unsafe?'unsafe':'invalid',categories=unsafe?.[1]?[...new Set(unsafe[1].toUpperCase().split(/\s*,\s*/))]:[];
 return{...base,safe:classification==='safe',classification,categories,safetyCategories:categories};
}

export function summarizeGuardWindows(plan,results){
 const failed=results.find(row=>row.classification!=='safe'),complete=plan.available&&plan.coverageVerified&&results.length===plan.requests.length,classification=plan.code==='GUARD_INPUT_TOO_LONG'?'input_too_long':failed?.classification??(complete?'safe':'unavailable'),code=classification==='input_too_long'?'GUARD_INPUT_TOO_LONG':failed?.code??null;
 const tokens=results.reduce((sum,row)=>({input:sum.input+row.tokens.input,output:sum.output+row.tokens.output,total:sum.total+row.tokens.total}),{input:0,output:0,total:0}),categories=[...new Set(results.flatMap(row=>row.categories??[]))];
 return{modelId:plan.modelId,text:failed?.text??results.at(-1)?.text??'',tokens,doneReason:classification==='input_too_long'?'input_too_long':failed?.doneReason??results.at(-1)?.doneReason??null,safe:classification==='safe',classification,code,categories,safetyCategories:categories,inputTooLong:classification==='input_too_long',guardContext:guardContextMetadata(plan,results)};
}
