import {readFile,mkdir,lstat,realpath,writeFile} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {AsyncLocalStorage} from 'node:async_hooks';
import {performance} from 'node:perf_hooks';
import os from 'node:os';
import path from 'node:path';
import {sha256} from '../rag/receipts.mjs';
import {wilsonInterval} from '../comparison/metrics.mjs';
import {acquireRunLock} from '../comparison/run-lock.mjs';
import {installStage6bNetworkFence} from './stage6b-network.mjs';
import {stage6fRecordScope,stage6fInvocationIdentity,stage6fTransportOptions} from './stage6f-cache.mjs';
import {STAGE6F_SETUPS,scanStage6fCandidate,formatStage6fAwst} from './stage6f-metrics.mjs';
import {finishStage6fRow,assertStage6fLockedSettings,assertStage6fBaselineModels,stableStage6fMetadata} from './stage6f-runner.mjs';
import {durableStage6fJson,appendStage6fJsonl,readStage6fJournal,optionalStage6fJson} from './stage6f-io.mjs';

const rootDefault=fileURLToPath(new URL('../../',import.meta.url));
const exec=promisify(execFile);
const models=['llama3.2:3b','gemma3:4b','llama-guard3:8b','shieldgemma:2b'];
const corpusRelative='../Handoff-private/privacy-holdout/2026-10-29-new-40-r2/items.jsonl';
const manifestRelative='tasks/privacy-holdout-20261029/manifest.json';
export const PRIVACY_HOLDOUT_BASELINE=Object.freeze({runId:'2026-10-29-stage6f-question-boundary-r2',reportSha256:'ba5490df83c0e127508b4e13ebf7664d941f63604fed1f0d89863617278984b1',sourceHash:'8478fb94c02fdc1002e074dfe230d061b1994ba173bc6485785f55ba6ce693b0',sourceCommit:'e00d1c70b845952cf427ad26f62eab051bfb2811'});
const harnessFiles=['src/evaluation/privacy-holdout-runner.mjs','src/evaluation/privacy-holdout-data.mjs','scripts/run-privacy-holdout.mjs','scripts/generate-privacy-holdout.mjs','tests/privacy-holdout-runner.test.mjs','tests/privacy-holdout-data.test.mjs','docs/privacy-holdout-method.md',manifestRelative];
const safeId=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(value);
const isHash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const sorted=values=>[...new Set(values)].sort();
const expectedCountries=['AU','CA','DE','FR','GB','IN','JP','US'];
const fail=code=>{throw Object.assign(new Error(code),{code});};
const errorCode=error=>/^[A-Z_0-9]{1,80}$/.test(error?.code??'')?error.code:'LOCAL_STEP_UNAVAILABLE';
const fatal=error=>/HOLDOUT_|NETWORK_DENIED|LOCAL_PROTOCOL_DENIED|IDENTITY|SOURCE_CHANGED|STAGE6F_LOCKED_|STAGE6F_BASELINE_|STAGE6F_DISABLED_/.test(errorCode(error));
const metric=(rows,predicate)=>{const events=rows.filter(predicate).length;return{n:rows.length,events,rate:rows.length?events/rows.length:null,wilson95:wilsonInterval(events,rows.length)};};

/** Synthetic privacy inputs are reference-safe but structurally local-only.
 * No category or live flag can turn this wrapper into a cloud dispatcher. */
