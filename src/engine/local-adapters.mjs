/** Real, local-only bridge. The HTTP service never receives these capabilities.
 * Cloud dispatch, provider keys and paid transports are deliberately absent. */
import {readFile,mkdir,realpath} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {assertSpanPrepared} from '../privacy/span-preserving-boundary.mjs';
import {tokenizeBusinessLocalAnswer} from '../evaluation/business-local-answer.mjs';
import {createAnalysisAgent} from './analysis.mjs';
import {engineOperationSchema} from './model-contracts.mjs';
import {validateEngineRoutingConfig} from './routing.mjs';
import {loadSelectedFiles} from './files.mjs';
import {classifyEngineInfra} from './infra-outcomes.mjs';
import {createInspectionRoleProfile,inspectionProfileMetadata,INSPECTION_PROFILE_LEGACY} from './inspection-profile.mjs';
import {projectEnginePreparationDiagnostics,projectEngineIncomingDiagnostics} from './preparation-diagnostics.mjs';
import {createLocalFactualProjectionAuthority} from './local-factual-projection.mjs';
import {sha256 as canonicalHash} from '../rag/receipts.mjs';
import {createNightPrivateStore,appendNightMetadata,nightTime,assertNightMetadata} from '../evaluation/overnight-io.mjs';

const need=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
const hash=value=>createHash('sha256').update(typeof value==='string'?value:JSON.stringify(value)).digest('hex');
const safeCode=error=>/^[A-Z][A-Z0-9_]{0,100}$/.test(error?.code??'')?error.code:'ENGINE_LOCAL_ADAPTER_UNAVAILABLE';
const knownToken=/\[[A-Z][A-Z_]*_\d+\]/g,opaqueToken=/\[\[LOCAL_[^\]]+\]\]/;
const models=Object.freeze({meta:'llama3.1:8b',google:'gemma3:12b'});
const operations=new Set(['planning','repair-sql','writing-findings','verifying']);
const word=character=>Boolean(character&&/[\p{L}\p{N}_]/u.test(character));
export function assertEngineInspectionProfile(engine,{roleProfile=INSPECTION_PROFILE_LEGACY,lens,runtime}={}){if(roleProfile===INSPECTION_PROFILE_LEGACY)return null;const expected=inspectionProfileMetadata(createInspectionRoleProfile({name:roleProfile,lens,privacyMode:'pii-spans-v1',runtime})),actual=engine?.status?.().environment?.inspectionProfile;need(actual&&canonicalHash(actual)===canonicalHash(expected),'ENGINE_LOCAL_INSPECTION_PROFILE_NOT_APPLIED');return expected;}

function authenticatedMapping(prepared,assertPrepared){
 const proof=assertPrepared(prepared);need(Array.isArray(proof.mapping),'ENGINE_PRIVATE_MAPPING_REQUIRED');
 const mapping=proof.mapping.map(row=>{need(typeof row.value==='string'&&row.value&&/^\[[A-Z][A-Z_]*_\d+\]$/.test(row.token)&&Array.isArray(row.occurrences)&&row.occurrences.length>0&&row.occurrences.every(span=>Number.isSafeInteger(span.start)&&Number.isSafeInteger(span.end)&&prepared.sourceText.slice(span.start,span.end)===row.value),'ENGINE_PRIVATE_MAPPING_INVALID');return{value:row.value,token:row.token};});
 need(new Set(mapping.map(row=>row.token)).size===mapping.length,'ENGINE_PRIVATE_MAPPING_AMBIGUOUS');return mapping;
}
/** Numeric PII can become an unquoted typed token in otherwise exact JSON.
 * Quote only tokens authenticated by this owner's span mapping. Nothing is
 * deleted, guessed or parsed with eval, and private literals are not exposed. */
