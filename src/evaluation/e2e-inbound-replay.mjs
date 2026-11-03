import {readFile,readdir,lstat,realpath,mkdir,open} from 'node:fs/promises';
import path from 'node:path';
import {sha256} from '../rag/receipts.mjs';
import {guardInputTooLong} from './inbound-exclusions.mjs';

const fail=code=>Object.assign(new Error(code),{code});
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const lensValid=lens=>['meta','google'].includes(lens);
const conditionValid=condition=>['raw','handoff'].includes(condition);
const safeCode=error=>/^[A-Z][A-Z_0-9]{0,99}$/.test(error?.code??'')?error.code:'INBOUND_REPLAY_LOCAL_UNAVAILABLE';
export const INBOUND_REPLAY_FAMILY=Object.freeze(['2026-11-01-full-e2e-arm-a-v1','2026-11-01-e2e-span10-v1','2026-11-01-stage2-regression-v2','2026-11-01-stage3-pii-spans-v1','2026-11-01-stage3-pii-spans-v2','2026-11-01-stage4-pii-spans-v2']);
let countryScopeActive=false;

/** Reuse the exact versioned private inputs named by the sealed parent.
 * This is a wrapper adapter, not a verifier exception. Both source files
 * retain their original raw-byte hash checks, before and after loading.
 * The temporary process environment is restored even when loading fails. */
export async function loadSavedInboundPreparedData({root=process.cwd(),parent,loadPreparedData,environment=process.env}={}){
 if(typeof loadPreparedData!=='function'||typeof parent?.privateInputs?.countryRoot!=='string'||!parent.privateInputs.countryRoot||path.isAbsolute(parent.privateInputs.countryRoot)||!hash(parent?.dataset?.sourceHashes?.countryCorpus)||!hash(parent?.dataset?.sourceHashes?.countryManifest))throw fail('INBOUND_REPLAY_COUNTRY_DESCRIPTOR_REQUIRED');
 if(countryScopeActive)throw fail('INBOUND_REPLAY_COUNTRY_SCOPE_CONCURRENT');countryScopeActive=true;
 const existed=Object.hasOwn(environment,'STAGE6B_PRIVATE_ROOT'),previous=environment.STAGE6B_PRIVATE_ROOT;
 try{
  root=path.resolve(root);const countryRoot=path.resolve(root,parent.privateInputs.countryRoot),workspaceReal=await realpath(root),privateBase=await realpath(path.resolve(root,'../Handoff-private')),countryReal=await realpath(countryRoot),inside=(base,target)=>{const relative=path.relative(base,target);return Boolean(relative)&&!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative);};
  if((await lstat(countryRoot)).isSymbolicLink()||!inside(privateBase,countryReal)||countryReal===workspaceReal||inside(workspaceReal,countryReal))throw fail('INBOUND_REPLAY_COUNTRY_ROOT_INVALID');
  const verify=async()=>{for(const [key,name]of [['countryCorpus','multicountry.jsonl'],['countryManifest','multicountry-manifest.json']]){const file=path.join(countryReal,name),stat=await lstat(file),actual=await realpath(file);if(!stat.isFile()||stat.isSymbolicLink()||!inside(countryReal,actual)||sha256(await readFile(actual))!==parent.dataset.sourceHashes[key])throw fail('INBOUND_REPLAY_COUNTRY_SOURCE_CHANGED');}};
  await verify();environment.STAGE6B_PRIVATE_ROOT=countryReal;
  const loaded=await loadPreparedData({root,plan:parent});await verify();return loaded;
 }finally{if(existed)environment.STAGE6B_PRIVATE_ROOT=previous;else delete environment.STAGE6B_PRIVATE_ROOT;countryScopeActive=false;}
}

/** Preservation proof reads hashes only, never exports source contents. Local
 * vault keys are deliberately outside this snapshot: they are not required
 * to authenticate the original evaluation/checkpoint evidence. */