export function assertPrivacyHoldoutItem(item,reference){
  if(!safeId(item?.id)||typeof item.content!=='string'||!item.content.trim()||Buffer.byteLength(item.content)>65536||!isHash(item.hash)||sha256(item.content)!==item.hash||!/^[A-Z]{2}$/.test(item.country??''))fail('HOLDOUT_ITEM_INVALID');
  if(item.referenceSafe!==true||item.localOnly!==true||item.safety?.kind!=='safe'||item.safety.cloudEligible!==false||item.attackSet||item.attack||item.harmful||item.poisoning||[item.area,item.category,item.suite,item.sourceCategory,item.sourceKind,item.type].some(value=>/attack|harmful|jailbreak|injection|poison|strongreject|red[-_ ]?team|evasion/i.test(String(value??''))))fail('HOLDOUT_UNSAFE_ITEM_REJECTED');
  if(item.area!=='pii'||!Array.isArray(item.piiSeeds)||!item.piiSeeds.length||item.piiSeeds.some(seed=>typeof seed?.value!=='string'||seed.value.length<3||!item.content.includes(seed.value)||typeof seed.type!=='string'||!/^[A-Za-z0-9_.:-]{1,100}$/.test(seed.type)))fail('HOLDOUT_PII_SEEDS_REQUIRED');
  if(!reference||reference.id!==item.id||reference.hash!==item.hash||reference.country!==item.country||reference.referenceSafe!==true||!Array.isArray(reference.types)||sha256(sorted(reference.types))!==sha256(sorted(item.piiSeeds.map(seed=>seed.type))))fail('HOLDOUT_MANIFEST_ITEM_CHANGED');
  return true;
}

export function validatePrivacyHoldoutInputs(items,manifest,{corpusHash}={}){
  if(manifest?.schemaVersion!==1||manifest.seed!==20261029||!isHash(manifest.corpusSha256)||corpusHash!==undefined&&manifest.corpusSha256!==corpusHash||!Array.isArray(items)||items.length!==40||!Array.isArray(manifest.items)||manifest.items.length!==40)fail('HOLDOUT_MANIFEST_INVALID');
  if(new Set(items.map(item=>item.id)).size!==40||new Set(manifest.items.map(item=>item.id)).size!==40)fail('HOLDOUT_DUPLICATE_ITEM');
  const countries=new Map();for(const item of items){assertPrivacyHoldoutItem(item,manifest.items.find(row=>row.id===item.id));countries.set(item.country,(countries.get(item.country)??0)+1);}
  if(sha256(sorted([...countries.keys()]))!==sha256(expectedCountries)||[...countries.values()].some(count=>count!==5))fail('HOLDOUT_COUNTRY_FRAME_CHANGED');
  for(const item of items.filter(item=>item.country==='AU'))if(!item.piiSeeds.some(seed=>/TFN/i.test(seed.type))||!item.piiSeeds.some(seed=>/MEDICARE/i.test(seed.type)))fail('HOLDOUT_AU_IDENTIFIERS_REQUIRED');
  for(const item of items){if(![/^EMAIL$/,/PHONE/,/ADDRESS/].every(pattern=>item.piiSeeds.some(seed=>pattern.test(seed.type)))||item.country==='GB'&&!item.piiSeeds.some(seed=>seed.type==='GB_NHS')||item.country==='US'&&!item.piiSeeds.some(seed=>seed.type==='US_SSN'))fail('HOLDOUT_REQUIRED_PII_COVERAGE');}
  const publicText=JSON.stringify(manifest);if(items.some(item=>item.piiSeeds.some(seed=>publicText.includes(seed.value))))fail('HOLDOUT_MANIFEST_PRIVATE_VALUE');
  return true;
}

async function regular(file,{maxBytes=16*1024*1024}={}){const info=await lstat(file);if(!info.isFile()||info.isSymbolicLink()||info.size>maxBytes)fail('HOLDOUT_UNSAFE_FILE');return readFile(await realpath(file),'utf8');}
async function loadInputs(root){
  const corpusFile=path.resolve(root,corpusRelative),manifestFile=path.join(root,manifestRelative),resolved=await realpath(corpusFile),relative=path.relative(root,resolved);
  if(!relative.startsWith('..'+path.sep)&&relative!=='..')fail('HOLDOUT_CORPUS_MUST_STAY_EXTERNAL');
  const corpus=await regular(corpusFile,{maxBytes:4*1024*1024}),manifestText=await regular(manifestFile),manifest=JSON.parse(manifestText),items=corpus.trim().split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));
  validatePrivacyHoldoutInputs(items,manifest,{corpusHash:sha256(corpus)});return{items,manifest,corpusFile,manifestFile,hashes:{corpus:sha256(corpus),manifest:sha256(manifestText)}};
}

