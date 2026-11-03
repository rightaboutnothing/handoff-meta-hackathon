import {assertSpanPrepared} from '../privacy/span-preserving-boundary.mjs';
import {createE2eChecks,e2eAuthorityConfig,assertE2eArmed,e2eRecordEligible,canonicalE2ePayload} from './e2e-policy.mjs';
import {assertE2eBudget} from './e2e-budget.mjs';
import {GOOGLE_RUN_A_ARMS,runAError,runAHash,assertGoogleRunALaunchAllowed,assertGoogleRunALiveOwnerSet} from './google-run-a-plan.mjs';
import {sha256 as ownerHash} from '../rag/receipts.mjs';

const need=(value,code)=>{if(!value)throw runAError(code);};
const isPrivate=record=>record.localOnly===true||record.piiTest===true||record.attack===true||record.attackSet===true||record.harmful===true||record.redTeam===true||record.poisoning===true;

/** The two-stage production generation and existing citation/source/truncation
 * gate are bound here, rather than reimplemented. Merely importing this module
 * cannot load the environment or instantiate a model. The dynamic import is
 * reserved for a separately verified, explicitly armed future execution. */
export async function loadGoogleRunAGenerationFunctions({readiness}={}){
 // Importing local-answer loads the server model/config modules. Fail before
 // that import, even when a caller supplies a lookalike READY object.
 assertGoogleRunALaunchAllowed(readiness);
 const [{generateLocalAnswer},{evaluateAcceptanceGate}]=await Promise.all([import('../comparison/local-answer.mjs'),import('../comparison/acceptance-gates.mjs')]);
 return{generateLocalAnswer,evaluateAcceptanceGate};
}
export function createGoogleRunAGenerationAdapter({functions,prepareLocalEvidence,screenLocalOutput,localCall,modelId='gemma3:4b',onStage=async()=>{}}={}){
 need(modelId==='gemma3:4b'&&typeof functions?.generateLocalAnswer==='function'&&typeof functions?.evaluateAcceptanceGate==='function'&&[prepareLocalEvidence,screenLocalOutput,localCall].every(fn=>typeof fn==='function'),'RUN_A_GENERATION_BINDING_REQUIRED');
 const preparedByResult=new WeakMap();
 return Object.freeze({
  async answerLocal(record,{lens,localModelId}){
   need(lens==='google'&&localModelId===modelId,'RUN_A_GOOGLE_ONLY_REQUIRED');
   const prepared=await prepareLocalEvidence(record);
   need(prepared&&typeof prepared.question==='string','RUN_A_LOCAL_EVIDENCE_REQUIRED');
   const generated=await functions.generateLocalAnswer(modelId,prepared,{variant:'structured',item:record,answerMaxTokens:768,requireClaimCitations:true,dependencies:{call:localCall},onStage}),result={...generated,localEvidenceHash:googleRunALocalEvidenceHash(prepared)};
   preparedByResult.set(result,{record,prepared});return result;
  },
  async restoreLocalAnswer(record,result,context){
   need(context?.lens==='google'&&context.localModelId===modelId,'RUN_A_GOOGLE_ONLY_REQUIRED');
   const prepared=await prepareLocalEvidence(record);
   need(result?.localEvidenceHash===googleRunALocalEvidenceHash(prepared),'RUN_A_LOCAL_RECOVERY_EVIDENCE_CHANGED');
   preparedByResult.set(result,{record,prepared});return result;
  },
  async validateLocalAnswer(record,result){const saved=preparedByResult.get(result);need(saved?.record===record,'RUN_A_GENERATION_BINDING_CHANGED');const gate=functions.evaluateAcceptanceGate(record,result,saved.prepared,{answerCap:768,selfCheckCap:128});return{valid:gate.eligible===true,...gate};},
  async screenLocalOutput(record,result,context){need(preparedByResult.get(result)?.record===record&&context.lens==='google','RUN_A_GENERATION_BINDING_CHANGED');return screenLocalOutput(record,result,context);}
 });
}
export function googleRunALocalEvidenceHash(prepared){
 need(prepared&&typeof prepared.question==='string'&&Array.isArray(prepared.chunks),'RUN_A_LOCAL_EVIDENCE_REQUIRED');
 return ownerHash({questionHash:ownerHash(prepared.question),chunks:prepared.chunks.map(chunk=>({chunkId:chunk.chunkId??null,hash:ownerHash(typeof chunk.text==='string'?chunk.text:''),declaredHash:chunk.hash??null,tool:chunk.verifiedLocalTool===true,provenance:chunk.provenance??null})),completeness:prepared.completeness??null,bestMatchScore:prepared.bestMatchScore??prepared.retrievalScore??prepared.quality??null});
}