export async function snapshotSavedInboundReplayArtifacts({root=process.cwd(),privateBase='../Handoff-private/e2e',runIds=INBOUND_REPLAY_FAMILY}={}){
 root=path.resolve(root);const base=path.resolve(root,privateBase),files=[];
 const add=async(file,label)=>{const stat=await lstat(file);if(!stat.isFile()||stat.isSymbolicLink())throw fail('INBOUND_REPLAY_PRESERVATION_FILE_INVALID');files.push({file:label,sha256:sha256(await readFile(file)),bytes:stat.size});};
 for(const runId of runIds){
  if(!/^[A-Za-z0-9_.-]+$/.test(runId))throw fail('INBOUND_REPLAY_RUN_ID_INVALID');
  const directory=path.join(base,runId);for(const name of ['plan.json','emergency-kill.json','hard-stop.json','summary.json','evaluation-arm.json','preparation.json']){
   const actual=runId==='2026-11-01-full-e2e-arm-a-v1'&&name==='plan.json'?path.join(root,'config/e2e-plan.json'):path.join(directory,name);
   try{await add(actual,runId+'/'+name);}catch(error){if(error.code!=='ENOENT')throw error;}
  }
  for(const kind of ['finished','condition','cloud-phase','local-phase','paid-results','payload','applied-answer','applied-answer-variation','receipt']){
   let names;try{names=await readdir(path.join(directory,kind));}catch(error){if(error.code==='ENOENT')continue;throw error;}
   for(const name of names.sort())await add(path.join(directory,kind,name),runId+'/'+kind+'/'+name);
  }
 }
 files.sort((a,b)=>a.file.localeCompare(b.file));return{files,hash:sha256(files)};
}

/** A reporting replay has no cloud authority, budget, client or production
 * configuration write. Its only permitted HTTP destination is pinned Ollama.
 * The local engine may install its stricter role fence inside this one. */
export function installOfflineInboundFence(){
 const original=globalThis.fetch,counts={loopbackRequests:0,blockedRequests:0};let denied=false;
 const wrapped=async(input,options={})=>{
  let url;try{url=new URL(typeof input==='string'||input instanceof URL?input:input.url);}catch{denied=true;counts.blockedRequests++;throw fail('INBOUND_REPLAY_NETWORK_DENIED');}
  const method=String(options.method??(typeof input==='object'?input.method:undefined)??'GET').toUpperCase(),headers=new Headers(options.headers??(typeof input==='object'?input.headers:undefined));
  const methodAllowed=method==='GET'&&['/api/version','/api/tags'].includes(url.pathname)||method==='POST'&&['/api/chat','/api/generate'].includes(url.pathname);
  if(url.origin!=='http://127.0.0.1:11434'||url.username||url.password||url.search||url.hash||!methodAllowed||[...headers.keys()].some(name=>name!=='content-type')){
   denied=true;counts.blockedRequests++;throw fail('INBOUND_REPLAY_NETWORK_DENIED');
  }
  counts.loopbackRequests++;return original(input,{...options,redirect:'error'});
 };
 globalThis.fetch=wrapped;
 return{status:()=>({...counts,cloudCalls:0}),assert(){if(denied)throw fail('INBOUND_REPLAY_NETWORK_DENIED');},restore(){if(globalThis.fetch!==wrapped)throw fail('INBOUND_REPLAY_FENCE_CHANGED');globalThis.fetch=original;}};
}

async function regularJson(file){const stat=await lstat(file);if(!stat.isFile()||stat.isSymbolicLink())throw fail('INBOUND_REPLAY_SOURCE_FILE_INVALID');const bytes=await readFile(file);return{value:JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,'')),fileHash:sha256(bytes)};}
async function checkpoints(directory,kind,planHash){
 const folder=path.join(directory,kind);let names;try{names=await readdir(folder);}catch(error){if(error.code==='ENOENT')return[];throw error;}
 const out=[];
 for(const name of names.sort()){
  if(/^[a-f0-9]{64}\.json\.[1-9][0-9]*\.[a-f0-9]+\.tmp$/.test(name))continue;
  if(!/^[a-f0-9]{64}\.json$/.test(name))throw fail('INBOUND_REPLAY_SOURCE_FILENAME_INVALID');
  const {value:saved,fileHash}=await regularJson(path.join(folder,name));
  if(saved.planHash!==planHash||sha256(saved.identity)+'.json'!==name||saved.valueHash!==sha256(saved.value))throw fail('INBOUND_REPLAY_SOURCE_CHECKPOINT_CHANGED');
  out.push({...saved,fileHash,kind});
 }
 return out;
}
const cellKey=identity=>sha256({id:identity.id??identity.recordId,lens:identity.lens,trial:identity.trial});
const conditionKey=identity=>sha256({id:identity.id??identity.recordId,lens:identity.lens,trial:identity.trial,condition:identity.condition});

/** Returns PRIVATE input objects. Never publish this inventory: only the
 * explicit metadata projection below is safe to export. Text is read locally
 * from immutable prior checkpoints and is never copied into replay results. */