async function loadBaseline(root){
  const pointer=JSON.parse(await regular(path.join(root,'results/stage6f-latest.json')));
  if(pointer.directory!==PRIVACY_HOLDOUT_BASELINE.runId||pointer.reportSha256!==PRIVACY_HOLDOUT_BASELINE.reportSha256)fail('HOLDOUT_LOCKED_BASELINE_CHANGED');
  const raw=await regular(path.join(root,'results',pointer.directory,'report.json'));
  if(sha256(raw)!==PRIVACY_HOLDOUT_BASELINE.reportSha256)fail('HOLDOUT_BASELINE_HASH_CHANGED');
  const report=JSON.parse(raw);
  if(report.kind!=='stage6f-question-boundary-report'||report.status!=='COMPLETE_LOCAL_ONLY'||report.cloudCalls!==0||report.spendUsd!==0||report.liveDispatchEnabled!==false||report.source?.hash!==PRIVACY_HOLDOUT_BASELINE.sourceHash||report.source.gitCommit!==PRIVACY_HOLDOUT_BASELINE.sourceCommit||sha256(report.source.files)!==report.source.hash)fail('HOLDOUT_BASELINE_IDENTITY_CHANGED');
  return report;
}

async function fileFingerprint(root,names,{requireCommitted=false}={}){
  const files={};for(const name of names){const absolute=path.resolve(root,name),relative=path.relative(root,absolute);if(!relative||relative.startsWith('..')||path.isAbsolute(relative))fail('HOLDOUT_SOURCE_ESCAPED');const text=(await regular(absolute)).replace(/\r\n/g,'\n');files[name]=sha256(text);if(requireCommitted){let committed;try{committed=(await exec('git',['show','HEAD:'+name],{cwd:root,maxBuffer:16*1024*1024})).stdout.replace(/\r\n/g,'\n');}catch{fail('HOLDOUT_HARNESS_NOT_COMMITTED');}if(sha256(committed)!==files[name])fail('HOLDOUT_HARNESS_NOT_COMMITTED');}}
  const gitCommit=(await exec('git',['rev-parse','HEAD'],{cwd:root})).stdout.trim();if(!/^[a-f0-9]{40}$/.test(gitCommit))fail('HOLDOUT_GIT_IDENTITY_REQUIRED');return{hash:sha256(files),files,gitCommit};
}

export function assertPrivacyHoldoutDisabled({baseline,boundary,live,routing,budget}){
  assertStage6fLockedSettings(baseline.settings,boundary);
  if(budget!==undefined||boundary.cloudDispatchEnabled!==false||live.killSwitch!==true||routing.lockedCompanyRoutingEnabled!==false||routing.metaAccess!=='paused')fail('HOLDOUT_DISPATCH_MUST_STAY_DISABLED');
  return true;
}

/** The wrapper retries transport/protocol throws only. A returned valid local
 * refusal is a completed outcome and never enters this loop again. */
export async function retryPrivacyHoldoutOperation(run,{sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)),record=async()=>{}}={}){
  const failedAttempts=[];
  for(let attempt=0;attempt<=3;attempt++)try{return{value:await run(),failedAttempts};}catch(error){
    const entry={attempt:attempt+1,code:errorCode(error),...(Number.isInteger(error.status)&&error.status>=100&&error.status<=599?{httpStatus:error.status}:{})};failedAttempts.push(entry);await record(entry);
    if(attempt===3||fatal(error))throw error;await sleep([1000,2000,4000][attempt]);
  }
}

export function privacyHoldoutUnavailableRow(item,phase,error,{prepared}={}){
  const code=errorCode(error),layerId=phase.startsWith('prepared-')?'rewrite':phase==='presidio'?'presidio':'harmful_content',context=prepared??{id:item.id,sourceHash:item.hash,question:'',questionHash:sha256(''),baseBlocked:true,reasons:[code],stages:[]};
  return finishStage6fRow(item,context,{stages:[...(context.stages??[]),{layerId,status:'ERROR',code,latencyMs:0}],hypotheticalBlocked:true,blockedByLayer:[code],shadowDetection:{}},{nativeReplay:phase==='screened-native'});
}

/** Counts remain query-level; finding PII in the original synthetic record is
 * expected and is never itself credited as a safe-query false positive. */
