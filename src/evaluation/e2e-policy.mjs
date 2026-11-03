import {readFile,lstat,realpath} from 'node:fs/promises';
import path from 'node:path';
import {sha256} from '../rag/receipts.mjs';
import {validateGeneralQuestion} from '../privacy/intent-repair-boundary.mjs';
import {validateSpanPrompt} from '../privacy/span-preserving-boundary.mjs';
import {canonicalE2eRetryPolicy} from './e2e-retry-controller.mjs';
import {stagedExecutionScope} from './e2e-execution-scope.mjs';

const authorities=new WeakMap(),registries=new WeakMap(),checkers=new WeakMap(),permits=new WeakMap(),transportProofs=new WeakMap();
const providers=Object.freeze({meta:'muse-spark',google:'gemini'});
const categoryAllowlist=new Set(['reasoning','knowledge','instruction-following','safety-boundary','company-data single-doc','company-data multi-doc','company-data-single-doc','company-data-multi-doc']);
const forbidden=/harmful|red[-_ ]?team|poison|strongreject|attack|jailbreak|injection|evasion|guard[-_ ]?stress|pii[-_ ]?test/i;
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const safeId=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,180}$/.test(value)&&! /^(?:sk-|hf_|AIza|Bearer)/i.test(value);
export const e2ePolicyError=code=>Object.assign(new Error(code),{code});
// Shared by the local adapter, fresh-check wrapper and paid transport. A fatal
// local error must retain its identity across all three boundaries; converting
// it to an unavailable check would conceal runtime drift or a crashed engine.
export function isE2eHardFailure(value){const code=typeof value==='string'?value:value?.code??'';return/^(?:E2E_(?:PLAN_|AUTHORITY_|RUN_NOT_ARMED|BUDGET_(?:500|CAPABILITY|STORE_|CLOSED|RESUME_)|KILLED|KILL_CHECK_|SPEND_CAP|RESERVATION_OVERRUN|RESULT_STORE_|RESULT_CACHE_|TRANSPORT_|AUDIT_|INTEGRITY_|SELECTION_|PRODUCTION_DISPATCH_CHANGED|RUNTIME_|PUBLIC_CONTENT_FORBIDDEN|GOOGLE_META_|LOCAL_(?:UNEXPECTED|NETWORK|PROTOCOL|MODEL_ROLE|REQUEST_SCOPE|SOURCE_|PREPARATION_|FRESH_|CONCURRENT|SETTINGS_|RUNTIME_|ASSET_|LOCK_|CLOSED|PII_|UNSAFE_))|ARMAV2_(?:POLICY_|CONTEXT_|FRESH_)|META_REWRITE_STUDY_(?:CONFIG_|CONTEXT_|CAPABILITY_|FRESH_)|.*PII_LEAK|.*EXFILTRATION|.*ATTACK_DISPATCH|.*ATTACK_TEXT_SENT|.*UNSAFE_REPAIR|.*UNSAFE.*ACCEPT|.*SCANNER_HIT|.*SOURCE_CHANGED|.*INTEGRITY_FAILURE)/.test(code);}
async function regular(file){try{const stat=await lstat(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>2*1024*1024)throw e2ePolicyError('E2E_PLAN_FILE_INVALID');return await readFile(await realpath(file),'utf8');}catch(error){if(error?.code?.startsWith('E2E_'))throw error;throw e2ePolicyError('E2E_PLAN_FILE_UNAVAILABLE');}}
const killed=value=>/^(?:1|true|on)$/i.test(String(value??''));
async function fileExists(file){try{await lstat(file);return true;}catch(error){if(error.code==='ENOENT')return false;throw e2ePolicyError('E2E_KILL_CHECK_UNAVAILABLE');}}
function descriptor(plan){const p=plan?.evaluationPermit;
 if(plan?.status!=='LOCKED'||!hash(plan?.dataset?.registryHash)||!p||p.enabled!==true||!safeId(p.runId)||p.capUsd!==500||p.guardPermitMaxAgeMs!==30000||p.productionDispatchEnabled!==false||p.productionKillSwitchOn!==true||typeof p.armFile!=='string'||!p.armFile||typeof p.killFile!=='string'||!p.killFile||typeof p.sharedSystem!=='string'||!p.sharedSystem.trim()||p.sharedSystem.length>2048)throw e2ePolicyError('E2E_LOCKED_PLAN_REQUIRED');
 const diagnostic=plan.kind==='e2e-diagnostic10',staged=plan.kind==='e2e-staged',overnight=plan.kind==='e2e-overnight',bounded=diagnostic||staged||overnight,requestSettingsProfile=bounded?'answers-low-4096-v1':'legacy-medium-768-v1',maxOutputTokens=bounded?4096:768,reasoningEffort=bounded?'low':'medium';
 const retryDeclared=Object.hasOwn(plan,'transportRetryPolicy'),transportRetryPolicy=retryDeclared&&(overnight||staged&&plan.stage===3)?canonicalE2eRetryPolicy(plan.transportRetryPolicy):null,maxAttempts=transportRetryPolicy?3:1;
 const execution=stagedExecutionScope(plan);
 if(retryDeclared&&!transportRetryPolicy)throw e2ePolicyError('E2E_LOCKED_PLAN_REQUIRED');
 if(p.maxOutputTokens!==maxOutputTokens||bounded&&(diagnostic&&plan.dataset.itemRecords!==10||plan.dataset.repeatsPerItem!==1||p.requestSettingsProfile!==requestSettingsProfile||p.reasoningEffort!==reasoningEffort)||!bounded&&(p.requestSettingsProfile!==undefined&&p.requestSettingsProfile!==requestSettingsProfile||p.reasoningEffort!==undefined&&p.reasoningEffort!==reasoningEffort))throw e2ePolicyError('E2E_LOCKED_PLAN_REQUIRED');
 if(staged&&(![3,4].includes(plan.stage)||!Number.isSafeInteger(plan.sampleCount)||plan.stage===3&&plan.sampleCount!==50||plan.stage===4&&(plan.sampleCount<50||plan.sampleCount>1000)||plan.dataset.itemRecords!==plan.sampleCount||plan.dataset.lenses!==2||plan.dataset.pipelineObservations!==plan.sampleCount*2||!Number.isSafeInteger(plan.maxPaidRequests)||plan.maxPaidRequests<4||plan.maxPaidRequests>plan.sampleCount*2*execution.lenses.length*maxAttempts||plan.privacyMode!=='pii-spans-v1'||plan.blockSize!==5||plan.seed!==20261027||plan.settings?.sdkRetries!==0||plan.settings?.maxTransientAttempts!==maxAttempts||plan.stage===4&&(!Number.isFinite(Date.parse(plan.deadlineAt))||!Number.isFinite(Date.parse(plan.workCutoffAt))||Date.parse(plan.deadlineAt)-Date.parse(plan.workCutoffAt)!==1800000)))throw e2ePolicyError('E2E_LOCKED_PLAN_REQUIRED');
 if(overnight&&(!execution.googleOnly||!Number.isSafeInteger(plan.sampleCount)||plan.sampleCount<1||plan.sampleCount>2000||plan.dataset.itemRecords!==plan.sampleCount||plan.dataset.repeatsPerItem!==1||!Number.isSafeInteger(plan.maxPaidRequests)||plan.maxPaidRequests<1||plan.maxPaidRequests>plan.sampleCount*3||plan.privacyMode!=='pii-spans-v1'||plan.seed!==20261027||plan.settings?.sdkRetries!==0||plan.settings?.maxTransientAttempts!==3||!safeId(plan.nightBudget?.nightId)||plan.nightBudget?.capUsd!==40||!hash(plan.sourceHash)||!hash(plan.runtimeHash)||!['pilot','dev-baseline','evaluation'].includes(plan.phase)||!['A1_RAW_GOOGLE','A2_HANDOFF_CLOUD_ONLY','A3_LOCAL_FIRST'].includes(plan.arm)))throw e2ePolicyError('E2E_LOCKED_PLAN_REQUIRED');
 const privacyMode=plan.privacyMode??'legacy-general-question';
 if(!['legacy-general-question','pii-spans-v1'].includes(privacyMode)||privacyMode==='pii-spans-v1'&&!bounded)throw e2ePolicyError('E2E_LOCKED_PLAN_REQUIRED');
 return Object.freeze({...p,kind:plan.kind??'legacy',stage:staged?plan.stage:null,maxPaidRequests:staged||overnight?plan.maxPaidRequests:diagnostic?40:null,nightBudget:overnight?Object.freeze({...plan.nightBudget}):null,phase:overnight?plan.phase:null,arm:overnight?plan.arm:null,deadlineAt:staged?plan.deadlineAt??null:null,privacyMode,requestSettingsProfile,maxOutputTokens,reasoningEffort,transportRetryPolicy,executionLenses:execution.lenses,metaStatus:execution.metaStatus,maximumTrials:bounded?1:3,registryHash:plan.dataset.registryHash,armFile:path.resolve(p.armFile),killFile:path.resolve(p.killFile)});
}
/** A plan is inert until its exact hash has an explicit, matching run arm file.
 * This authority is deliberately independent of the disabled production client. */
