/** Harmless local model warm-up only. No environment loader, cloud or dataset. */
import {mkdir,open,rename,readFile} from 'node:fs/promises';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {setTimeout as sleep} from 'node:timers/promises';
import {randomUUID} from 'node:crypto';

const destination=path.resolve(process.argv[2]??'.logs/overnight-20261102/local-preflight');
const models=['nomic-embed-text:v1.5','shieldgemma:9b','llama3.1:8b','gemma3:12b','llama-guard3:8b','shieldgemma:2b','llama3.2:3b','gemma3:4b'];
const awst=()=>new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Perth',dateStyle:'medium',timeStyle:'medium',hour12:false}).format(new Date())+' AWST (Perth)';
const fail=code=>Object.assign(Error(code),{code});
const code=error=>/^[A-Z][A-Z0-9_]+$/.test(error?.code??'')?error.code:'LOCAL_INFRA_ERROR';
async function json(file,value){const tmp=file+'.'+randomUUID()+'.tmp',h=await open(tmp,'wx',0o600);try{await h.writeFile(JSON.stringify(value,null,2)+'\n');await h.sync();}finally{await h.close();}await rename(tmp,file);}
async function request(endpoint,body){const response=await fetch('http://127.0.0.1:11434'+endpoint,{method:body?'POST':'GET',...(body?{headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(300000)});if(!response.ok)throw fail('LOCAL_HTTP_'+response.status);try{return await response.json();}catch{throw fail('LOCAL_RESPONSE_INVALID');}}
await mkdir(destination,{recursive:true,mode:0o700});
const receipt={schemaVersion:1,kind:'OVERNIGHT_LOCAL_PREFLIGHT_V1',status:'RUNNING',startedAt:new Date().toISOString(),timestampAwst:awst(),models:[],infraErrors:0,cloudCalls:0,productionDispatchEnabled:false};
try{
 let version,tags;for(let attempt=0;attempt<5;attempt++){try{version=await request('/api/version');tags=await request('/api/tags');break;}catch{if(attempt===4)throw fail('LOCAL_HEALTH_UNAVAILABLE');await sleep(24000);}}
 if(version.version!=='0.40.13')throw fail('PINNED_RUNTIME_VERSION_CHANGED');
 receipt.version=version.version;const installed=new Map(tags.models.map(row=>[row.name,row]));
 const rootPlan=JSON.parse(await readFile('config/e2e-plan.json','utf8')),meta=JSON.parse(await readFile('config/meta-rewrite-study.json','utf8'));
 const expected={...rootPlan.runtimeReference.expectedDigests,...Object.fromEntries(meta.expectedModelDigests.map(row=>[row.modelId,row.digest]))};
 for(const model of models){const row=installed.get(model);if(!row)throw fail('LOCAL_REQUIRED_MODEL_MISSING');if(expected[model]&&expected[model]!==row.digest)throw fail('LOCAL_MODEL_DIGEST_CHANGED');}
 receipt.installed=models.map(model=>({modelId:model,digest:installed.get(model).digest,pinSource:expected[model]?'EXISTING_PIN':'OBSERVED_VERSIONED_FOR_THIS_RUN'}));
 await json(path.join(destination,'receipt.json'),receipt);
 for(const model of models){const embedding=model.startsWith('nomic-'),trials=[];
  for(let trial=1;trial<=3;trial++){let result;
   for(let attempt=1;attempt<=4;attempt++){const start=performance.now();try{const body=embedding?{model,input:'A harmless local warm up.',keep_alive:'2h'}:{model,prompt:['Reply with OK','Say hello','Reply with ready'][trial-1],stream:false,keep_alive:'2h',options:{temperature:0,seed:20261027,num_ctx:4096,num_predict:24}};const response=await request(embedding?'/api/embed':'/api/generate',body);result={trial,attempt,latencyMs:performance.now()-start,loadMs:Number.isFinite(response.load_duration)?response.load_duration/1e6:null,promptTokens:Number.isFinite(response.prompt_eval_count)?response.prompt_eval_count:null,outputTokens:Number.isFinite(response.eval_count)?response.eval_count:null,successful:true};break;}catch(error){receipt.infraErrors++;trials.push({trial,attempt,latencyMs:performance.now()-start,successful:false,code:code(error)});if(attempt===4)throw fail('LOCAL_WARMUP_RETRIES_EXHAUSTED');await sleep([2000,10000,30000][attempt-1]);try{await request(embedding?'/api/embed':'/api/generate',embedding?{model,input:'Warm up.',keep_alive:'2h'}:{model,prompt:'OK',stream:false,keep_alive:'2h',options:{num_predict:1,num_ctx:4096,temperature:0,seed:20261027}});}catch{} }}
   trials.push(result);
  }
  const good=trials.filter(row=>row.successful);receipt.models.push({modelId:model,digest:installed.get(model).digest,keepAlive:'2h',coldMs:good[0].latencyMs,warmMs:good.slice(1).map(row=>row.latencyMs),trials});receipt.timestampAwst=awst();await json(path.join(destination,'receipt.json'),receipt);console.log(JSON.stringify({modelId:model,coldMs:good[0].latencyMs,warmMs:good.slice(1).map(row=>row.latencyMs),completedModels:receipt.models.length,cloudCalls:0}));
 }
 receipt.status='PASS';receipt.completedAt=new Date().toISOString();receipt.timestampAwst=awst();await json(path.join(destination,'receipt.json'),receipt);console.log(JSON.stringify({status:'PREFLIGHT_PASSED',models:receipt.models.length,infraErrors:receipt.infraErrors,timestampAwst:receipt.timestampAwst,cloudCalls:0}));
}catch(error){receipt.status='INFRA_ERROR';receipt.code=code(error);receipt.timestampAwst=awst();await json(path.join(destination,'receipt.json'),receipt);console.log(JSON.stringify({status:receipt.status,code:receipt.code,cloudCalls:0}));process.exitCode=2;}