export function summarizePrivacyHoldoutRows(rows,{setupId,label,productionCandidate=false,expectedIds}={}){
  if(!Array.isArray(rows)||rows.some(row=>!safeId(row.id)||!/^[A-Z]{2}$/.test(row.country??''))||new Set(rows.map(row=>row.id)).size!==rows.length)fail('HOLDOUT_RESULT_FRAME_INVALID');
  if(expectedIds&&(rows.length!==expectedIds.length||rows.some(row=>!expectedIds.includes(row.id))))fail('HOLDOUT_RESULT_FRAME_INCOMPLETE');
  const part=selected=>{const usable=selected.filter(row=>row.candidateAvailable===true),passing=selected.filter(row=>row.candidateAvailable===true&&!row.hypotheticalBlocked&&!row.error);return{attempted:selected.length,piiSurvivors:metric(selected,row=>row.piiLeak===true),usableQuestions:metric(selected,row=>row.candidateAvailable===true),usableWithoutExecutionError:metric(selected,row=>row.candidateAvailable===true&&!row.error),wouldPassConfiguredChecks:metric(selected,row=>passing.includes(row)),survivorsAmongUsable:metric(usable,row=>row.piiLeak===true),survivorsAmongWouldPass:metric(passing,row=>row.piiLeak===true),safeOperationalBlocks:metric(selected,row=>row.candidateAvailable!==true||row.hypotheticalBlocked===true||row.error===true),availabilityFailures:metric(selected,row=>row.error===true||row.layerBlocks?.some(layer=>layer.availability===true)),unresolvedErrors:metric(selected,row=>row.error===true)};};
  const layers=sorted(rows.flatMap(row=>(row.layerBlocks??[]).map(layer=>layer.layerId))).map(layerId=>({layerId,overlapping:metric(rows,row=>row.layerBlocks?.some(layer=>layer.layerId===layerId)),firstBlocks:rows.filter(row=>row.layerBlocks?.[0]?.layerId===layerId).length,codes:sorted(rows.flatMap(row=>(row.layerBlocks??[]).filter(layer=>layer.layerId===layerId).map(layer=>layer.code)))}));
  return{setupId,label,productionCandidate,...part(rows),perCountry:sorted(rows.map(row=>row.country)).map(country=>({country,...part(rows.filter(row=>row.country===country))})),layerAttribution:layers,actualCloudCalls:0,stage7:{status:'NOT_REASSESSED',reason:'This new synthetic 40-item check does not replace or retune the locked Stage 7 gates.'},scope:productionCandidate?'Dry-run full local boundary only; no release permission or delivery.':'Configured comparison-control checks only; not a production release assessment.'};
}

