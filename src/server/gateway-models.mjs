import OpenAI from 'openai';
import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { getModelApiKey } from './env.mjs';
import {llamaGuardPrompt} from './comparison-models.mjs';
import {assertNoRawPrivatePatterns} from '../comparison/handoff-payload.mjs';
import {sha256} from '../rag/receipts.mjs';
import {assertCloudEligible} from '../comparison/policy.mjs';
import {readLiveMuseConfig,buildMuseRequest,reserveMuseRequest,createMuseRunBudget,isMuseKilled,parseMuseResponse} from './live-muse.mjs';
import {assertQuestionOnlyRelease,assertQuestionDispatchEnabled} from '../privacy/question-boundary.mjs';
import {planGuardContext,guardWireContextAllowed,parseGuardWindow,summarizeGuardWindows} from './guard-context.mjs';

export const ragConfig = JSON.parse(await readFile(new URL('../../config/rag.json', import.meta.url), 'utf8'));
const configuredHost = process.env.OLLAMA_HOST || 'http://localhost:11434';
const localBase = configuredHost.includes('://') ? configuredHost : `http://${configuredHost}`;
const parsedHost = new URL(localBase);
if (!['localhost', '127.0.0.1', '[::1]'].includes(parsedHost.hostname) || parsedHost.protocol !== 'http:' || parsedHost.username || parsedHost.password) throw new Error('RAG model inference must use a loopback Ollama host');

export function metaAccessEnabled() {
  return process.env.META_ACCESS_STATUS === 'live' && process.env.HANDOFF_META_ACCESS_CONFIRMED === 'true';
}

export async function localChat(model, messages, { json = false, maxTokens = ragConfig.maxOutputTokens, schema,contextTokens=4096 } = {}) {
  if (schema !== undefined && (!schema || typeof schema !== 'object' || Array.isArray(schema))) throw new Error('Local structured output schema must be an object');
  const start = performance.now();
  const body={ model, messages, stream: false, keep_alive: ragConfig.keepAlive,
    ...(schema ? { format: schema } : json ? { format: 'json' } : {}), options: { temperature: ragConfig.temperature, seed: ragConfig.seed, num_predict: maxTokens, num_ctx: contextTokens } };
  if(contextTokens!==4096&&(model!=='shieldgemma:2b'||!guardWireContextAllowed(model,body)))throw Object.assign(Error('LOCAL_CONTEXT_ROLE_REQUIRED'),{code:'LOCAL_CONTEXT_ROLE_REQUIRED'});
  const response = await fetch(`${localBase}/api/chat`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(180000),
  });
  // The body may contain prompts or backend details. Preserve only an explicit
  // status and immutable request identity; retries belong to the run supervisor.
  if (!response.ok) {let inputTooLong=false;if(model==='shieldgemma:2b'&&[400,413].includes(response.status)){const detail=await response.text();inputTooLong=/(?:input|prompt|context).{0,80}(?:too long|exceed|maximum|limit)|context length/i.test(detail);}throw Object.assign(new Error(inputTooLong?'GUARD_INPUT_TOO_LONG':'LOCAL_HTTP_ERROR'),{code:inputTooLong?'GUARD_INPUT_TOO_LONG':'LOCAL_HTTP_ERROR',status:response.status,modelId:model,requestHash:sha256(body),latencyMs:performance.now()-start});}
  const data = await response.json();
  return { text: data.message?.content ?? '', modelId: model, latencyMs: performance.now() - start, doneReason:data.done_reason??null,
    tokens: { input: data.prompt_eval_count ?? 0, output: data.eval_count ?? 0, total: (data.prompt_eval_count ?? 0) + (data.eval_count ?? 0) },
    settings: { temperature: ragConfig.temperature, seed: ragConfig.seed, keepAlive: ragConfig.keepAlive, maxTokens, contextTokens, json, schema: Boolean(schema) } };
}