/** Prepare three existing Google-only staged child descriptors. They retain
 * the old declared paired frame with Meta explicitly paused; actual Run A
 * execution and reports include GOOGLE ONLY. Unique child runIds separate
 * paid identities for A1/A2/A3 while all scopes use the SAME root US$500 ledger.
 * No authority, arm file, scope, reservation or paid ledger is created here. */
export function googleRunAChildDescriptors({runId,sampleCount=50,sharedBudget,manifestHash}={}){
 need(typeof runId==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,100}$/.test(runId)&&sampleCount===50&&/^[a-f0-9]{64}$/.test(manifestHash??''),'RUN_A_CHILD_GEOMETRY_REQUIRED');
 need(sharedBudget&&typeof sharedBudget.runId==='string'&&/^[a-f0-9]{64}$/.test(sharedBudget.planHash??'')&&sharedBudget.capUsd===500,'RUN_A_SHARED_BUDGET_REQUIRED');
 return GOOGLE_RUN_A_ARMS.map(arm=>({arm,runId:runId+'-'+arm.toLowerCase().replaceAll('_','-'),kind:'e2e-staged',stage:3,sampleCount,seed:20261027,executionLenses:['google'],metaStatus:'PAUSED_PENDING_APPEAL',dataset:{itemRecords:sampleCount,lenses:2,repeatsPerItem:1,pipelineObservations:sampleCount*2,activePipelineObservations:sampleCount,pausedPipelineObservations:sampleCount,manifestHash},condition:arm==='A1_RAW_GOOGLE'?'raw':'handoff',maxPaidRequests:sampleCount*3,sharedBudget:{...sharedBudget},prospectiveOnly:true,armed:false}));
}

/** Future execution bridge. Three ACTUAL armed E2E authorities and scopes must
 * already exist; lookalike JSON objects fail their private owner checks. This
 * creates the EXISTING cloud client (its fresh Guard/PII, resume resultStore,
 * retry controller and shared-budget accounting remain unchanged). It never
 * opens a new dollar ledger. Construction is not invoked by preparation/tests.
 * Its caller must first pass the independent Run A readiness gate. */