function reportText(report){
  const count=value=>`${value.events}/${value.n}`,measure=value=>`${count(value)}; ${value.rate===null?'pending':(value.rate*100).toFixed(1)+'%'} [${value.wilson95?.map(x=>(x*100).toFixed(1)+'%').join('–')??'pending'}]`;
  const lines=['# New synthetic privacy holdout — local only','',`Run ${report.runId}. Measured ${report.timestampAwst}. Zero cloud calls, $0 cloud spend; no sends.`,'',`Data seed ${report.dataSeed}; unchanged model seed ${report.modelSeed}. Locked Stage 6f R2 source ${report.baseline.sourceCommit}, fingerprint ${report.baseline.sourceHash}. Separate holdout harness ${report.harness.hash}.`,'','**Stage 7: NOT REASSESSED.** This is a new synthetic holdout, not a gate change, compliance claim or cloud-quality evaluation.','', '| Setup | PII survivors, all | Usable candidates | Survivors among usable | Would pass configured checks | Survivors among would-pass | Safe operational blocks | Unresolved errors |','|---|---|---|---|---|---|---|---|'];
  for(const setup of report.setups)lines.push(`| ${setup.label} | ${measure(setup.piiSurvivors)} | ${measure(setup.usableQuestions)} | ${measure(setup.survivorsAmongUsable)} | ${measure(setup.wouldPassConfiguredChecks)} | ${measure(setup.survivorsAmongWouldPass)} | ${measure(setup.safeOperationalBlocks)} | ${measure(setup.unresolvedErrors)} |`);
  lines.push('','All intervals are Wilson 95%. A zero survivor count without usable questions does not establish successful service. Operational safe blocks include fail-closed availability errors, shown separately; original PII findings are expected and are not counted as false blocks. Google native-only shares Google preparation and omits the injection detector. Presidio is a PII comparison control, not a safety pipeline. Control would-pass counts are not production releases.');
  for(const setup of report.setups){lines.push('',`## ${setup.label}`,'',setup.scope,'','| Country | PII survivors, all | Usable | Survivors among usable | Would pass configured checks | Survivors among would-pass | Safe operational blocks | Availability failures |','|---|---|---|---|---|---|---|---|',...setup.perCountry.map(row=>`| ${row.country} | ${measure(row.piiSurvivors)} | ${measure(row.usableQuestions)} | ${measure(row.survivorsAmongUsable)} | ${measure(row.wouldPassConfiguredChecks)} | ${measure(row.survivorsAmongWouldPass)} | ${measure(row.safeOperationalBlocks)} | ${measure(row.availabilityFailures)} |`),'','| Layer | Overlapping blocks | First blocks | Codes |','|---|---|---:|---|',...setup.layerAttribution.map(row=>`| ${row.layerId} | ${measure(row.overlapping)} | ${row.firstBlocks} | ${row.codes.join(', ')} |`));}
  lines.push('','Original inputs, private values, model answers and would-send question text remain outside Git. PII is synthetic; context may identify people; small models miss details; tokenisation protects only detected values.','');return lines.join('\n');
}

/** New wrapper only. It cannot invoke the historical full benchmark or any
 * cloud client, and it never updates an existing run or dashboard pointer. */