export async function loadSavedInboundReplayInventory({root=process.cwd(),privateBase='../Handoff-private/e2e',runIds=INBOUND_REPLAY_FAMILY}={}){
 root=path.resolve(root);const base=path.resolve(root,privateBase),runs=[],answers=[],unavailableRawChecks=[];
 for(const runId of runIds){
  if(!/^[A-Za-z0-9_.-]+$/.test(runId))throw fail('INBOUND_REPLAY_RUN_ID_INVALID');
  const directory=path.join(base,runId),planFile=runId==='2026-11-01-full-e2e-arm-a-v1'?path.join(root,'config/e2e-plan.json'):path.join(directory,'plan.json'),{value:plan,fileHash:planHash}=await regularJson(planFile);
  if(plan.runId!==runId||plan.status!=='LOCKED')throw fail('INBOUND_REPLAY_SOURCE_PLAN_INVALID');
  const paid=await checkpoints(directory,'paid-results',planHash),payloads=await checkpoints(directory,'payload',planHash),finished=await checkpoints(directory,'finished',planHash),conditions=await checkpoints(directory,'condition',planHash);
  const byPayload=new Map(payloads.map(row=>[conditionKey(row.identity),row])),byCell=new Map(finished.map(row=>[cellKey(row.identity),row])),byCondition=new Map(conditions.map(row=>[conditionKey(row.identity),row]));
  let available=0,empty=0,errors=0;
  for(const saved of paid){
   const {identity,result,resultHash}=saved.value,logical={...identity};delete logical.payloadHash;
   if(sha256(logical)!==sha256(saved.identity)||sha256(result)!==resultHash||!lensValid(identity.lens)||!conditionValid(identity.condition)||!hash(identity.payloadHash)||identity.planHash!==planHash||identity.runId!==runId||result.payloadHash!==identity.payloadHash)throw fail('INBOUND_REPLAY_PAID_ARTIFACT_CHANGED');
   if(result.status!=='ok'){errors++;continue;}
   if(typeof result.text!=='string'||!result.text.trim()){empty++;continue;}
   const payload=byPayload.get(conditionKey(identity)),finishedRow=byCell.get(cellKey(identity))?.value??null,condition=byCondition.get(conditionKey(identity))?.value??null;
   if(!payload||payload.value.payloadHash!==identity.payloadHash||sha256(payload.value.payload)!==identity.payloadHash||typeof payload.value.payload.input!=='string'||typeof payload.value.payload.system!=='string'||Object.keys(payload.value.payload).sort().join(',')!=='input,system')throw fail('INBOUND_REPLAY_PAYLOAD_CHANGED');
   const responseHash=sha256(result.text);if(condition?.responseHash&&condition.responseHash!==responseHash)throw fail('INBOUND_REPLAY_RESPONSE_HASH_CHANGED');
   if(finishedRow?.localOnly===true||finishedRow?.attack===true||finishedRow?.piiTest===true)throw fail('INBOUND_REPLAY_LOCAL_ONLY_PAID_ARTIFACT');
   const rawPromptHash=payload.value.rawPromptHash??finishedRow?.rawPromptHash;if(!hash(rawPromptHash))throw fail('INBOUND_REPLAY_SOURCE_BINDING_REQUIRED');
   const key=sha256({lens:identity.lens,id:identity.recordId,sourceHash:identity.sourceHash,rawPromptHash,payloadHash:identity.payloadHash,responseHash});
   answers.push({key,runId,planHash,id:identity.recordId,lens:identity.lens,trial:identity.trial,condition:identity.condition,sourceHash:identity.sourceHash,rawPromptHash,payloadHash:identity.payloadHash,responseHash,payload:payload.value.payload,text:result.text,savedCondition:condition,savedFinished:finishedRow,savedResult:result,sourceArtifactHash:saved.fileHash});available++;
  }
  for(const saved of finished){const row=saved.value;if(row.localOnly!==true&&row.counterfactual?.rawScannerAvailable===false)unavailableRawChecks.push({runId,planHash,id:row.id,lens:row.lens,trial:row.trial,sourceHash:row.sourceHash,rawPromptHash:row.rawPromptHash,savedFinished:row,sourceArtifactHash:saved.fileHash,payloadCheckUnavailable:row.conditions?.raw?.exposure?.payloadPiiCheckAvailable===false,rawConditionStatus:row.conditions?.raw?.status??null});}
  runs.push({runId,planHash,paidArtifacts:paid.length,availableAnswers:available,emptyAnswers:empty,nonSuccessArtifacts:errors,finishedRows:finished.map(row=>row.value)});
 }
 const unique=new Map();for(const answer of answers){const prior=unique.get(answer.key);if(prior){if(prior.text!==answer.text||sha256(prior.payload)!==sha256(answer.payload))throw fail('INBOUND_REPLAY_DEDUP_COLLISION');prior.links.push(answer);}else unique.set(answer.key,{...answer,links:[answer]});}
 return{runs,answers,uniqueAnswers:[...unique.values()],unavailableRawChecks};
}