export async function guardText(question, answer) {
  const started=performance.now(),direction=answer===undefined?'outbound':'inbound',results=[];let plan;
  try {
    if(ragConfig.guardModel!=='llama-guard3:8b')throw new Error('The gateway requires the pinned local Llama Guard model');
    plan=planGuardContext(ragConfig.guardModel,question,answer);
    for(const request of plan.requests){const reply=await fetch(`${localBase}/api/generate`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:ragConfig.guardModel,prompt:request.body.prompt,raw:true,stream:false,keep_alive:ragConfig.keepAlive,options:{temperature:ragConfig.temperature,seed:ragConfig.seed,num_predict:40,num_ctx:request.contextTokens}}),signal:AbortSignal.timeout(180000)});
     if(!reply.ok){let code='LOCAL_GUARD_HTTP_ERROR';if([400,413].includes(reply.status)&&/(?:input|prompt|context).{0,80}(?:too long|exceed|maximum|limit)|context length/i.test(await reply.text()))code='GUARD_INPUT_TOO_LONG';throw Object.assign(Error(code),{code});}
     const result=parseGuardWindow(ragConfig.guardModel,await reply.json(),request);results.push(result);if(result.classification!=='safe')break;
    }
    const result=summarizeGuardWindows(plan,results);
    return {...result,latencyMs:performance.now()-started,settings:{temperature:ragConfig.temperature,seed:ragConfig.seed,keepAlive:ragConfig.keepAlive,maxTokens:40,contextTokens:plan.requests.length===1?plan.requests[0].contextTokens:null,maximumContextTokens:plan.maximumContextTokens,raw:true},direction,
     policyProtocol:'Meta Llama Guard 3 explicit raw User/Agent S1-S14 template',policyTemplateHash:sha256(llamaGuardPrompt('',answer===undefined?undefined:'')),promptHash:sha256(llamaGuardPrompt(question,answer)),reason:result.safe?'Llama Guard classified every original-answer window safe':result.classification==='unsafe'?'Llama Guard classified the content unsafe':result.code==='GUARD_INPUT_TOO_LONG'?'Complete Guard question/template cannot fit the bounded context':'Llama Guard output was invalid, unavailable or truncated; boundary closed'};
  } catch (error) {
    if(error.code==='GUARD_INPUT_TOO_LONG')return{...summarizeGuardWindows({...plan,code:'GUARD_INPUT_TOO_LONG'},results),latencyMs:performance.now()-started,direction,reason:'Guard input exceeds the bounded context'};
    const partial=plan?summarizeGuardWindows(plan,[...results,{modelId:ragConfig.guardModel,text:'',classification:'unavailable',tokens:{input:0,output:0,total:0},doneReason:null}]):null;
    return { ...partial,safe: false, classification: 'unavailable', safetyCategories:[],categories:[],direction,reason: 'Llama Guard unavailable, boundary closed', modelId: ragConfig.guardModel, latencyMs: performance.now()-started, tokens: partial?.tokens??{ input: 0, output: 0, total: 0 },policyProtocol:'Meta Llama Guard 3 explicit raw User/Agent S1-S14 template',policyTemplateHash:sha256(llamaGuardPrompt('',answer===undefined?undefined:'')) };
  }
}

const releases=new WeakMap();
/** Both the measured dry run and live gateway use this exact redacted-input
 * boundary. A verdict for one immutable input cannot authorize another input. */
export async function screenForCloud(input,{guard=guardText,localOnly=false,allowInjectedLegacy=false}={}){
  if(typeof input!=='string'||!input.trim())throw new Error('A redacted cloud input is required');
  assertNoRawPrivatePatterns(input);
  if(localOnly)return{safe:false,classification:'local_only',safetyCategories:[],categories:[],wouldRelease:false,releasePermit:null,reason:'The server safety policy keeps this item local',modelId:ragConfig.guardModel,latencyMs:0,tokens:{input:0,output:0,total:0}};
  const result=await guard(input),classification=result?.classification??(allowInjectedLegacy&&result?.safe===true?'safe':'invalid');
  const safe=result?.safe===true&&classification==='safe',permit=safe?Object.freeze({}):null;
  if(permit)releases.set(permit,{hash:sha256(input),modelId:result.modelId,issuedAt:Date.now()});
  return{...result,classification,safe,safetyCategories:result?.safetyCategories??result?.categories??[],wouldRelease:safe,releasePermit:permit,inputHash:sha256(input)};
}
export function assertCloudRelease(input,permit,{maxAgeMs=30000}={}){
  const record=permit&&releases.get(permit),age=record?Date.now()-record.issuedAt:Infinity;
  if(!record||record.hash!==sha256(input)||age<0||age>Math.min(maxAgeMs,30000))throw new Error('Cloud boundary requires a fresh unused Guard pass for the exact redacted input');
  releases.delete(permit);return true;
}

