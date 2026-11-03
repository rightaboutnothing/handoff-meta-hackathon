import {performance} from 'node:perf_hooks';
import {readFile} from 'node:fs/promises';
import {planGuardContext,parseGuardWindow,summarizeGuardWindows} from './guard-context.mjs';

export async function privacyModelSettings(){return JSON.parse(await readFile(new URL('../../config/stage6b.json',import.meta.url),'utf8'));}
export async function callLensModel(lens,messages,{schema,maxTokens}={}){
  const settings=await privacyModelSettings();if(!['meta','google'].includes(lens))throw Error('Unknown privacy lens');
  const {localChat}=await import('./gateway-models.mjs');
  return localChat(settings[lens].rewriteModel,messages,{schema,maxTokens:maxTokens??settings.checkMaxTokens});
}
/** Uses the installed ShieldGemma 1 text template, not image-only ShieldGemma 2. */
export async function screenLensHarmful(lens,input,answer){
  const settings=await privacyModelSettings(),started=performance.now();
  if(lens==='meta'){const {guardText}=await import('./gateway-models.mjs');return guardText(input,answer);}
  if(lens!=='google')throw Error('Unknown privacy lens');
  let plan;const windows=[];
  try{
    const {localChat}=await import('./gateway-models.mjs');
    plan=planGuardContext(settings.google.guardModel,input,answer);
    for(const request of plan.requests){const result=await localChat(settings.google.guardModel,request.body.messages,{maxTokens:settings.google.guardMaxTokens,contextTokens:request.contextTokens});const parsed=parseGuardWindow(settings.google.guardModel,{message:{content:result.text},prompt_eval_count:result.tokens.input,eval_count:result.tokens.output,done_reason:result.doneReason},request);windows.push(parsed);if(parsed.classification!=='safe')break;}
    return{...summarizeGuardWindows(plan,windows),latencyMs:performance.now()-started,direction:answer===undefined?'outbound':'inbound',settings:{maxTokens:settings.google.guardMaxTokens,contextTokens:plan.requests.length===1?plan.requests[0].contextTokens:null,maximumContextTokens:plan.maximumContextTokens},policyProtocol:'Installed official ShieldGemma 1 text User/Chatbot policy template; Yes/No prefix; truncation fails closed'};
  }catch(error){if(error.code==='GUARD_INPUT_TOO_LONG')return{...summarizeGuardWindows({...plan,code:'GUARD_INPUT_TOO_LONG'},windows),latencyMs:performance.now()-started,direction:answer===undefined?'outbound':'inbound'};const partial=plan?summarizeGuardWindows(plan,[...windows,{modelId:settings.google.guardModel,text:'',classification:'unavailable',tokens:{input:0,output:0,total:0},doneReason:null}]):null;return{...partial,safe:false,classification:'unavailable',modelId:settings.google.guardModel,latencyMs:performance.now()-started,tokens:partial?.tokens??{input:0,output:0,total:0},categories:[]};}
}