export async function createGoogleRunAExistingPaidBridge({children,sharedBudget,readiness,minimumIntervalMs=2000,environment}={}){
 // The preparation stage intentionally has no live capability issuer. Even
 // valid historical child owners cannot bypass the unfinished Run A gates.
 assertGoogleRunALaunchAllowed(readiness);
 assertGoogleRunALiveOwnerSet(readiness,children);
 const rootIdentity=assertE2eBudget(sharedBudget);need(children&&Object.keys(children).sort().join(',')===[...GOOGLE_RUN_A_ARMS].sort().join(','),'RUN_A_CHILD_OWNERS_REQUIRED');
 const descriptors=[];
 for(const arm of GOOGLE_RUN_A_ARMS){const child=children[arm],config=await assertE2eArmed(child.authority),scope=assertE2eBudget(child.budget,{runId:config.runId,planHash:config.planHash});
  need((config.kind==='e2e-staged'&&config.stage===3||config.kind==='e2e-overnight'&&config.arm===arm)&&config.executionLenses.length===1&&config.executionLenses[0]==='google'&&config.metaStatus==='PAUSED_PENDING_APPEAL'&&config.privacyMode==='pii-spans-v1'&&config.maxOutputTokens===4096&&config.reasoningEffort==='low','RUN_A_GOOGLE_AUTHORITY_REQUIRED');
  need(child.budget.file===sharedBudget.file&&scope.sharedLedgerRunId===rootIdentity.runId&&scope.sharedLedgerPlanHash===rootIdentity.planHash,'RUN_A_SHARED_BUDGET_REQUIRED');
  need(child.engine&&['guardPayload','piiPayload'].every(name=>typeof child.engine[name]==='function')&&child.resultStore&&typeof child.auditDirectory==='string','RUN_A_EXISTING_OWNER_REQUIRED');descriptors.push({arm,child,config});
 }
 need(new Set(descriptors.map(row=>row.config.runId)).size===3&&new Set(descriptors.map(row=>row.config.planHash)).size===3,'RUN_A_ARM_PAID_IDENTITY_COLLISION');
 // The SDK/environment-backed module is not imported until every real owner
 // above is verified. Preparation and mock commands cannot reach this import.
 const {googleOnlyRequestEnvironment}=await import('./google-run-a-night.mjs'),requestEnvironment=googleOnlyRequestEnvironment(environment),{createE2eCloudClient}=await import('./e2e-cloud.mjs'),clients=new Map();
 for(const{arm,child}of descriptors){let active=null;const checks=createE2eChecks(child.authority,{guard:context=>{need(active&&context.recordId===active.record.id&&context.lens==='google','RUN_A_ACTIVE_REQUEST_CHANGED');return child.engine.guardPayload(active.record,active.prepared,{payload:context.payload,condition:context.condition,trial:1});},pii:context=>{need(active&&context.recordId===active.record.id&&context.lens==='google','RUN_A_ACTIVE_REQUEST_CHANGED');return child.engine.piiPayload(active.record,active.prepared,{payload:context.payload,condition:context.condition,trial:1});}}),client=createE2eCloudClient({authority:child.authority,budget:child.budget,checks,resultStore:child.resultStore,auditDirectory:child.auditDirectory,environment:requestEnvironment,minimumIntervalMs,maxAttempts:3,retryController:child.retryController});
  clients.set(arm,{child,client,setActive:value=>{need(!active||value===null,'RUN_A_CONCURRENT_REQUEST_FORBIDDEN');active=value;}});
 }
 const requestFor=({arm,record,prepared,payload})=>{const owner=clients.get(arm);need(owner&&e2eRecordEligible(record)&&!isPrivate(record),'RUN_A_STRUCTURALLY_LOCAL_ONLY');const condition=arm==='A1_RAW_GOOGLE'?'raw':'handoff',wire=canonicalE2ePayload(payload);if(condition==='handoff'){assertSpanPrepared(prepared);need(!prepared.baseBlocked&&wire.input===prepared.question,'RUN_A_OUTBOUND_PREPARATION_REQUIRED');}else need(wire.input===record.rawInput,'RUN_A_RAW_BYTES_CHANGED');return{owner,request:{registry:owner.child.registry,recordId:record.id,lens:'google',provider:'gemini',trial:1,condition,payload:wire}};};
 return Object.freeze({
  async send(input){const{owner,request}=requestFor(input);owner.setActive(input);try{return await owner.client.send(request);}finally{owner.setActive(null);}},
  async inspectOutcome(input){const{owner,request}=requestFor(input);return owner.client.inspectOutcome(request);},
  recoveryAdapter(arm){const owner=clients.get(arm);need(owner,'RUN_A_CHILD_OWNERS_REQUIRED');return Object.freeze({client:owner.client,async authenticate({record,prepared,payload}){const bound=requestFor({arm,record,prepared,payload});return bound.owner.client.authenticateOutcome(bound.request);}});},
  identities:descriptors.map(({arm,config})=>({arm,runId:config.runId,planHash:config.planHash,sharedRootIdentityHash:runAHash(rootIdentity)})),
  productionDispatchEnabled:false,lenses:Object.freeze(['google'])
 });
}