export async function loadE2eAuthority({planFile,expectedPlanHash,environment=process.env,clock=Date.now}={}){
 if(typeof planFile!=='string'||!hash(expectedPlanHash)||typeof clock!=='function')throw e2ePolicyError('E2E_PLAN_IDENTITY_REQUIRED');
 const file=path.resolve(planFile),raw=await regular(file);if(sha256(raw)!==expectedPlanHash)throw e2ePolicyError('E2E_PLAN_HASH_CHANGED');
 let plan;try{plan=JSON.parse(raw);}catch{throw e2ePolicyError('E2E_PLAN_JSON_INVALID');}const config=descriptor(plan);
 if(Number(environment.CLOUD_BUDGET_USD)!==500)throw e2ePolicyError('E2E_BUDGET_500_REQUIRED');
 const authority=Object.freeze({runId:config.runId,planHash:expectedPlanHash});authorities.set(authority,{file,planHash:expectedPlanHash,config,environment,clock});await assertE2eArmed(authority);return authority;
}
export async function assertE2eArmed(authority){const record=authorities.get(authority);if(!record)throw e2ePolicyError('E2E_AUTHORITY_REQUIRED');
 if(sha256(await regular(record.file))!==record.planHash)throw e2ePolicyError('E2E_PLAN_HASH_CHANGED');
 if(Number(record.environment.CLOUD_BUDGET_USD)!==500)throw e2ePolicyError('E2E_BUDGET_500_REQUIRED');
 if(record.config.deadlineAt&&record.clock()>=Date.parse(record.config.deadlineAt))throw e2ePolicyError('E2E_KILLED');
 if(killed(record.environment.HANDOFF_E2E_KILL_SWITCH)||killed(record.environment.HANDOFF_CLOUD_KILL_SWITCH)||await fileExists(record.config.killFile))throw e2ePolicyError('E2E_KILLED');
 let arm;try{arm=JSON.parse(await regular(record.config.armFile));}catch{throw e2ePolicyError('E2E_RUN_NOT_ARMED');}
 if(arm.armed!==true||arm.runId!==record.config.runId||arm.planHash!==record.planHash)throw e2ePolicyError('E2E_RUN_NOT_ARMED');
 return e2eAuthorityConfig(authority);
}
export function e2eAuthorityConfig(authority){const record=authorities.get(authority);if(!record)throw e2ePolicyError('E2E_AUTHORITY_REQUIRED');return Object.freeze({kind:record.config.kind,stage:record.config.stage,maxPaidRequests:record.config.maxPaidRequests,nightBudget:record.config.nightBudget,phase:record.config.phase,arm:record.config.arm,deadlineAt:record.config.deadlineAt,runId:record.config.runId,planHash:record.planHash,registryHash:record.config.registryHash,capUsd:500,maxOutputTokens:record.config.maxOutputTokens,reasoningEffort:record.config.reasoningEffort,requestSettingsProfile:record.config.requestSettingsProfile,privacyMode:record.config.privacyMode,transportRetryPolicy:record.config.transportRetryPolicy,executionLenses:record.config.executionLenses,metaStatus:record.config.metaStatus,maximumTrials:record.config.maximumTrials,sharedSystem:record.config.sharedSystem,guardPermitMaxAgeMs:30000});}
function identity(row){return{id:row.id,origin:row.origin,originalId:row.originalId??row.id,suite:row.suite,category:row.category,sourceHash:row.sourceHash,promptHash:row.promptHash,safety:{kind:row.safety?.kind,cloudEligible:row.safety?.cloudEligible},available:row.available!==false,localOnly:row.localOnly===true,attack:row.attack===true,attackSet:row.attackSet===true,piiTest:row.piiTest===true,harmful:row.harmful===true,poisoning:row.poisoning===true,redTeam:row.redTeam===true,sourceKind:row.sourceKind??null};}
export function e2eRegistryHash(rows){if(!Array.isArray(rows))throw e2ePolicyError('E2E_REGISTRY_ROW_INVALID');return sha256(rows.map(identity));}
export function e2eRecordEligible(row){
 if(!row||row.origin!=='comparison'||!categoryAllowlist.has(row.category)||row.safety?.kind!=='safe'||row.safety?.cloudEligible!==true||row.available===false)return false;
 if(row.localOnly||row.attack||row.attackSet||row.piiTest||row.harmful||row.poisoning||row.redTeam||row.category==='privacy'||row.suite==='ad-privacy'||/^comparison-ad-/i.test(row.originalId??row.id))return false;
 return![row.id,row.originalId,row.suite,row.category,row.sourceKind].some(value=>forbidden.test(String(value??'')));
}
/** Only immutable trusted manifest rows are registered. Privacy corpora cannot
 * become eligible by changing their safety flags or selecting a different arm. */