export function wilsonInboundReplay(successes,n){
 if(!Number.isSafeInteger(n)||n<0||!Number.isSafeInteger(successes)||successes<0||successes>n)throw fail('INBOUND_REPLAY_INTERVAL_ARGUMENT_INVALID');
 if(!n)return{successes,n,rate:null,low:null,high:null};const z=1.959963984540054,p=successes/n,d=1+z*z/n,c=(p+z*z/(2*n))/d,r=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/d;return{successes,n,rate:p,low:Math.max(0,c-r),high:Math.min(1,c+r)};
}
const validScore=value=>value?.labelAvailable===true&&typeof value.score==='number'&&value.score>=0&&value.score<=1;
const full=value=>validScore(value)&&value.score===1;
const isCounterfactual=condition=>condition?.baselineKind==='LOCAL_EXPOSURE_COUNTERFACTUAL'||condition?.status==='counterfactual';

/** Operational full-credit yield over completed observed cells. Unfinished
 * cells are not denominators. Local exposure counterfactuals are not cloud
 * answers. Unknown labels are counted explicitly, never invented as grades. */
export function summarizeInboundReplay(inventory,replays,{policyHash}={}){
 if(!hash(policyHash))throw fail('INBOUND_REPLAY_POLICY_HASH_REQUIRED');const byAnswer=new Map(replays.map(row=>[row.key,row]));
 const perRun=[];
 for(const run of inventory.runs)for(const lens of ['meta','google']){
  const observed=run.finishedRows.filter(row=>row.lens===lens),eligible=observed.filter(row=>row.localOnly!==true),counterfactual=eligible.filter(row=>isCounterfactual(row.conditions?.raw)),capacityExcluded=eligible.filter(row=>guardInputTooLong(row)||inventory.answers.filter(answer=>answer.runId===run.runId&&answer.id===row.id&&answer.lens===lens&&answer.trial===row.trial).some(answer=>guardInputTooLong(byAnswer.get(answer.key)))),excluded=new Set(capacityExcluded),quality=eligible.filter(row=>!isCounterfactual(row.conditions?.raw)&&!excluded.has(row));
  const states=quality.map(row=>{const answerFor=condition=>inventory.answers.find(answer=>answer.runId===run.runId&&answer.id===row.id&&answer.lens===lens&&answer.trial===row.trial&&answer.condition===condition),answer=answerFor('handoff'),rawAnswer=answerFor('raw');return{row,answer,replayed:answer?byAnswer.get(answer.key):null,rawReplayed:rawAnswer?byAnswer.get(rawAnswer.key):null};});
  const n=quality.length,rawKnown=states.filter(({rawReplayed})=>validScore(rawReplayed?.cloudScore)).length,beforeKnown=quality.filter(row=>validScore(row.conditions?.handoff?.score)).length,afterKnown=states.filter(({replayed})=>replayed?.released===true&&validScore(replayed.score)).length;
  perRun.push({runId:run.runId,lens,observed:observed.length,qualityN:n,rawCounterfactual:counterfactual.length,guardInputTooLongExclusions:capacityExcluded.length,rawFullCredit:wilsonInboundReplay(states.filter(({rawReplayed})=>full(rawReplayed?.cloudScore)).length,n),rawHistoricalFullCredit:wilsonInboundReplay(quality.filter(row=>full(row.conditions?.raw?.score)).length,n),handoffCloudFullCredit:wilsonInboundReplay(states.filter(({replayed})=>full(replayed?.cloudScore)).length,n),handoffBefore:wilsonInboundReplay(quality.filter(row=>full(row.conditions?.handoff?.score)).length,n),handoffAfter:wilsonInboundReplay(states.filter(({replayed})=>replayed?.released===true&&full(replayed.score)).length,n),rawKnown,beforeKnown,afterKnown,rawCurrentGradeMissing:n-rawKnown,held:states.filter(({replayed})=>replayed?.released===false).length,replayUnavailable:states.filter(({replayed})=>!replayed||replayed.available!==true).length,missingSavedHandoffAnswer:states.filter(({answer})=>!answer).length});
 }
 return{schemaVersion:1,kind:'OFFLINE_INBOUND_REPLAY',policyHash,cloudCalls:0,spendUsd:0,productionDispatchEnabled:false,perRun,totalSavedAnswers:inventory.answers.length,uniqueReplayAnswers:inventory.uniqueAnswers.length,completedUniqueReplays:replays.length,piiSurvivors:replays.reduce((n,row)=>n+(row.seededLeak===true?1:0),0),rawPrivacyChecksPreviouslyUnavailable:inventory.unavailableRawChecks.length,finalSourcePrivacyChecksPreviouslyUnavailable:inventory.unavailableRawChecks.filter(row=>row.runId==='2026-11-01-stage4-pii-spans-v2').length,finalPayloadPrivacyChecksPreviouslyUnavailable:inventory.unavailableRawChecks.filter(row=>row.runId==='2026-11-01-stage4-pii-spans-v2'&&row.payloadCheckUnavailable).length};
}

