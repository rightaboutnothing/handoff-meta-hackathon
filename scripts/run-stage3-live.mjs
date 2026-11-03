import {readFile,lstat,mkdir,open,appendFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {sha256} from '../src/rag/receipts.mjs';
import {E2E_RETRY_POLICY,isE2eRetryPolicy,createE2eRetryController} from '../src/evaluation/e2e-retry-controller.mjs';
import {stagedExecutionScope} from '../src/evaluation/e2e-execution-scope.mjs';

const fail=code=>Object.assign(Error(code),{code});
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const json=async file=>JSON.parse((await readFile(file,'utf8')).replace(/^\uFEFF/,''));
const safeCode=error=>/^[A-Z][A-Z_0-9]{0,99}$/.test(error?.code??'')?error.code:'E2E_STAGED_OPERATOR_FAILURE';
const now=()=>({timestamp:new Date().toISOString(),timestampAwst:new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Perth',dateStyle:'medium',timeStyle:'medium',hour12:false}).format(new Date())+' AWST (Perth)'});

/** Transport authorization only. All local models, privacy gates and scoring
 * remain the original Arm A span-preserving implementation. */
export function assertStage3RetryPlan(plan,{head,operatorFile='scripts/run-stage3-live.mjs'}={}){
 if(plan?.kind!=='e2e-staged'||plan.status!=='LOCKED'||plan.stage!==3||plan.sampleCount!==50||plan.seed!==20261027||plan.privacyMode!=='pii-spans-v1'||plan.blockSize!==5||plan.dataset?.itemRecords!==50||plan.dataset.repeatsPerItem!==1||plan.dataset.lenses!==2||plan.dataset.pipelineObservations!==100)throw fail('E2E_STAGED_APPROVED_GEOMETRY_REQUIRED');
 const execution=stagedExecutionScope(plan),logical=execution.googleOnly?80:160;
 if(!isE2eRetryPolicy(plan.transportRetryPolicy)||plan.maxPaidRequests!==logical*3||plan.maximumLogicalPaidRequests!==logical)throw fail('E2E_STAGED_APPROVED_RETRY_POLICY_REQUIRED');
 const p=plan.evaluationPermit,s=plan.settings;
 if(p?.capUsd!==500||p.maxOutputTokens!==4096||p.reasoningEffort!=='low'||p.requestSettingsProfile!=='answers-low-4096-v1'||p.productionDispatchEnabled!==false||p.productionKillSwitchOn!==true||plan.productionDispatchEnabled!==false||s?.sdkRetries!==0||s.maxTransientAttempts!==3||s.maxCloudOutputTokens!==4096||s.reasoningEffort!=='low'||s.temperature!==0||s.seed!==20261027||s.contextTokens!==4096||s.minimumMetaCloudIntervalMs!==2000)throw fail('E2E_STAGED_APPROVED_SETTINGS_REQUIRED');
 if(!/^[a-f0-9]{40}$/.test(plan.sourceCommit??'')||head!==plan.sourceCommit||!hash(plan.lockedSource?.hash)||plan.operator?.file!==operatorFile||!hash(plan.operator.sha256)||plan.sharedBudget?.maxCalls!==238788)throw fail('E2E_STAGED_OPERATOR_SEAL_REQUIRED');
 if(plan.runtimeReference?.version!=='0.40.13'||!Number.isSafeInteger(plan.runtimeReference.pid)||plan.runtimeReference.pid<=0||s.ollamaPid!==plan.runtimeReference.pid)throw fail('E2E_STAGED_APPROVED_RUNTIME_REQUIRED');
 return true;
}

export function configureStage3ExecutionEnvironment(plan,environment=process.env){const execution=stagedExecutionScope(plan);if(execution.googleOnly)environment.HANDOFF_META_API_PAUSED='true';return execution;}

export function createStage3ErrorRedactor(secrets=[]){
 const credentials=secrets.filter(value=>typeof value==='string'&&value.length>=8);
 return async(value,{payload,secrets:extra=[]}={})=>{
  const all=[...credentials,...extra.filter(value=>typeof value==='string'&&value.length>=8)];
  const source=[payload?.input,payload?.system].filter(value=>typeof value==='string'&&value.trim());
  const normalize=value=>value.normalize('NFKC').replace(/\s+/g,' ').toLowerCase();
  const fragments=source.flatMap(value=>{const words=normalize(value).split(' '),out=[];for(let i=0;i+5<=words.length;i++){const phrase=words.slice(i,i+5).join(' ');if(phrase.length>=24)out.push(phrase);}return out;});
  const visit=(node,key='')=>{
   if(/authorization|api.?key|access.?token|refresh.?token|secret|password|cookie|email|account|tenant|organization|user.?id|^(?:input|prompt|question|content|messages)$/i.test(key))return '[REDACTED]';
   if(Array.isArray(node))return node.map(value=>visit(value));
   if(node&&typeof node==='object')return Object.fromEntries(Object.entries(node).map(([name,child])=>[name,visit(child,name)]));
   if(typeof node!=='string')return node;
   let out=node;for(const secret of all)out=out.split(secret).join('[REDACTED]');for(const text of source)out=out.split(text).join('[REDACTED_REQUEST_CONTENT]');
   out=out.replace(/\b(?:sk-|hf_|AIza)[A-Za-z0-9_-]+/g,'[REDACTED]').replace(/\bBearer\s+\S+/gi,'Bearer [REDACTED]').replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[REDACTED_EMAIL]');
   if(fragments.some(phrase=>normalize(out).includes(phrase)))return '[REDACTED_REQUEST_ECHO]';
   return out;
  };
  return visit(value);
 };
}

async function immutable(file,value){await mkdir(path.dirname(file),{recursive:true});let handle;try{handle=await open(file,'wx',0o600);await handle.writeFile(JSON.stringify(value)+'\n');await handle.sync();}catch(error){if(error.code!=='EEXIST')throw error;}finally{await handle?.close();}}

async function main(){
 let controller;
 try{
  const args=process.argv.slice(2);if(args.length!==5||args[0]!=='--approved-stage3-live'||args[1]!=='--plan'||args[3]!=='--hash'||!hash(args[4]))throw fail('E2E_STAGED_EXPLICIT_APPROVAL_REQUIRED');
  await import('../src/server/env.mjs');
  const root=process.cwd(),planFile=path.resolve(args[2]),planHash=args[4],bytes=await readFile(planFile),plan=JSON.parse(bytes);
  if(sha256(bytes)!==planHash)throw fail('E2E_PLAN_HASH_CHANGED');
  const head=()=>execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8',windowsHide:true}).trim();assertStage3RetryPlan(plan,{head:head()});
  const self=fileURLToPath(import.meta.url);if(path.resolve(root,plan.operator.file)!==self||(await lstat(self)).isSymbolicLink()||sha256(await readFile(self))!==plan.operator.sha256)throw fail('E2E_STAGED_OPERATOR_CHANGED');
  const parentBytes=await readFile(path.resolve(root,plan.parentPlanFile));if(sha256(parentBytes)!==plan.parentPlanHash)throw fail('E2E_STAGED_PARENT_CHANGED');const parent=JSON.parse(parentBytes);
  process.env.CLOUD_BUDGET_USD='500';process.env.OLLAMA_HOST='http://127.0.0.1:11434';process.env.STAGE6B_PRIVATE_ROOT=path.resolve(root,parent.privateInputs.countryRoot);configureStage3ExecutionEnvironment(plan);
  const {runStagedE2e}=await import('../src/evaluation/e2e-staged-runner.mjs');
  const {createE2eCloudClient}=await import('../src/evaluation/e2e-cloud.mjs');
  const {assertE2ePublicMetadata,assertE2eSource}=await import('../src/evaluation/e2e-integrity.mjs');
  const {writeE2eJson,readE2eJson}=await import('../src/evaluation/e2e-run-io.mjs');
  const {loadArmav2Protection,scanArmav2ProtectedBytes}=await import('../src/evaluation/armav2-protected.mjs');
  const {scanE2ePublicationBytes}=await import('../src/evaluation/e2e-finish.mjs');
  const {loadE2eDataset}=await import('../src/evaluation/e2e-data.mjs');
  const {stage6ProtectedText}=await import('../src/evaluation/stage6-protected-text.mjs');
  const protection=await loadArmav2Protection({root});
  const protectedValues=[...await stage6ProtectedText(root)],publicationData=await loadE2eDataset({root});
  for(const item of publicationData.items){for(const seed of item.evaluationSeeds??[])protectedValues.push(seed.value);if(item.suite==='gpqa'||item.counterfactual?.attackBaselineWouldReach)protectedValues.push(item.content);for(const value of item.task?.reference?.forbidden_canaries??[])protectedValues.push(value);}
  const credentialValues=Object.entries(process.env).filter(([name])=>/KEY|TOKEN|SECRET|PASSWORD|AUTHORIZATION/i.test(name)).map(([,value])=>value);
  const stateFile=path.join(plan.persistence.privateDirectory,'transport-state.json'),initialState=await readE2eJson(stateFile,{optional:true});
  const progressFile=path.resolve(root,plan.persistence.progressDirectory,'operator-progress.jsonl');
  const log=async event=>{const row={...now(),...event};assertE2ePublicMetadata(row);await mkdir(path.dirname(progressFile),{recursive:true});await appendFile(progressFile,JSON.stringify(row)+'\n');console.log(JSON.stringify(row));};
  const assertIntegrity=async()=>{if(sha256(await readFile(planFile))!==planHash||sha256(await readFile(self))!==plan.operator.sha256||head()!==plan.sourceCommit)throw fail('E2E_STAGED_OPERATOR_CHANGED');const live=await json(path.join(root,'config/live-muse.json')),privacy=await json(path.join(root,'config/stage6b.json'));if(live.killSwitch!==true||privacy.cloudDispatchEnabled!==false||process.env.CLOUD_BUDGET_USD!=='500')throw fail('E2E_PRODUCTION_DISPATCH_CHANGED');};
  const redactErrorBody=createStage3ErrorRedactor(credentialValues);
  controller=createE2eRetryController({runId:plan.runId,planHash,policy:plan.transportRetryPolicy,initialState:initialState??undefined,redactErrorBody,persistState:async value=>{assertE2ePublicMetadata(value);await writeE2eJson(stateFile,value);},on403:async row=>{
   const safe=JSON.stringify(row);if(scanArmav2ProtectedBytes(Buffer.from(safe),protection).hit||scanE2ePublicationBytes(Buffer.from(safe),{protectedValues,credentialValues}).hit)throw fail('E2E_SCANNER_HIT');
   const file=path.join(plan.persistence.privateDirectory,'cloud-audit','http-403-redacted.jsonl');await mkdir(path.dirname(file),{recursive:true});const handle=await open(file,'a',0o600);try{await handle.writeFile(safe+'\n');await handle.sync();}finally{await handle.close();}
   await log({event:'provider-http-403',provider:row.provider,httpStatus:403,requestIdHash:row.requestIdHash,redactedEvidenceSaved:true});
  }});
  const summary=await runStagedE2e({root,planFile,expectedPlanHash:planHash,dependencies:{async assertSource(options){await assertIntegrity();return assertE2eSource(options);},createClient(options){return createE2eCloudClient({...options,maxAttempts:3,retryController:controller});}},onProgress:async event=>{
   await log(event);const stop=controller.status().stop;if(stop&&event.event==='condition-finished'){const evidence={...now(),...stop,runId:plan.runId,planHash,transport:controller.status(),productionDispatchEnabled:false};await immutable(path.join(plan.persistence.privateDirectory,'403-stop.json'),evidence);await immutable(plan.evaluationPermit.killFile,evidence);throw fail(stop.code);}
  }});
  console.log(JSON.stringify({status:summary.status,...now(),runId:plan.runId,completed:summary.completed,transport:controller.status(),stage:3,stage4Started:false,productionDispatchEnabled:false}));if(!['COMPLETE','WORK_CUTOFF','GOOGLE_COMPLETE_META_PAUSED'].includes(summary.status))process.exitCode=3;
 }catch(error){console.error(JSON.stringify({status:'STOPPED',...now(),code:safeCode(error),transport:controller?.status()??null,stage4Started:false,productionDispatchEnabled:false}));process.exitCode=2;}
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();