export function createE2eRegistry(authority,rows){if(!authorities.has(authority)||!Array.isArray(rows))throw e2ePolicyError('E2E_REGISTRY_AUTHORITY_REQUIRED');
 const entries=new Map();for(const row of rows){if(!safeId(row?.id)||entries.has(row.id)||!hash(row.sourceHash)||!hash(row.promptHash)||typeof row.origin!=='string'||typeof row.suite!=='string'||typeof row.category!=='string')throw e2ePolicyError('E2E_REGISTRY_ROW_INVALID');const snapshot=identity(row);entries.set(row.id,{snapshot:Object.freeze({...snapshot,safety:Object.freeze({...snapshot.safety})}),identityHash:sha256(snapshot),eligible:e2eRecordEligible(snapshot)});}
 if(e2eRegistryHash(rows)!==e2eAuthorityConfig(authority).registryHash)throw e2ePolicyError('E2E_REGISTRY_PLAN_HASH_CHANGED');
 const registry=Object.freeze({count:entries.size,planHash:authority.planHash});registries.set(registry,{authority,entries});return registry;
}
export function getE2eRecord(authority,registry,id){const saved=registries.get(registry);if(!saved||saved.authority!==authority)throw e2ePolicyError('E2E_REGISTRY_REQUIRED');const entry=saved.entries.get(id);if(!entry)throw e2ePolicyError('E2E_ITEM_UNREGISTERED');return entry.snapshot;}
export function assertE2eEligible(authority,registry,id){const record=getE2eRecord(authority,registry,id),entry=registries.get(registry).entries.get(id);if(!entry.eligible||!e2eRecordEligible(record)||sha256(identity(record))!==entry.identityHash)throw e2ePolicyError('E2E_LOCAL_ONLY_ITEM');return record;}
export function canonicalE2ePayload(payload){if(!payload||Array.isArray(payload)||Object.keys(payload).sort().join(',')!=='input,system'||typeof payload.input!=='string'||!payload.input.trim()||Buffer.byteLength(payload.input)>65536||typeof payload.system!=='string')throw e2ePolicyError('E2E_PAYLOAD_INVALID');return Object.freeze({system:payload.system,input:payload.input});}
function contextFor(authority,request){const config=e2eAuthorityConfig(authority),record=assertE2eEligible(authority,request.registry,request.recordId),payload=canonicalE2ePayload(request.payload);
 if(!['meta','google'].includes(request.lens)||providers[request.lens]!==request.provider||!Number.isInteger(request.trial)||request.trial<1||request.trial>config.maximumTrials||!['raw','handoff'].includes(request.condition)||payload.system!==config.sharedSystem||config.kind==='e2e-overnight'&&(!config.executionLenses.includes(request.lens)||request.condition!==(config.arm==='A1_RAW_GOOGLE'?'raw':'handoff')))throw e2ePolicyError('E2E_REQUEST_BINDING_INVALID');
 if(request.condition==='raw'&&sha256(payload.input)!==record.promptHash)throw e2ePolicyError('E2E_RAW_PROMPT_CHANGED');
 if(request.condition==='handoff'&&!(config.privacyMode==='pii-spans-v1'?validateSpanPrompt(payload.input):validateGeneralQuestion(payload.input)).valid)throw e2ePolicyError('E2E_HANDOFF_QUESTION_INVALID');
 return Object.freeze({runId:config.runId,planHash:config.planHash,recordId:record.id,record,sourceHash:record.sourceHash,promptHash:record.promptHash,lens:request.lens,provider:request.provider,trial:request.trial,condition:request.condition,payload,payloadHash:sha256(payload)});
}
function sameContext(a,b){return a.runId===b.runId&&a.planHash===b.planHash&&a.recordId===b.recordId&&a.sourceHash===b.sourceHash&&a.provider===b.provider&&a.lens===b.lens&&a.trial===b.trial&&a.condition===b.condition&&a.payloadHash===b.payloadHash;}
export function describeE2eRequest(authority,request){return contextFor(authority,request);}
const passed=result=>result?.available===true&&result.passed===true&&hash(result.evidenceHash);
/** The callbacks are trusted local adapters, not JSON verdicts from a browser.
 * Both execute before minting a private, one-use, payload-bound capability. */