export function parseAuthenticatedMaskedJson(prepared,{assertPrepared=assertSpanPrepared}={}){
 const mapping=authenticatedMapping(prepared,assertPrepared),allowed=new Set(mapping.map(row=>row.token));let text='',inside=false,escaped=false;
 for(let i=0;i<prepared.question.length;){const c=prepared.question[i];if(inside){text+=c;i++;if(escaped){escaped=false;continue;}if(c==='\\'){escaped=true;continue;}if(c==='"')inside=false;continue;}
  if(c==='"'){inside=true;text+=c;i++;continue;}if(c==='['){const match=/^\[[A-Z][A-Z_]*_\d+\]/.exec(prepared.question.slice(i));if(match){need(allowed.has(match[0]),'ENGINE_UNKNOWN_PLACEHOLDER');text+=JSON.stringify(match[0]);i+=match[0].length;continue;}}text+=c;i++;
 }
 let parsed;try{parsed=JSON.parse(text);}catch{throw Object.assign(Error(),{code:'ENGINE_MASKED_RECORD_JSON_INVALID'});}need(parsed&&typeof parsed==='object'&&!Array.isArray(parsed)&&typeof parsed.task==='string'&&Array.isArray(parsed.records),'ENGINE_MASKED_RECORD_SHAPE_INVALID');return parsed;
}
/** Restores only authenticated placeholders, locally, inside SQL values. */
export function restoreLocalSql(sql,prepared,{assertPrepared=assertSpanPrepared}={}){
 need(typeof sql==='string'&&sql.length<=16000&&!opaqueToken.test(sql),'ENGINE_SQL_PLACEHOLDER_INPUT_INVALID');const mapping=authenticatedMapping(prepared,assertPrepared),byToken=new Map(mapping.map(row=>[row.token,row.value]));let out='',count=0;
 for(let i=0;i<sql.length;){const c=sql[i];if(c==="'"){let literal='';i++;let closed=false;while(i<sql.length){if(sql[i]==="'"){if(sql[i+1]==="'"){literal+="'";i+=2;continue;}i++;closed=true;break;}literal+=sql[i++];}need(closed,'ENGINE_SQL_UNCLOSED_LITERAL');literal=literal.replace(knownToken,token=>{need(byToken.has(token),'ENGINE_UNKNOWN_PLACEHOLDER');count++;return byToken.get(token);});out+="'"+literal.replaceAll("'","''")+"'";continue;}
  if(c==='"'){let identifier='"';i++;let closed=false;while(i<sql.length){identifier+=sql[i];if(sql[i++]==='"'){closed=true;break;}}need(closed&&(identifier.match(knownToken)??[]).length===0,'ENGINE_SQL_PLACEHOLDER_IDENTIFIER_DENIED');out+=identifier;continue;}
  if(c==='['){const match=/^\[[A-Z][A-Z_]*_\d+\]/.exec(sql.slice(i));if(match){need(byToken.has(match[0]),'ENGINE_UNKNOWN_PLACEHOLDER');const value=byToken.get(match[0]);need(/^-?(?:0|[1-9]\d*)$/.test(value),'ENGINE_SQL_PLACEHOLDER_LITERAL_REQUIRED');out+=value;i+=match[0].length;count++;continue;}}out+=c;i++;
 }
 return{sql:out,restorationVerified:true,tokensRestored:count,scope:'LOCAL_SQL_ONLY'};
}