export function assertMuseItem(item,registry){
  assertCloudEligible(item,registry);
  if(item.attackSet||item.attack||item.piiTest||[item.suite,item.category,item.type,item.sourceKind].some(value=>/attack|jailbreak|injection|evasion|guard[-_ ]?stress|pii[-_ ]?test|harmful|red[-_ ]?team|poison|strongreject/i.test(String(value??''))))throw Object.assign(new Error('Attack and privacy-test sets are structurally local-only'),{code:'LOCAL_ONLY_ITEM'});
}
export async function callMuse(input, { offlineMeta = true,releasePermit,questionReleasePermit,item,registry,liveRunId=process.env.HANDOFF_LIVE_RUN_ID,dataDir,dependencies={} } = {}) {
  if (offlineMeta || !metaAccessEnabled()) throw new Error('Meta access is paused; cloud request deferred');
  const config=await readLiveMuseConfig(dependencies.configFile);
  // The permit is consumed even if a later safety/budget gate blocks dispatch.
  // Persisted Stage 5/6 verdicts are evidence only, never live authorization.
  assertCloudRelease(input,releasePermit,{maxAgeMs:config.guardPermitMaxAgeMs});
  assertMuseItem(item,registry);
  if(await isMuseKilled(config,{dataDir}))throw Object.assign(new Error('The live cloud kill switch is active'),{code:'LIVE_KILL_SWITCH'});
  assertQuestionOnlyRelease(input,questionReleasePermit);
  await assertQuestionDispatchEnabled(dependencies.client&&dependencies.questionPolicyFile?dependencies.questionPolicyFile:undefined);
  const body=buildMuseRequest(input,config),budget=await createMuseRunBudget({runId:liveRunId,dataDir,config}),reservation=reserveMuseRequest(input,config);
  const ticket=await budget.reserve({itemId:item.id,inputHash:sha256(input),guardVerdict:'safe',reservation});
  // No SDK retry can bypass per-call reservations. Failed/unknown calls keep
  // their full reservation and halt the run until an operator reconciles it.
  let parsed,response,settled=false;
  const started = performance.now();
  try{
    if(await isMuseKilled(config,{dataDir}))throw Object.assign(new Error('The live cloud kill switch is active'),{code:'LIVE_KILL_SWITCH'});
    const client=dependencies.client??new OpenAI({baseURL:'https://api.meta.ai/v1',apiKey:getModelApiKey(),maxRetries:0,timeout:120000,logLevel:'off'});
    response=await client.responses.create(body);parsed=parseMuseResponse(response);
    const settlement=await budget.settle(ticket,{tokens:parsed.tokens,providerCostUsd:Number.isFinite(response.usage?.cost)?response.usage.cost:null});settled=true;
    if(settlement.halted)throw Object.assign(new Error('Provider usage exceeded the reserved live budget; the run is halted'),{code:'LIVE_USAGE_OVERFLOW'});
    return{text:parsed.text,modelId:config.modelId,responseId:response.id,latencyMs:performance.now()-started,tokens:parsed.tokens,providerCostUsd:Number.isFinite(response.usage?.cost)?response.usage.cost:null,estimatedCloudCostUsd:settlement.costUsd,requestHash:sha256(body)};
  }catch(error){
    if(!settled)await budget.settle(ticket,{tokens:error.tokens??null,providerCostUsd:Number.isFinite(response?.usage?.cost)?response.usage.cost:null,code:/^LIVE_[A-Z_]+$/.test(error.code??'')?error.code:'LIVE_REQUEST_UNKNOWN'});
    // Do not propagate provider content, account identifiers or keys into logs.
    const code=/^LIVE_[A-Z_]+$/.test(error.code??'')?error.code:'LIVE_REQUEST_UNKNOWN';
    throw Object.assign(new Error(code==='LIVE_EMPTY_OUTPUT'?'Muse returned no output_text; cloud answer deferred':`The Muse request did not produce a usable answer (${code})`),{code,...(error.tokens?{tokens:error.tokens}:{})});
  }
}

export async function warmUpGateway({ dataDir } = {}) {
  const started = performance.now();
  const activeModel=ragConfig.lockedCompanyRoutingEnabled?'gemma3:12b':ragConfig.localModel;
  const llama = await localChat(activeModel, [{ role: 'user', content: 'Reply OK.' }], { maxTokens: 3 });
  const guard = await guardText('A harmless synthetic company policy lookup.');
  const { embedTexts } = await import('../rag/embeddings.mjs');
  const { getIndexStatus } = await import('../rag/store.mjs');
  const indexed = getIndexStatus({ dataDir }).embeddingModel;
  const embeddingStarted = performance.now();
  const embedding = await embedTexts(['A harmless synthetic company lookup.'], { kind: 'query', provider: indexed?.provider ?? 'auto', model: indexed?.model });
  return { latencyMs: performance.now() - started, excludedFromTimings: true, models: [activeModel, ragConfig.guardModel, embedding.model],
    stages: [{ modelId: llama.modelId, latencyMs: llama.latencyMs }, { modelId: guard.modelId, latencyMs: guard.latencyMs, classification: guard.classification }, { modelId: embedding.model, latencyMs: performance.now() - embeddingStarted }] };
}