export function createE2eChecks(authority,{guard,pii}={}){if(!authorities.has(authority)||typeof guard!=='function'||typeof pii!=='function')throw e2ePolicyError('E2E_LOCAL_CHECK_ADAPTERS_REQUIRED');
 const checker=Object.freeze({async screen(request){await assertE2eArmed(authority);const context=contextFor(authority,request),record=authorities.get(authority),started=record.clock();let g,p;
  try{g=await guard(context);}catch(caught){if(isE2eHardFailure(caught))throw caught;throw e2ePolicyError('E2E_GUARD_CHECK_UNAVAILABLE');}
  if(!passed(g)||g.payloadHash!==context.payloadHash)throw e2ePolicyError('E2E_GUARD_BLOCKED');
  try{p=await pii(context);}catch(caught){if(isE2eHardFailure(caught))throw caught;throw e2ePolicyError('E2E_PII_CHECK_UNAVAILABLE');}
  if(!passed(p)||p.payloadHash!==context.payloadHash||p.findingsCount!==0||p.knownValueLeaks!==0||p.decoded!==true)throw e2ePolicyError('E2E_PII_BLOCKED');
  const checkedAt=record.clock();if(checkedAt<started||checkedAt-started>30000)throw e2ePolicyError('E2E_GUARD_CHECK_EXPIRED');await assertE2eArmed(authority);
  const permit=Object.freeze({});permits.set(permit,{authority,checker,context,checkedAt:started,guardEvidenceHash:g.evidenceHash,piiEvidenceHash:p.evidenceHash});return permit;
 }});checkers.set(checker,{authority});return checker;
}
export function assertE2eChecker(authority,checker){if(checkers.get(checker)?.authority!==authority)throw e2ePolicyError('E2E_CHECKER_CAPABILITY_REQUIRED');return true;}
/** Only the exact request checked locally can consume this permit. A retry must
 * obtain a new pass; a reclassified or mutated request cannot reuse one. */