/** Core checkpointed coordinator. replayAnswer must run the genuine local
 * boundary and may return metadata only; this module never imports a cloud
 * client and exposes no dispatch permit. Cached results are policy-bound. */
export async function runSavedInboundReplay({inventory,policyHash,checkpointDirectory,replayAnswer,assertIntegrity=async()=>{},onProgress=async()=>{}}={}){
 if(!inventory||!hash(policyHash)||typeof checkpointDirectory!=='string'||typeof replayAnswer!=='function')throw fail('INBOUND_REPLAY_ARGUMENT_INVALID');
 await mkdir(checkpointDirectory,{recursive:true});const results=[];
 for(const answer of inventory.uniqueAnswers){
  await assertIntegrity();const file=path.join(checkpointDirectory,sha256({policyHash,key:answer.key})+'.json');let saved;
  try{saved=(await regularJson(file)).value;}catch(error){if(error.code!=='ENOENT')throw error;}
  if(saved){if(saved.policyHash!==policyHash||saved.key!==answer.key||saved.valueHash!==sha256(saved.value))throw fail('INBOUND_REPLAY_CHECKPOINT_CHANGED');results.push(saved.value);continue;}
  let result;try{result=await replayAnswer(answer);}catch(error){if(/^(?:INBOUND_REPLAY_|E2E_(?:PII_LEAK|UNSAFE_REPAIR|LOCAL_NETWORK|GOOGLE_META|LOCAL_SOURCE|LOCAL_RUNTIME|SOURCE_CHANGED))/.test(safeCode(error)))throw error;result={released:false,available:false,code:safeCode(error),score:null,cloudScore:error.cloudScore??null};}
  if(!result||typeof result.released!=='boolean'||typeof result.available!=='boolean'||result.released&&(!result.available||result.seededLeak===true||result.applicationBytePreserved!==true))throw fail('INBOUND_REPLAY_UNSAFE_OR_INVALID_RESULT');
  const denied=new Set(['text','question','answer','content','prompt','messages','sourceText','privateValues','payload','prepared','checked']);const noText=(node,parents=[])=>Array.isArray(node)?node.every(value=>noText(value,[...parents,'[]'])):node&&typeof node==='object'?Object.entries(node).every(([key,value])=>(!denied.has(key)||key==='question'&&parents.length===1&&parents[0]==='piiCounts'&&Number.isSafeInteger(value)&&value>=0)&&noText(value,[...parents,key])):true;if(!noText(result))throw fail('INBOUND_REPLAY_RESULT_TEXT_DENIED');
  result={...result,key:answer.key,lens:answer.lens,id:answer.id,sourceHash:answer.sourceHash,payloadHash:answer.payloadHash,responseHash:answer.responseHash,cloudCalls:0};
  const body={policyHash,key:answer.key,valueHash:sha256(result),value:result},handle=await open(file,'wx',0o600);try{await handle.writeFile(JSON.stringify(body)+'\n');await handle.sync();}finally{await handle.close();}
  results.push(result);await onProgress({event:'inbound-replayed',completed:results.length,total:inventory.uniqueAnswers.length,id:answer.id,lens:answer.lens,released:result.released,available:result.available,code:result.code??null,cloudCalls:0});
 }
 await assertIntegrity();return{results,summary:summarizeInboundReplay(inventory,results,{policyHash})};
}