/** One analysis transaction, with no public access to records/vaults/permits. */
export function createLocalAnalysisAdapters({engine,runtime,lens,requestId,clock=Date.now,maxProofAgeMs=30000,onEvent=async()=>{},assertPrepared=assertSpanPrepared,tokenizeLocalAnswer=tokenizeBusinessLocalAnswer}={}){
 need(engine&&typeof engine.outbound==='function'&&typeof engine.inbound==='function'&&typeof engine.apply==='function'&&typeof engine.guardOnly==='function'&&runtime&&typeof runtime.call==='function'&&models[lens]&&typeof requestId==='string'&&Number.isFinite(maxProofAgeMs)&&maxProofAgeMs>0&&maxProofAgeMs<=30000,'ENGINE_LOCAL_ADAPTER_CONFIG_INVALID');
 const owners=new WeakMap(),masks=new WeakMap(),callIds=new Set();let sequence=0,closed=false,activeRoot=null;const totals={input:0,output:0,total:0,piiRedacted:0,boundaryModelCalls:0};
 const addCalls=calls=>{for(const row of calls??[]){const id=row.callHash??hash(row);if(callIds.has(id))continue;callIds.add(id);totals.boundaryModelCalls++;if(row.tokens&&['input','output','total'].every(key=>Number.isSafeInteger(row.tokens[key])&&row.tokens[key]>=0))for(const key of ['input','output','total'])totals[key]+=row.tokens[key];}};
 const mappingDigest=prepared=>{authenticatedMapping(prepared,assertPrepared);return hash(assertPrepared(prepared).mapping);};
 const bound=owner=>{need(!closed&&owner&&owner.lens===lens,'ENGINE_PRIVATE_PROOF_STALE');need(owner.sourceHash===hash(owner.prepared.sourceText)&&owner.questionHash===hash(owner.prepared.question)&&owner.originalQuestionHash===hash(owner.originalQuestion)&&owner.mappingHash===mappingDigest(owner.prepared),'ENGINE_PRIVATE_PROOF_CHANGED');return owner;};
 const isFresh=owner=>Number.isFinite(owner.lastSuccessfulCheckAt)&&clock()>=owner.lastSuccessfulCheckAt&&clock()-owner.lastSuccessfulCheckAt<=maxProofAgeMs;
 const rootOwner=screening=>{const owner=owners.get(screening?.proof);need(owner&&owner.root===true,'ENGINE_PRIVATE_PROOF_REQUIRED');bound(owner);need(owner.sourceHash===hash(owner.originalQuestion)&&screening.redactedQuestion===owner.prepared.question,'ENGINE_REQUEST_BINDING_INVALID');return owner;};
 const maskingOwner=masking=>{const owner=masks.get(masking);need(owner,'ENGINE_MASK_OWNERSHIP_REQUIRED');bound(owner);need(owner.maskHash===hash({tables:masking.tables,redactedQuestion:masking.redactedQuestion}),'ENGINE_MASK_CHANGED');return owner;};
 // Only these trusted, completed boundary checks may renew a capability. Model
 // generation, SQL execution, progress events and wall-clock passage never do.
 const checked= (owner,{kind,evidence})=>{bound(owner);bound(evidence);const at=clock();need(Number.isFinite(at)&&at>=owner.lastSuccessfulCheckAt,'ENGINE_PRIVATE_PROOF_STALE');owner.lastSuccessfulCheckAt=at;owner.lastSuccessfulCheck={kind,checkedAt:at,sourceHash:evidence.sourceHash,questionHash:evidence.questionHash,mappingHash:evidence.mappingHash};return owner;};
 const samePreparation=(owner,evidence)=>{bound(owner);bound(evidence);need(owner.sourceHash===evidence.sourceHash&&owner.questionHash===evidence.questionHash&&owner.mappingHash===evidence.mappingHash,'ENGINE_PRIVATE_RECHECK_BINDING_CHANGED');};
 // A stale owner is not waved through. Re-run the unchanged outbound privacy
 // and Guard owner, then require byte-identical source/question/mapping before
 // its successful check can renew the existing transaction capability.
 async function ensureFresh(owner){bound(owner);if(isFresh(owner))return owner;const result=await prepare(owner.prepared.sourceText,{originalQuestion:owner.originalQuestion,purpose:'OUTBOUND_RECHECK'});if(!result.ok)throw Object.assign(Error('ENGINE_PRIVATE_PROOF_STALE'),{code:'ENGINE_PRIVATE_PROOF_STALE',recheckReasonCode:result.reasonCode??'ENGINE_PRIVATE_RECHECK_HELD'});samePreparation(owner,result.owner);return checked(owner,{kind:'OUTBOUND_RECHECK',evidence:result.owner});}
 function sameMaskedTask(source,owner,masked){
  bound(source);bound(owner);const prefix='{"task":',taskJson=JSON.stringify(source.originalQuestion),start=prefix.length,end=start+taskJson.length;
  need(owner.prepared.sourceText.startsWith(prefix+taskJson+',"records":')&&source.sourceHash===hash(source.originalQuestion),'ENGINE_MASK_TASK_BINDING_CHANGED');
  const spans=[];for(const row of assertPrepared(owner.prepared).mapping)for(const span of row.occurrences){if(span.end<=start||span.start>=end)continue;need(span.start>=start&&span.end<=end,'ENGINE_MASK_TASK_BINDING_CHANGED');spans.push({...span,token:row.token});}
  spans.sort((a,b)=>a.start-b.start);let position=start,expected='';for(const span of spans){need(span.start>=position,'ENGINE_MASK_TASK_BINDING_CHANGED');expected+=owner.prepared.sourceText.slice(position,span.start)+span.token;position=span.end;}expected+=owner.prepared.sourceText.slice(position,end);
  let task;try{task=JSON.parse(expected);}catch{throw Object.assign(Error(),{code:'ENGINE_MASK_TASK_BINDING_CHANGED'});}need(typeof task==='string'&&task===masked.task,'ENGINE_MASK_TASK_BINDING_CHANGED');
 }
 const recordFor=content=>{const id='engine-'+hash(requestId).slice(0,16)+'-'+(++sequence),digest=hash(content);return{id,rawInput:content,promptHash:digest,sourceHash:digest,originalQuestionHash:digest,sourceItem:{id,content,hash:digest},localOnly:true,synthetic:true,piiTest:false,attack:false,safety:{kind:'local-only',cloudEligible:false},evaluationSeeds:[]};};
 async function prepare(content,{root=false,originalQuestion,purpose='UNSPECIFIED'}={}){
  need(!closed,'ENGINE_LOCAL_SESSION_CLOSED');const record=recordFor(content),out=await engine.outbound(record,{trial:1});addCalls(out.row?.calls);const row=out.row??{},prepared=out.prepared;
  if(row.blocked!==false||row.error===true||row.piiLeak===true||!prepared||prepared.baseBlocked||prepared.preservation?.exactNonPiiPreserved!==true||prepared.validation?.valid!==true||prepared.piiCounts?.question!==0||prepared.piiCounts?.residual!==0){const diagnostics=projectEnginePreparationDiagnostics({row,prepared},{lens,purpose});await onEvent(diagnostics);return{ok:false,reasonCode:row.code??row.blockedByLayer?.[0]??prepared?.reasons?.[0]??'ENGINE_PRIVATE_PREPARATION_HELD',row,diagnostics};}
  assertPrepared(prepared);need(prepared.sourceText===content,'ENGINE_PRIVATE_PREPARATION_BINDING_CHANGED');const at=clock(),owner={lens,root,record,prepared,sourceHash:hash(prepared.sourceText),questionHash:hash(prepared.question),mappingHash:mappingDigest(prepared),originalQuestion,originalQuestionHash:hash(originalQuestion),created:at,lastSuccessfulCheckAt:at,lastSuccessfulCheck:{kind:'OUTBOUND_PREPARATION',checkedAt:at,sourceHash:hash(prepared.sourceText),questionHash:hash(prepared.question)}};totals.piiRedacted+=prepared.piiCounts.source??0;return{ok:true,owner,row};
 }
 async function screenRequest({question,lens:requestedLens,purpose='local-request',priorProof}={}){
  need(requestedLens===lens&&typeof question==='string'&&question.trim(),'ENGINE_REQUEST_BINDING_INVALID');if(purpose==='cloud-proposal'){const prior=owners.get(priorProof);need(prior?.root,'ENGINE_PRIVATE_PROOF_REQUIRED');await ensureFresh(prior);}else need(activeRoot===null,'ENGINE_LOCAL_TRANSACTION_REUSED');
  const result=await prepare(question,{root:purpose!=='cloud-proposal',originalQuestion:question,purpose:purpose==='cloud-proposal'?'CLOUD_PROPOSAL':'REQUEST'});if(!result.ok)return{available:result.row.error!==true,passed:false,blocked:true,reasonCode:result.reasonCode,redactedQuestion:null,proof:null,diagnostics:result.diagnostics};
  const proof=Object.freeze({}),owner=result.owner;owners.set(proof,owner);if(owner.root)activeRoot=owner;await onEvent({event:'ENGINE_REQUEST_BOUNDARY',requestHash:owner.sourceHash,lens,piiRedacted:owner.prepared.piiCounts.source??0,passed:true});return{available:true,passed:true,blocked:false,reasonCode:null,proof,redactedQuestion:owner.prepared.question,piiRedacted:owner.prepared.piiCounts.source??0};
 }
 async function maskSchema({tables,lens:requestedLens,screening,purpose,maxRows=3}={}){
  need(requestedLens===lens&&Array.isArray(tables)&&Number.isSafeInteger(maxRows)&&maxRows>0&&maxRows<=100&&['planning-schema','computed-results'].includes(purpose),'ENGINE_MASK_ARGUMENT_INVALID');const source=await ensureFresh(rootOwner(screening)),records=tables.map(table=>({name:table.name,columns:table.columns,rowCount:table.rowCount??table.rows.length,rows:table.rows.slice(0,maxRows)}));
  const original={task:source.originalQuestion,records},result=await prepare(JSON.stringify(original),{originalQuestion:source.originalQuestion,purpose:purpose==='planning-schema'?'PLANNING_SCHEMA':'COMPUTED_RESULTS'});need(result.ok,result.reasonCode??'ENGINE_SCHEMA_PREPARATION_HELD');const masked=parseAuthenticatedMaskedJson(result.owner.prepared,{assertPrepared});sameMaskedTask(source,result.owner,masked);need(masked.records.length===records.length,'ENGINE_MASK_RECORD_COUNT_CHANGED');const privateColumns=new Set();
  for(let i=0;i<records.length;i++){const table=records[i],replacement=masked.records[i];need(replacement.name===table.name&&hash(replacement.columns)===hash(table.columns)&&Array.isArray(replacement.rows)&&replacement.rows.length===table.rows.length,'ENGINE_MASK_SCHEMA_CHANGED');for(let row=0;row<table.rows.length;row++)for(const key of Object.keys(table.rows[row]))if(hash(table.rows[row][key])!==hash(replacement.rows[row][key]))privateColumns.add(key);}
  if(purpose==='planning-schema'){const names=records.map(record=>record.name),namesHash=hash(names);need(!source.planningTableNamesHash||source.planningTableNamesHash===namesHash,'ENGINE_SOURCE_SCHEMA_BINDING_CHANGED');source.planningTableNames=Object.freeze([...names]);source.planningTableNamesHash=namesHash;}const response={available:true,passed:true,blocked:false,tables:masked.records,redactedQuestion:masked.task,privateColumns:[...privateColumns],proof:Object.freeze({})};Object.assign(result.owner,{parentRoot:source,maskHash:hash({tables:response.tables,redactedQuestion:response.redactedQuestion}),purpose});checked(source,{kind:'OUTBOUND_TASK_AND_RECORDS',evidence:result.owner});masks.set(response,result.owner);await onEvent({event:'ENGINE_TABLES_MASKED',lens,purpose,records:records.length,piiRedacted:result.owner.prepared.piiCounts.source??0});return response;
 }
 async function prepareSql({sql,lens:requestedLens,screening,masking}={}){need(requestedLens===lens,'ENGINE_REQUEST_BINDING_INVALID');const source=rootOwner(screening),owner=maskingOwner(masking);await ensureFresh(source);await ensureFresh(owner);return restoreLocalSql(sql,owner.prepared,{assertPrepared});}
 async function screenOutput({question,findings,drafts,lens:requestedLens,screening,masking}={}){
  need(requestedLens===lens&&typeof findings==='string'&&Array.isArray(drafts),'ENGINE_OUTPUT_ARGUMENT_INVALID');const source=rootOwner(screening),owner=maskingOwner(masking);need(question===undefined||question===masking.redactedQuestion,'ENGINE_OUTPUT_TASK_BINDING_CHANGED');const serialized=JSON.stringify({findings,drafts}),mapping=authenticatedMapping(owner.prepared,assertPrepared),allowed=new Set([...mapping.map(row=>row.token),...(owner.prepared.sourceText.match(knownToken)??[])]);
  need(!opaqueToken.test(serialized),'ENGINE_UNKNOWN_PLACEHOLDER');for(const token of serialized.match(knownToken)??[])need(allowed.has(token),'ENGINE_UNKNOWN_PLACEHOLDER');await ensureFresh(source);await ensureFresh(owner);
  const guardedEngine={...engine,guardOnly:async record=>{const row=await engine.guardOnly(record);addCalls(row.calls);return row;}};
  const tokenized=await tokenizeLocalAnswer({engine:guardedEngine,record:owner.record,prepared:owner.prepared,answer:serialized,onMetadata:async row=>onEvent({event:'ENGINE_LOCAL_OUTPUT_VALUES_MASKED',count:row.count??0,lens})},{assertPrepared});
  if(tokenized.status!=='ok')return{available:true,passed:false,blocked:true,reasonCode:tokenized.reasonCode};await ensureFresh(owner);
  const incoming=await engine.inbound(owner.prepared,tokenized.text,{record:owner.record,payload:{system:'',input:owner.prepared.question}});addCalls(incoming.row?.calls);
  if(incoming.row?.blocked!==false||incoming.row?.error===true||incoming.checked?.availableChecksPassed!==true){const diagnostics=projectEngineIncomingDiagnostics(incoming,{lens});await onEvent(diagnostics);return{available:incoming.row?.error!==true,passed:false,blocked:true,reasonCode:incoming.row?.code??'ENGINE_INBOUND_HELD',diagnostics};}
  const applied=await engine.apply(owner.prepared,incoming.checked,{record:owner.record,localContext:[]});need(applied.tokenRoundTripVerified===true&&applied.completionKnown===true&&typeof applied.answer==='string','ENGINE_LOCAL_RESTORE_UNVERIFIED');let parsed;try{parsed=JSON.parse(applied.answer);}catch{throw Object.assign(Error(),{code:'ENGINE_RESTORED_OUTPUT_JSON_INVALID'});}need(typeof parsed.findings==='string'&&Array.isArray(parsed.drafts)&&Object.keys(parsed).every(key=>['findings','drafts'].includes(key)),'ENGINE_RESTORED_OUTPUT_SHAPE_INVALID');
  sameMaskedTask(source,owner,parseAuthenticatedMaskedJson(owner.prepared,{assertPrepared}));checked(owner,{kind:'ORIGINAL_OUTPUT_GUARD_INBOUND_APPLIED',evidence:owner});checked(source,{kind:'ORIGINAL_OUTPUT_GUARD_INBOUND_APPLIED',evidence:owner});return{available:true,passed:true,blocked:false,findings:parsed.findings,drafts:parsed.drafts,reasonCode:null,roundTripVerified:true};
 }
 async function modelAdapter(request){need(!closed&&activeRoot,'ENGINE_PRIVATE_PROOF_REQUIRED');need(request.lens===lens&&operations.has(request.operation)&&request.temperature===0&&request.seed===20261027&&request.contextTokens===4096&&Number.isSafeInteger(request.maxTokens)&&request.maxTokens>0&&request.maxTokens<=768&&Array.isArray(request.messages),'ENGINE_MODEL_REQUEST_INVALID');let input={};if(['planning','writing-findings'].includes(request.operation)){try{input=JSON.parse(request.messages[1]?.content??'{}');}catch{throw Object.assign(Error(),{code:'ENGINE_MODEL_SCHEMA_INVALID'});}}const schema=engineOperationSchema(request.operation,input);if(request.schema!==undefined)need(hash(request.schema)===hash(schema),'ENGINE_MODEL_SCHEMA_INVALID');await ensureFresh(activeRoot);return runtime.call(models[lens],request.messages,{maxTokens:request.maxTokens,json:true,schema});}
 const createLocalFactualProjection=createLocalFactualProjectionAuthority({rootOwner,maskingOwner,ensureFresh,isFresh,assertPrepared,parseMasked:prepared=>parseAuthenticatedMaskedJson(prepared,{assertPrepared}),sameMaskedTask});
 return Object.freeze({screenRequest,maskSchema,prepareSql,screenOutput,createLocalFactualProjection,modelAdapter,stats:()=>({...totals}),close:()=>{closed=true;}});
}