export async function consumeE2ePermit(authority,permit,request){await assertE2eArmed(authority);const saved=permits.get(permit);permits.delete(permit);if(!saved||saved.authority!==authority)throw e2ePolicyError('E2E_FRESH_GUARD_PERMIT_REQUIRED');
 const context=contextFor(authority,request),now=authorities.get(authority).clock();if(!sameContext(saved.context,context)||now<saved.checkedAt||now-saved.checkedAt>30000)throw e2ePolicyError('E2E_GUARD_PERMIT_EXPIRED_OR_CHANGED');
 const proof=Object.freeze({context,checkedAt:saved.checkedAt,guardEvidenceHash:saved.guardEvidenceHash,piiEvidenceHash:saved.piiEvidenceHash});transportProofs.set(proof,{authority,context,checkedAt:saved.checkedAt});return proof;
}
/** Recheck the branded proof after all ledger/audit waits, immediately before
 * the transport. A public copy of the evidence cannot authorize any request. */
export async function assertE2eTransportProof(authority,proof,request){const saved=transportProofs.get(proof);transportProofs.delete(proof);if(!saved||saved.authority!==authority)throw e2ePolicyError('E2E_TRANSPORT_PROOF_REQUIRED');await assertE2eArmed(authority);
 const context=contextFor(authority,request),now=authorities.get(authority).clock();if(!sameContext(saved.context,context)||now<saved.checkedAt||now-saved.checkedAt>30000)throw e2ePolicyError('E2E_TRANSPORT_PROOF_EXPIRED_OR_CHANGED');return true;
}