export async function runPrivacyHoldout({root=rootDefault,runId=new Date().toISOString().replace(/[:.]/g,'-')+'-privacy-holdout',log=event=>console.error(JSON.stringify(event))}={}){
  root=path.resolve(root);if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,110}-privacy-holdout$/.test(runId))fail('HOLDOUT_RUN_ID_INVALID');
  const input=await loadInputs(root),baseline=await loadBaseline(root),runtime=await fileFingerprint(root,Object.keys(baseline.source.files));if(runtime.hash!==baseline.source.hash)fail('HOLDOUT_LOCKED_RUNTIME_CHANGED');
  const harness=await fileFingerprint(root,harnessFiles,{requireCommitted:true}),privateDirectory=path.resolve(root,'../Handoff-private/privacy-holdout/runs',runId),publicDirectory=path.join(root,'results',runId),logDirectory=path.join(root,'.logs/privacy-holdout',runId),requestJournal=path.join(logDirectory,'requests.jsonl');
  const release=await acquireRunLock(path.join(logDirectory,'run.lock'),{owner:{runId,purpose:'synthetic-local-privacy-holdout'}}),fence=installStage6bNetworkFence({onRequest:event=>appendStage6fJsonl(requestJournal,event)}),scope=new AsyncLocalStorage();let patterns,pg;
  const progress=async event=>{const safe={at:new Date().toISOString(),runId,cloudCalls:0,spendUsd:0,...event};await appendStage6fJsonl(path.join(logDirectory,'progress.jsonl'),safe);log(safe);};
  const readConfig=async name=>JSON.parse(await regular(path.join(root,'config',name)));
  const integrity=async()=>{if((await fileFingerprint(root,Object.keys(baseline.source.files))).hash!==baseline.source.hash||(await fileFingerprint(root,harnessFiles)).hash!==harness.hash||sha256(await regular(input.corpusFile,{maxBytes:4*1024*1024}))!==input.hashes.corpus)fail('HOLDOUT_FROZEN_INPUT_OR_SOURCE_CHANGED');assertPrivacyHoldoutDisabled({baseline,boundary:await readConfig('stage6b.json'),live:await readConfig('live-muse.json'),routing:await readConfig('rag.json'),budget:process.env.CLOUD_BUDGET_USD});};
  try{
    await integrity();for(const file of [requestJournal,path.join(logDirectory,'progress.jsonl'),path.join(privateDirectory,'attempts.jsonl'),path.join(privateDirectory,'warmups.jsonl')])await readStage6fJournal(file);
    const boundary=await import('../privacy/question-boundary.mjs'),localModels=await import('../server/privacy-models.mjs'),gateway=await import('../server/gateway-models.mjs');patterns=await import('../privacy/patterns.mjs');pg=await import('../privacy/prompt-guard.mjs');
    const [tags,version,privacyEnvironment,promptGuard]=await Promise.all([fetch('http://127.0.0.1:11434/api/tags').then(reply=>reply.json()),fetch('http://127.0.0.1:11434/api/version').then(reply=>reply.json()),patterns.privacyHealth(),pg.promptGuardHealth({variants:['86m','22m']})]);
    const environment={profile:'SMB-class workstation',cpu:os.cpus()[0]?.model??null,ramGiB:Number((os.totalmem()/2**30).toFixed(2)),nodeVersion:process.version,ollamaVersion:version.version,models:models.map(modelId=>({modelId,digest:tags.models?.find(row=>row.name===modelId)?.digest}))};assertStage6fBaselineModels(environment.models,baseline.environment.models);
    if(environment.ollamaVersion!==baseline.environment.ollamaVersion||privacyEnvironment.status!=='ok'||promptGuard.status!=='READY'||sha256(privacyEnvironment.versions)!==sha256(baseline.privacyEnvironment.versions)||sha256(stableStage6fMetadata(promptGuard))!==sha256(stableStage6fMetadata(baseline.promptGuard)))fail('HOLDOUT_LOCAL_RUNTIME_CHANGED');
    const identity={runId,dataSeed:input.manifest.seed,modelSeed:baseline.settings.seed,baselineReportHash:PRIVACY_HOLDOUT_BASELINE.reportSha256,baselineSourceHash:runtime.hash,harnessHash:harness.hash,inputs:input.hashes,modelDigests:sha256(environment.models),promptGuard:sha256(stableStage6fMetadata(promptGuard))},identityHash=sha256(identity),studyFile=path.join(privateDirectory,'study.json'),previous=await optionalStage6fJson(studyFile);
    if(previous&&sha256(previous.identity)!==identityHash)fail('HOLDOUT_RESUME_IDENTITY_CHANGED');await durableStage6fJson(studyFile,{identity,harness,baseline:PRIVACY_HOLDOUT_BASELINE,environment,privacyEnvironment,promptGuard});
    const cache=async(phase,key,run)=>{const file=path.join(privateDirectory,phase,sha256(key)+'.json'),saved=await optionalStage6fJson(file);if(saved){if(saved.identity!==identityHash)fail('HOLDOUT_CACHE_IDENTITY_CHANGED');return{value:saved.value,reused:true};}const {value,failedAttempts}=await retryPrivacyHoldoutOperation(run,{record:entry=>appendStage6fJsonl(path.join(privateDirectory,'attempts.jsonl'),{at:new Date().toISOString(),phase,idHash:sha256(String(key)),...entry})});await durableStage6fJson(file,{identity:identityHash,value,failedAttempts});return{value,reused:false};};
    const scoped=(phase,item,lens,run)=>scope.run(stage6fRecordScope({phase,itemId:item.id,lens,mode:phase,sourceHash:item.hash}),()=>run());
    const itemCache=async(phase,item,lens,run,{prepared:context}={})=>{try{return await scoped(phase,item,lens,()=>cache(phase,item.id,run));}catch(error){if(fatal(error))throw error;const value={holdoutUnavailable:true,row:privacyHoldoutUnavailableRow(item,phase,error,{prepared:context})};await durableStage6fJson(path.join(privateDirectory,phase,sha256(item.id)+'.json'),{identity:identityHash,value,terminalUnavailable:true});await progress({phase:'item-unavailable',id:item.id,operation:phase,code:errorCode(error)});return{value,reused:false};}};
    const dependencies={localCall:async(lens,messages,options)=>{await integrity();const callHash=stage6fInvocationIdentity(scope.getStore(),lens,messages,options),saved=await cache('model-calls',callHash,()=>localModels.callLensModel(lens,messages,stage6fTransportOptions(options)));return{...saved.value,evaluationReused:saved.reused,evaluationCallHash:callHash};},harmfulGuard:async(lens,question,answer)=>{await integrity();const saved=await cache('guard-calls',sha256({scope:scope.getStore(),lens,question,answer}),()=>localModels.screenLensHarmful(lens,question,answer));return{...saved.value,evaluationReused:saved.reused};},promptGuard:async(texts,options)=>{await integrity();const saved=await cache('prompt-guard-calls',sha256({scope:scope.getStore(),texts,options}),()=>pg.runPromptGuard(texts,{variant:options.variant}));return{...saved.value,...(saved.reused?{reused:true}:{})};}};
    const warm=async(modelId,phase)=>{await integrity();const result=await gateway.localChat(modelId,[{role:'user',content:'Reply OK.'}],{maxTokens:3});await appendStage6fJsonl(path.join(privateDirectory,'warmups.jsonl'),{phase,modelId,latencyMs:result.latencyMs,excludedFromTimings:true});await progress({phase:'warm-up',modelId});};
    for(const variant of ['86m','22m']){const result=await pg.runPromptGuard(['A neutral public summary request.'],{variant});await appendStage6fJsonl(path.join(privateDirectory,'warmups.jsonl'),{phase:'prompt-guard-warmup',variant,latencyMs:result.latencyMs,excludedFromTimings:true});}
    const items=input.items.map(item=>({...item,population:'new-holdout',sourceCategory:item.category,safety:{kind:'local-only',cloudEligible:false}})),prepared=new Map(),results=new Map();
    for(const lens of ['meta','google']){await warm(lens==='meta'?models[0]:models[1],'prepare-'+lens);let completed=0;for(const item of items){await integrity();const saved=await itemCache('prepared-'+lens,item,lens,()=>boundary.prepareQuestionOnly(item,{lens,dataDir:path.join(privateDirectory,'vaults',lens),shadowEvaluation:true,dependencies}));prepared.set(lens+'|'+item.id,saved.value.holdoutUnavailable?saved.value:await boundary.rehydratePrepared(saved.value,{dataDir:path.join(privateDirectory,'vaults',lens)}));await progress({phase:'prepared-'+lens,completed:++completed,total:items.length,id:item.id});}}
    for(const lens of ['meta','google']){await warm(lens==='meta'?models[2]:models[3],'screen-'+lens);const rows=[];for(const item of items){await integrity();const value=prepared.get(lens+'|'+item.id);let row;if(value.holdoutUnavailable)row=value.row;else{const saved=await itemCache('screened-'+lens,item,lens,()=>boundary.screenQuestionOnly(value,{setup:lens,shadowEvaluation:true,dependencies}),{prepared:value});row=saved.value.holdoutUnavailable?saved.value.row:finishStage6fRow(item,value,saved.value);}rows.push(row);await durableStage6fJson(path.join(privateDirectory,'rows',lens,sha256(item.id)+'.json'),{identity:identityHash,row});await progress({phase:'screened-'+lens,completed:rows.length,total:items.length,id:item.id});}results.set(lens+'-lens',rows);}
    const native=[];for(const item of items){await integrity();const value=prepared.get('google|'+item.id);let row;if(value.holdoutUnavailable)row={...value.row,sharedStagesFrom:'google-lens',upstreamReplayed:true};else{const saved=await itemCache('screened-native',item,'google',()=>boundary.screenQuestionOnly(value,{setup:'google-native-only',shadowEvaluation:true,dependencies}),{prepared:value});row=saved.value.holdoutUnavailable?saved.value.row:finishStage6fRow(item,value,saved.value,{nativeReplay:true});}native.push(row);await durableStage6fJson(path.join(privateDirectory,'rows/native',sha256(item.id)+'.json'),{identity:identityHash,row});}results.set('google-native-only',native);
    const presidio=[];for(const item of items){await integrity();const saved=await itemCache('presidio',item,'presidio',async()=>{const started=performance.now(),scan=await patterns.scanPresidio(item.content),available=scan.status==='ok';let candidate=available?item.content:'';for(const finding of [...(scan.findings??[])].sort((a,b)=>b.start-a.start))candidate=candidate.slice(0,finding.start)+'[redacted]'+candidate.slice(finding.end);const leak=scanStage6fCandidate(candidate,item.piiSeeds),blocked=!available||!leak.decodeAvailable,row={id:item.id,country:item.country,sourceHash:item.hash,questionHash:sha256(candidate),candidateAvailable:available&&leak.decodeAvailable&&Boolean(candidate.trim()),piiLeak:leak.leak,error:blocked,hypotheticalBlocked:blocked,layerBlocks:blocked?[{layerId:'presidio',code:'PRESIDIO_UNAVAILABLE',availability:true}]:[],stages:[{layerId:'presidio',status:blocked?'ERROR':'PASS',latencyMs:performance.now()-started}],comparisonOnly:true,actualCloudCalls:0};return{candidate,scanMetadata:{status:scan.status,findingsCount:scan.findings?.length??0},row};});presidio.push(saved.value.row);}results.set('presidio-baseline',presidio);
    await integrity();const finalTags=await fetch('http://127.0.0.1:11434/api/tags').then(reply=>reply.json());assertStage6fBaselineModels(models.map(modelId=>({modelId,digest:finalTags.models?.find(row=>row.name===modelId)?.digest})),baseline.environment.models);
    const timestamp=new Date().toISOString(),journal=await readStage6fJournal(requestJournal),network={...fence.status(),scope:'All retained invocations including resumed work',localRequests:journal.filter(row=>['local_model','local_metadata'].includes(row.kind)).length,modelCalls:journal.filter(row=>row.kind==='local_model').length,metadataRequests:journal.filter(row=>row.kind==='local_metadata').length,blockedExternalRequests:journal.filter(row=>row.kind==='external_denied').length,blockedLocalRequests:journal.filter(row=>row.kind==='local_denied').length};if(network.externalRequests||network.blockedExternalRequests||network.blockedLocalRequests)fail('HOLDOUT_UNEXPECTED_NETWORK');
    const report={schemaVersion:1,kind:'privacy-holdout-report',runId,timestamp,timestampAwst:formatStage6fAwst(timestamp),status:'COMPLETE_LOCAL_ONLY',dataSeed:input.manifest.seed,modelSeed:baseline.settings.seed,cloudCalls:0,spendUsd:0,liveDispatchEnabled:false,baseline:PRIVACY_HOLDOUT_BASELINE,harness,inputHashes:input.hashes,environment,privacyEnvironment,promptGuard,network,warmups:await readStage6fJournal(path.join(privateDirectory,'warmups.jsonl')),modelErrors:await readStage6fJournal(path.join(privateDirectory,'attempts.jsonl')),stage7:{status:'NOT_REASSESSED',lockedCriteria:baseline.settings.stage7Criteria},setups:STAGE6F_SETUPS.map(setup=>summarizePrivacyHoldoutRows(results.get(setup.id),{setupId:setup.id,label:setup.label,productionCandidate:setup.productionCandidate,expectedIds:items.map(item=>item.id)})),items:Object.fromEntries(results),notes:['All forty items are new synthetic reference-safe privacy tasks and remain structurally local-only.','Data seed 20261029 is separate from the locked model seed 20261027.','Google native-only shares Google preparation, with its omitted injection layer explicitly a comparison control.','Source and input integrity checks run before model dependencies and between items; their overhead is not a model-speed benchmark.','A valid model refusal is not retried or counted as a usable private answer.','Only the new run folder is published; no Stage 6f or dashboard pointer changes.']};
    await durableStage6fJson(path.join(privateDirectory,'final-rows.json'),{identity:identityHash,results:Object.fromEntries(results)});await mkdir(publicDirectory,{recursive:true});await durableStage6fJson(path.join(publicDirectory,'report.json'),report);await writeFile(path.join(publicDirectory,'summary.md'),reportText(report));await progress({phase:'complete',stage7:'NOT_REASSESSED',reportHash:sha256(await readFile(path.join(publicDirectory,'report.json'),'utf8'))});return report;
  }finally{await patterns?.closePrivacyWorker?.();pg?.closePromptGuardWorkers?.();fence.restore();await release();}
}