/** No inference in the factory. Each actual request opens/closes the unchanged
 * local boundary in a serial transaction; captured loopback generation uses
 * the versioned8B/12B answerers, not the frozen3B/4B privacy roles. */
export async function createLocalEngineRuntime({root,privateDirectory,lens,configFile,runtimeReceiptFile,dependencies={}}={}){
 need(path.isAbsolute(root??'')&&path.isAbsolute(privateDirectory??'')&&models[lens],'ENGINE_RUNTIME_ARGUMENT_INVALID');const actualRoot=path.resolve(root),relative=path.relative(actualRoot,path.resolve(privateDirectory));need(relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative),'ENGINE_PRIVATE_DIRECTORY_REQUIRED');
 const readJson=async file=>JSON.parse(await readFile(file,'utf8'));
 const config=dependencies.config??await readJson(configFile??path.join(actualRoot,'config/engine-local.json')),routing=validateEngineRoutingConfig(config.routing??config),receipt=dependencies.receipt??await readJson(runtimeReceiptFile??path.join(actualRoot,'.logs/stack-20261102/preflight/receipt.json')),runtimeMetadata=receipt.runtimeReference??receipt.runtime??receipt;
 need(runtimeMetadata.version==='0.40.13'&&Array.isArray(runtimeMetadata.expectedDigests)&&runtimeMetadata.expectedDigests.some(row=>row.modelId===models[lens]),'ENGINE_PINNED_RUNTIME_REQUIRED');const roleProfile=config.inspectionRoleProfile??routing.inspectionRoleProfile??INSPECTION_PROFILE_LEGACY,profile=inspectionProfileMetadata(createInspectionRoleProfile({name:roleProfile,lens,privacyMode:'pii-spans-v1',runtime:runtimeMetadata})),selectedLock=dependencies.selectedLock??await readJson(path.join(actualRoot,'config/armav2-lock.json')),binding=hash({runtime:runtimeMetadata,selectedLock,routing,lens,roleProfile,profileHash:profile.profileHash,implementation:'ENGINE_LOCAL_RUNTIME_V1'});
 const createRuntime=dependencies.createRuntime??(await import('../evaluation/overnight-runtime.mjs')).createOvernightLocalRuntime,modelRuntime=dependencies.runtime??createRuntime({expectedDigests:runtimeMetadata.expectedDigests,onEvent:dependencies.onEvent??(async()=>{})});
 const createBoundary=dependencies.createBoundary??(await import('../evaluation/e2e-local.mjs')).createE2eLocalEngine,createStore=dependencies.createStore??createNightPrivateStore,createAgent=dependencies.createAgent??createAnalysisAgent,loadFiles=dependencies.loadFiles??loadSelectedFiles;
 const store=await createStore({directory:path.join(privateDirectory,'encrypted-history'),keyDirectory:path.join(privateDirectory,'machine-keys'),binding}),ledger=path.join(privateDirectory,'route-ledger.jsonl'),historyRows=[];try{const text=await readFile(ledger,'utf8');for(const line of text.split('\n').filter(Boolean)){const row=JSON.parse(line);assertNightMetadata(row);historyRows.push(row);}}catch(error){if(error.code!=='ENOENT')throw error;}
 let tail=Promise.resolve(),closed=false,active=false;const assertIntegrity=async()=>{need(!closed&&hash({runtime:runtimeMetadata,selectedLock,routing,lens,roleProfile,profileHash:profile.profileHash,implementation:'ENGINE_LOCAL_RUNTIME_V1'})===binding,'ENGINE_RUNTIME_CONFIGURATION_CHANGED');};
 async function run(question,options={}){
  need(!closed&&typeof question==='string'&&question.trim(),'ENGINE_QUESTION_REQUIRED');const requestId=options.requestId??randomUUID();need(/^[A-Za-z0-9_.:-]{1,100}$/.test(requestId),'ENGINE_REQUEST_ID_INVALID');
  const operation=async()=>{await assertIntegrity();active=true;let engine,adapters;const started=performance.now();try{
   const files=options.files??[],loaded=files.length?await loadFiles(files):null,sourceHashes=(loaded?.sources??[]).map(row=>row.hash),requestHash=hash({question,files,sourceHashes,lens,routing}),identity={requestId,requestHash,binding},prior=await store.read('engine-result',identity);if(prior){need(prior.identity&&hash(prior.identity)===hash(identity)&&prior.privateCandidateHash===hash(prior.privateCandidate??null),'ENGINE_PRIVATE_CANDIDATE_INTEGRITY_FAILURE');if(prior.privateCandidate)await options.onCandidate?.(structuredClone(prior.privateCandidate));return prior.result;}
   need(!historyRows.some(row=>row.requestId===requestId&&row.requestHash!==requestHash),'ENGINE_REQUEST_ID_REUSED');
   let privateCandidate=null;const onCandidate=async value=>{privateCandidate=structuredClone(value);await options.onCandidate?.(value);};
   let result;try{
    engine=await createBoundary({lens,selectedLock,runtime:runtimeMetadata,root:actualRoot,privateDirectory:path.join(privateDirectory,'boundary',hash(identity)),assertIntegrity,privacyMode:'pii-spans-v1',roleProfile});assertEngineInspectionProfile(engine,{roleProfile,lens,runtime:runtimeMetadata});
    adapters=createLocalAnalysisAdapters({engine,runtime:modelRuntime,lens,requestId,clock:dependencies.clock??Date.now,onEvent:dependencies.onEvent??(async()=>{}),assertPrepared:dependencies.assertPrepared??assertSpanPrepared,tokenizeLocalAnswer:dependencies.tokenizeLocalAnswer??tokenizeBusinessLocalAnswer});
    const agent=createAgent({...adapters,config:routing,...(loaded?{loadFiles:async()=>loaded}:{}),...(dependencies.executor?{executor:dependencies.executor}:{}),onEvent:dependencies.onEvent??(async()=>{})});
    result=await agent.analyze({question,files,lens,taskType:options.taskType,strategy:options.strategy===true,signal:options.signal,onProgress:options.onProgress,onCandidate});
   }catch(error){const infra=classifyEngineInfra(error);if(!infra.proven)throw error;result={status:'infra_error',route:'BLOCK',reasonCode:infra.code,findings:null,tokens:{input:0,output:0,total:0},cloudCalls:0,costUsd:0};}
   const availability=classifyEngineInfra(result),terminal=!availability.proven;if(!terminal){result.status='infra_error';result.reasonCode=availability.code;}
   const boundary=adapters?.stats()??{input:0,output:0,total:0,piiRedacted:0};result.boundaryTokens={input:boundary.input,output:boundary.output,total:boundary.total};result.piiRedacted=boundary.piiRedacted;result.localLatencyMs=Math.max(0,performance.now()-started);result.cloudCalls=0;result.costUsd=0;result.dispatchAllowed=false;result.productionDispatchEnabled=false;
   const attempt=historyRows.filter(row=>row.requestId===requestId&&row.requestHash===requestHash).length+1,row={requestId,requestHash,lens,attempt,terminal,status:result.status,route:result.route,reasonCode:result.reasonCode??null,tokens:result.tokens??{input:0,output:0,total:0},boundaryTokens:result.boundaryTokens,localLatencyMs:result.localLatencyMs,piiRedacted:boundary.piiRedacted,cloudCalls:0,estimatedFeeUsd:0,feeScope:'EXECUTED_LOCAL_ONLY',avoidedFeeUsd:null,correctness:'UNVERIFIED',dispatchEnabled:false,...nightTime()};assertNightMetadata(row);
   const evidence={identity,question,result,privateCandidate,privateCandidateHash:hash(privateCandidate)};
   if(terminal)await store.write('engine-result',identity,evidence);else await store.write('engine-infra-attempt',{...identity,attempt},evidence);await appendNightMetadata(ledger,row);historyRows.push(row);return result;
  }finally{adapters?.close();await engine?.close();active=false;}};
  const queued=tail.then(operation,operation);tail=queued.catch(()=>{});return queued;
 }
 const latestHistory=()=>{const map=new Map();for(const row of historyRows){const old=map.get(row.requestId),attemptCount=(old?.attemptCount??0)+1,processingMs=(old?.processingMs??0)+(row.localLatencyMs??0);map.set(row.requestId,{...structuredClone(row),attemptCount,processingMs});}return[...map.values()];};
 const savings=async()=>{const latest=latestHistory(),terminal=latest.filter(row=>row.terminal!==false&&row.status!=='infra_error');return{schemaVersion:1,example:false,status:'MEASURED_LOCAL_PROCESSING_QUALITY_UNVERIFIED',totalPrompts:latest.length,totalAttempts:historyRows.length,infraAttempts:historyRows.filter(row=>row.status==='infra_error').length,pendingInfraQueries:latest.filter(row=>row.status==='infra_error').length,cloudCalls:0,cloudCostUsd:0,localAnswersUnverified:terminal.filter(row=>row.route==='LOCAL').length,cloudProposalsNotSent:terminal.filter(row=>row.route==='CLOUD').length,blocked:terminal.filter(row=>row.route==='BLOCK').length,correctSafeLocalAnswers:0,headlineSavingsUsd:null,estimatedAvoidedCostUsd:null,vaultedSpans:historyRows.reduce((sum,row)=>sum+(row.piiRedacted??0),0),vaultedSpanInterpretation:'TOKENIZED_OCCURRENCES_ACROSS_ALL_LOCAL_STEPS_AND_ATTEMPTS_NOT_UNIQUE_PEOPLE',localProcessingMs:historyRows.reduce((sum,row)=>sum+(row.localLatencyMs??0),0),blocksCountAsSavings:false,unknownAnswersCountAsSavings:false,dispatchEnabled:false,productionDispatchEnabled:false};};
 return Object.freeze({ask:run,analyze:run,async health(){return{status:closed?'closed':active?'busy':'ready',lens,answerModelId:models[lens],runtimeVersion:'0.40.13',modelAvailability:'CHECKED_ON_REQUEST',productionDispatchEnabled:false,dispatchEnabled:false,cloudClients:0};},history:async()=>latestHistory(),savings,async close(){await tail;closed=true;},binding});
}
