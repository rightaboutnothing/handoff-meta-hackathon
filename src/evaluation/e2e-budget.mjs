import {mkdir,chmod,readFile,lstat,realpath} from 'node:fs/promises';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {sha256} from '../rag/receipts.mjs';
import {assertE2eArmed} from './e2e-policy.mjs';

const nano=1e9,capNano=500*nano;
const instances=new WeakMap();
const scopeControllers=new WeakMap();
const nightControllers=new WeakMap();
const carryProofs=new WeakMap();
const stagedScopeProofs=new WeakMap();
const error=code=>Object.assign(new Error(code),{code});
const storeFailure=(caught,operation)=>typeof caught?.code==='string'&&caught.code.startsWith('E2E_')?caught:Object.assign(error('E2E_BUDGET_STORE_'+operation),{cause:caught});
const storeOperation=(operation,run)=>{try{return run();}catch(caught){throw storeFailure(caught,operation);}};
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const integer=value=>Number.isSafeInteger(value)&&value>=0;
const toNano=value=>{if(!Number.isFinite(value)||value<0)throw error('E2E_BUDGET_COST_INVALID');const n=Math.ceil(value*nano-1e-6);if(!Number.isSafeInteger(n))throw error('E2E_BUDGET_COST_INVALID');return n===0?0:n;};
export const E2E_PRICING=Object.freeze({
 'muse-spark':Object.freeze({modelId:'muse-spark-1.3',inputUsdPerMillion:1.25,outputUsdPerMillion:4.25,cachedInputUsdPerMillion:.15,reserveInputUsdPerMillion:2,reserveOutputUsdPerMillion:6,maximumInputTokens:131072,maximumReasoningTokens:0,completionIncludesReasoning:true,source:'https://dev.meta.ai/docs/pricing-rate-limits'}),
 gemini:Object.freeze({modelId:'gemini-3.1-flash-lite',inputUsdPerMillion:.25,outputUsdPerMillion:1.5,cachedInputUsdPerMillion:null,reserveInputUsdPerMillion:.3,reserveOutputUsdPerMillion:2.5,maximumInputTokens:1048576,maximumReasoningTokens:65536,completionIncludesReasoning:false,source:'https://ai.google.dev/gemini-api/docs/pricing.md'}),
});
export function estimateE2eReservation(provider,{maxOutputTokens=768}={}){const p=E2E_PRICING[provider];if(!p||![768,4096].includes(maxOutputTokens))throw error('E2E_RESERVATION_SETTINGS_INVALID');
 // Reserve the documented/configured entire input ceiling, rather than assume
 // knowledge of hidden provider framing. Gemini thinking is additional here.
 const inputTokens=p.maximumInputTokens,completionTokens=maxOutputTokens,reasoningTokens=p.maximumReasoningTokens,totalTokens=inputTokens+completionTokens+reasoningTokens,costUsd=(inputTokens*p.reserveInputUsdPerMillion+(completionTokens+reasoningTokens)*p.reserveOutputUsdPerMillion)/1e6;
 return{provider,modelId:p.modelId,inputTokens,completionTokens,reasoningTokens,totalTokens,costUsd,conservative:true,invoiceCostGuaranteed:false,pricingHash:sha256(E2E_PRICING)};
}
export function priceE2eUsage(provider,usage){const p=E2E_PRICING[provider];if(!p||!usage||!integer(usage.input)||!integer(usage.completion)||!(integer(usage.reasoning)||p.completionIncludesReasoning&&usage.reasoning===null)||!integer(usage.total))throw error('E2E_USAGE_INVALID');
 if(p.completionIncludesReasoning&&usage.reasoning>usage.completion)throw error('E2E_USAGE_INVALID');
 const billableCompletion=p.completionIncludesReasoning?usage.completion:usage.completion+usage.reasoning;
 if(usage.total!==usage.input+billableCompletion)throw error('E2E_USAGE_INVALID');
 const cached=usage.cachedInput==null?0:usage.cachedInput;if(!integer(cached)||cached>usage.input)throw error('E2E_USAGE_INVALID');
 const cacheRate=p.cachedInputUsdPerMillion??p.inputUsdPerMillion;
 const costUsd=((usage.input-cached)*p.inputUsdPerMillion+cached*cacheRate+billableCompletion*p.outputUsdPerMillion)/1e6;
 return{costUsd,billableCompletion,pricingHash:sha256(E2E_PRICING),pricedEstimate:true,providerInvoiceCost:false,cacheDiscountKnown:cached===0||p.cachedInputUsdPerMillion!==null};
}
export function assertE2eBudget(budget,{runId,planHash}={}){const saved=instances.get(budget);if(!saved||saved.capUsd!==500||runId!==undefined&&saved.runId!==runId||planHash!==undefined&&saved.planHash!==planHash)throw error('E2E_BUDGET_CAPABILITY_REQUIRED');return saved;}
/** A durable dollar sub-cap, not a replacement ledger or a reset of the $500
 * identity. Every child alias for one night shares the same atomic admission. */
export async function createE2eNightBudget({budget,nightId,capUsd=40}={}){
 assertE2eBudget(budget);const create=nightControllers.get(budget);
 if(!create)throw error('E2E_NIGHT_BUDGET_OWNER_REQUIRED');
 return create({nightId,capUsd});
}
/** A separately armed diagnostic identity shares the original ledger and cap.
 * It receives a durable attempt quota, never a copied or reset dollar budget. */
export async function createE2eBudgetScope({budget,runId,planHash,maxCalls=40,maxOutputTokens=4096}={}){
 assertE2eBudget(budget);const controller=scopeControllers.get(budget);
 if(!controller)throw error('E2E_BUDGET_SCOPE_ROOT_REQUIRED');
 return controller({runId,planHash,maxCalls,maxOutputTokens});
}
export const bindE2eBudgetScope=createE2eBudgetScope;
/** Larger quotas require a freshly armed staged-plan capability, never JSON.
 * The diagnostic factory retains its original forty-request hard ceiling. */
export async function createE2eStagedBudgetScope({budget,authority}={}){
 assertE2eBudget(budget);const config=await assertE2eArmed(authority),controller=scopeControllers.get(budget);
 const overnight=config.kind==='e2e-overnight';
 if(!controller||!overnight&&(config.kind!=='e2e-staged'||![3,4].includes(config.stage))||config.maxOutputTokens!==4096||config.maximumTrials!==1||!Number.isSafeInteger(config.maxPaidRequests)||config.maxPaidRequests<(overnight?1:4)||config.maxPaidRequests>(overnight?6000:4000)||overnight&&(config.executionLenses.length!==1||config.executionLenses[0]!=='google'||config.nightBudget?.capUsd!==40||budget.nightId!==config.nightBudget.nightId||(await budget.status()).night?.capUsd!==40))throw error('E2E_BUDGET_STAGED_AUTHORITY_REQUIRED');
 const authorization=Object.freeze({});stagedScopeProofs.set(authorization,{budget,runId:config.runId,planHash:config.planHash,maxCalls:config.maxPaidRequests,quotaMode:overnight?'OWN_NIGHT_ATTEMPTS':'LEGACY_SHARED_ATTEMPTS'});
 return controller({runId:config.runId,planHash:config.planHash,maxCalls:config.maxPaidRequests,maxOutputTokens:4096,authorization});
}

const carryCode='E2E_INTEGRITY_CARRY_FORWARD_REQUIRED';
async function carryRegular(file){const stat=await lstat(file);if(!stat.isFile()||stat.isSymbolicLink())throw error(carryCode);return readFile(await realpath(file));}
async function carryJson(file){return JSON.parse((await carryRegular(file)).toString('utf8'));}
const within=(parent,file)=>{const relative=path.relative(parent,file);return relative!==''&&!relative.startsWith('..')&&!path.isAbsolute(relative);};
/** Read the historical ledger without updating its receipt, prices or attempts.
 * The receipt, sealed smoke plan, summary and transport must all agree. A status
 * string alone is never an accounting proof. Unknown requests stay reserved. */
async function smokeCarryProof(root){
 const directory=path.resolve(root,'../Handoff-private/e2e'),file=path.join(directory,'approved-500-carry-forward.json');
 try{
  for(const folder of [path.dirname(directory),directory]){try{const stat=await lstat(folder);if(!stat.isDirectory()||stat.isSymbolicLink())throw error(carryCode);}catch(caught){if(caught.code!=='ENOENT')throw caught;}}
  let raw;try{raw=await carryRegular(file);}catch(caught){if(caught.code==='ENOENT')return null;throw caught;}
  const receipt=JSON.parse(raw.toString('utf8'));if(receipt.status!=='REQUIRES_IMPORT_BEFORE_FULL_LAUNCH'||receipt.capUsd!==500||receipt.resetAllowed!==false||receipt.fullLaunchBlockedUntilImported!==true||!hash(receipt.planHash)||!hash(receipt.sourceHash)||!hash(receipt.summaryHash)||typeof receipt.ledgerFile!=='string')throw error(carryCode);
  const privateRoot=path.dirname(directory),ledgerFile=path.resolve(receipt.ledgerFile);if(!within(privateRoot,ledgerFile)||path.basename(ledgerFile)!=='e2e-budget.sqlite'||path.basename(path.dirname(ledgerFile))!=='budget')throw error(carryCode);
  // Reject a symlink anywhere under the private root before opening SQLite.
  let cursor=privateRoot;for(const part of path.relative(privateRoot,ledgerFile).split(path.sep)){cursor=path.join(cursor,part);const stat=await lstat(cursor);if(stat.isSymbolicLink())throw error(carryCode);}
  const studyDirectory=path.dirname(path.dirname(ledgerFile)),planRaw=await carryRegular(path.join(studyDirectory,'plan.json')),plan=JSON.parse(planRaw.toString('utf8')),summary=await carryJson(path.join(studyDirectory,'summary.json')),claim=await carryJson(path.join(directory,'approved-smoke-v1.json'));
  if(sha256(planRaw)!==receipt.planHash||plan.mode!=='smoke'||plan.source?.hash!==receipt.sourceHash||plan.privateDirectory!==studyDirectory||plan.maximumCalls!==8||plan.maximumAttempts!==1||plan.evaluationPermit?.productionDispatchEnabled!==false||plan.evaluationPermit.productionKillSwitchOn!==true||sha256(summary)!==receipt.summaryHash||summary.planHash!==undefined&&summary.planHash!==receipt.planHash||summary.sourceHash!==receipt.sourceHash||claim.planHash!==receipt.planHash||claim.sourceHash!==receipt.sourceHash||claim.privateDirectory!==studyDirectory||claim.maximumRealRequests!==8||claim.capUsd!==500||claim.resetAllowed!==false)throw error(carryCode);
  const kill=path.resolve(plan.evaluationPermit.killFile);if(!within(studyDirectory,kill))throw error(carryCode);await carryRegular(kill); // smoke authority must be closed
  const transportRaw=(await carryRegular(path.join(studyDirectory,'transport.jsonl'))).toString('utf8'),transport=transportRaw.split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));if(sha256(transport)!==sha256(receipt.attempts))throw error(carryCode);
  let database;let identity,attempts,halt;
  try{database=new DatabaseSync(ledgerFile,{readOnly:true});identity=JSON.parse(database.prepare("SELECT value FROM metadata WHERE key='identity'").get()?.value??'null');attempts=database.prepare('SELECT * FROM attempts ORDER BY request_id').all().map(row=>({...row}));halt=database.prepare("SELECT value FROM metadata WHERE key='halted'").get()?.value??null;}finally{database?.close();}
  if(identity?.runId!==summary.runId||identity.planHash!==receipt.planHash||identity.capUsd!==500||identity.maxCalls!==8||identity.pricingHash!==sha256(E2E_PRICING)||attempts.length!==transport.length||attempts.length>8)throw error(carryCode);
  const transportKeys=transport.map(row=>[row.lens==='meta'?'muse-spark':row.lens==='google'?'gemini':null,row.itemId,row.condition,row.payloadHash].join('|')).sort(),attemptKeys=attempts.map(row=>[row.provider,row.item_id,row.condition,row.payload_hash].join('|')).sort();if(sha256(transportKeys)!==sha256(attemptKeys))throw error(carryCode);
  let metered=0,reserved=0,tokens=0,unknown=0,providerKnown=0,providerUnknown=0;
  for(const row of attempts){const reservation=estimateE2eReservation(row.provider);if(!hash(row.request_id)||!hash(row.payload_hash)||typeof row.item_id!=='string'||!['raw','handoff'].includes(row.condition)||row.trial!==1||row.attempt!==1||!['settled','reserved','unknown'].includes(row.state)||row.upper_nano!==toNano(reservation.costUsd)||row.upper_tokens!==reservation.totalTokens)throw error(carryCode);
   if(row.state==='settled'){const usage={input:row.input_tokens,completion:row.completion_tokens,reasoning:row.reasoning_tokens,total:row.total_tokens},priced=priceE2eUsage(row.provider,usage);if(!integer(row.cost_nano)||row.provider_cost_nano!==null&&!integer(row.provider_cost_nano)||row.cost_nano<Math.max(toNano(priced.costUsd),row.provider_cost_nano??0))throw error(carryCode);metered+=row.cost_nano;tokens+=row.total_tokens;}else{reserved+=row.upper_nano;tokens+=row.upper_tokens;unknown++;}
   if(row.provider_cost_nano===null)providerUnknown++;else providerKnown+=row.provider_cost_nano;
  }
  const status=receipt.budget;if(status?.runId!==identity.runId||status.planHash!==receipt.planHash||status.calls!==attempts.length||toNano(status.meteredUsd)!==metered||toNano(status.reservedUsd)!==reserved||toNano(status.committedUsd)!==metered+reserved||status.committedTokens!==tokens||status.unknownAttempts!==unknown||status.providerUnknownAttempts!==providerUnknown||toNano(status.providerReportedKnownUsd)!==providerKnown||status.halted!==Boolean(halt)||sha256(summary.budget)!==sha256(status))throw error(carryCode);
  const descriptor=Object.freeze({schemaVersion:1,receiptHash:sha256(raw),smokePlanHash:receipt.planHash,smokeSourceHash:receipt.sourceHash,smokeSummaryHash:receipt.summaryHash,sourceLedgerHash:sha256({identity,attempts,halt}),calls:attempts.length,meteredNanoUsd:metered,reservedNanoUsd:reserved,committedNanoUsd:metered+reserved,unknownAttempts:unknown});const proof=Object.freeze({...descriptor});carryProofs.set(proof,{descriptor,attempts,halt});return proof;
 }catch(caught){throw Object.assign(error(carryCode),{cause:caught});}
}
export async function importE2eSmokeCarryForward({root=process.cwd(),budget}={}){assertE2eBudget(budget);const proof=await smokeCarryProof(path.resolve(root));if(!proof){if((await budget.status()).carryForward)throw error(carryCode);return null;}await budget.importCarryForward(proof);return proof;}
/** Metadata-only descriptor for sealing the full plan before its budget exists. */
export async function readE2eSmokeCarryForward({root=process.cwd()}={}){return smokeCarryProof(path.resolve(root));}
export async function assertE2eSmokeCarryForward({root=process.cwd(),budget,expected}={}){const proof=await smokeCarryProof(path.resolve(root));if(!proof){if(expected!==undefined||budget&&(await budget.status()).carryForward)throw error(carryCode);return true;}if(expected!==undefined&&sha256(expected)!==sha256(proof))throw error(carryCode);if(!budget)throw error(carryCode);assertE2eBudget(budget);return budget.assertCarryForward(proof);}
/** A single durable SQLite ledger covers both providers and every retry.
 * BEGIN IMMEDIATE plus FULL synchronous WAL prevents concurrent overbooking.
 * Uncertain requests retain their complete worst-case reservation. */
export async function createE2eBudget({directory,runId,planHash,capUsd=500,maxCalls=238788}={}){
 if(typeof directory!=='string'||!directory||typeof runId!=='string'||!runId||!hash(planHash)||capUsd!==500||!Number.isSafeInteger(maxCalls)||maxCalls<=0)throw error('E2E_BUDGET_IDENTITY_INVALID');
 const file=path.join(path.resolve(directory),'e2e-budget.sqlite');let database;
 try{await mkdir(directory,{recursive:true,mode:0o700});database=new DatabaseSync(file);try{await chmod(file,0o600);}catch{}
  database.exec('PRAGMA busy_timeout=10000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY,value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS attempts (request_id TEXT PRIMARY KEY,provider TEXT NOT NULL,payload_hash TEXT NOT NULL,item_id TEXT NOT NULL,trial INTEGER NOT NULL,condition TEXT NOT NULL,attempt INTEGER NOT NULL,upper_nano INTEGER NOT NULL,upper_tokens INTEGER NOT NULL,state TEXT NOT NULL,cost_nano INTEGER,provider_cost_nano INTEGER,input_tokens INTEGER,completion_tokens INTEGER,reasoning_tokens INTEGER,total_tokens INTEGER,reserved_at TEXT NOT NULL,settled_at TEXT); CREATE TABLE IF NOT EXISTS budget_scopes (scope_id TEXT PRIMARY KEY,descriptor TEXT NOT NULL,halted TEXT); CREATE TABLE IF NOT EXISTS budget_scope_attempts (scope_id TEXT NOT NULL,request_id TEXT NOT NULL UNIQUE,PRIMARY KEY(scope_id,request_id)); CREATE TABLE IF NOT EXISTS budget_nights (night_id TEXT PRIMARY KEY,descriptor TEXT NOT NULL,halted TEXT); CREATE TABLE IF NOT EXISTS budget_night_attempts (night_id TEXT NOT NULL,request_id TEXT NOT NULL UNIQUE,PRIMARY KEY(night_id,request_id));');
 }catch(caught){try{database?.close();}catch{}throw storeFailure(caught,'OPEN');}
 const identity={schemaVersion:1,runId,planHash,capUsd,maxCalls,pricingHash:sha256(E2E_PRICING)},identityText=JSON.stringify(identity);
 function transaction(fn){return storeOperation('TRANSACTION',()=>{database.exec('BEGIN IMMEDIATE');try{const out=fn();database.exec('COMMIT');return out;}catch(caught){try{database.exec('ROLLBACK');}catch(rollback){throw Object.assign(error('E2E_BUDGET_STORE_ROLLBACK'),{cause:caught,rollbackCode:typeof rollback?.code==='string'?rollback.code:null});}throw caught;}});}
 try{transaction(()=>{const prior=database.prepare("SELECT value FROM metadata WHERE key='identity'").get();if(prior&&prior.value!==identityText)throw error('E2E_BUDGET_RESUME_IDENTITY_CHANGED');if(!prior)database.prepare("INSERT INTO metadata(key,value) VALUES('identity',?)").run(identityText);});}catch(caught){try{database.close();}catch{}throw caught;}
 let closed=false;
 const assertOpen=()=>{if(closed)throw error('E2E_BUDGET_CLOSED');};
 function totals(){return storeOperation('READ',()=>{const row=database.prepare("SELECT COUNT(*) AS calls, COALESCE(SUM(CASE WHEN state='settled' THEN cost_nano ELSE 0 END),0) AS metered_nano,COALESCE(SUM(CASE WHEN state!='settled' THEN upper_nano ELSE 0 END),0) AS reserved_nano,COALESCE(SUM(CASE WHEN state='settled' THEN total_tokens ELSE upper_tokens END),0) AS committed_tokens,COALESCE(SUM(CASE WHEN state!='settled' THEN 1 ELSE 0 END),0) AS unknown_attempts,COALESCE(SUM(provider_cost_nano),0) AS provider_known_nano,COALESCE(SUM(CASE WHEN provider_cost_nano IS NULL THEN 1 ELSE 0 END),0) AS provider_unknown FROM attempts").get(),halt=database.prepare("SELECT value FROM metadata WHERE key='halted'").get();
  const carried=database.prepare("SELECT value FROM metadata WHERE key='smoke-carry-forward'").get();return{runId,planHash,capUsd:500,maxCalls,calls:Number(row.calls),meteredUsd:Number(row.metered_nano)/nano,reservedUsd:Number(row.reserved_nano)/nano,committedUsd:(Number(row.metered_nano)+Number(row.reserved_nano))/nano,committedTokens:Number(row.committed_tokens),unknownAttempts:Number(row.unknown_attempts),providerReportedKnownUsd:Number(row.provider_known_nano)/nano,providerReportedCostUsd:Number(row.provider_unknown)?null:Number(row.provider_known_nano)/nano,providerUnknownAttempts:Number(row.provider_unknown),halted:Boolean(halt),haltReason:halt?.value??null,pricingHash:identity.pricingHash,pricedEstimate:true,budgetSemantics:'Published-rate estimates plus all outstanding conservative reservations, shared by both providers. Actual invoices are separate unless response monetary cost is reported.',...(carried?{carryForward:JSON.parse(carried.value)}:{})};
 });}
 function halt(code){database.prepare("INSERT INTO metadata(key,value) VALUES('halted',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(code);}
 function scopeState(scope){
  const saved=database.prepare('SELECT descriptor,halted FROM budget_scopes WHERE scope_id=?').get(scope.scopeId);
  if(!saved||saved.descriptor!==JSON.stringify(scope))throw error('E2E_BUDGET_SCOPE_CHANGED');
  const calls=Number(database.prepare('SELECT COUNT(*) AS n FROM budget_scope_attempts WHERE scope_id=?').get(scope.scopeId).n),current=totals(),additionalCalls=current.calls-scope.baselineCalls;
  if(additionalCalls<calls||calls>scope.maxCalls)throw error('E2E_BUDGET_SCOPE_CHANGED');
  return{...current,runId:scope.runId,planHash:scope.planHash,halted:current.halted||Boolean(saved.halted),haltReason:current.haltReason??saved.halted??null,scope:{...scope,calls,additionalSharedLedgerCalls:additionalCalls,remainingCalls:Math.max(0,scope.maxCalls-(scope.quotaMode==='OWN_NIGHT_ATTEMPTS'?calls:Math.max(calls,additionalCalls))),halted:Boolean(saved.halted),haltReason:saved.halted??null},sharedLedgerRunId:runId,sharedLedgerPlanHash:planHash};
 }
 function nightState(night,scope=null){
  const saved=database.prepare('SELECT descriptor,halted FROM budget_nights WHERE night_id=?').get(night.nightId);
  if(!saved||saved.descriptor!==JSON.stringify(night))throw error('E2E_NIGHT_BUDGET_CHANGED');
  const row=database.prepare("SELECT COUNT(*) AS calls,COALESCE(SUM(CASE WHEN a.state='settled' THEN a.cost_nano ELSE 0 END),0) AS metered,COALESCE(SUM(CASE WHEN a.state!='settled' THEN a.upper_nano ELSE 0 END),0) AS reserved,COALESCE(SUM(CASE WHEN a.state!='settled' THEN 1 ELSE 0 END),0) AS unknown FROM attempts a JOIN budget_night_attempts n ON n.request_id=a.request_id WHERE n.night_id=?").get(night.nightId),current=scope?scopeState(scope):totals();
  return{...current,halted:current.halted||Boolean(saved.halted),haltReason:current.haltReason??saved.halted??null,night:{...night,calls:Number(row.calls),meteredUsd:Number(row.metered)/nano,reservedUsd:Number(row.reserved)/nano,committedUsd:(Number(row.metered)+Number(row.reserved))/nano,unknownAttempts:Number(row.unknown),remainingUsd:Math.max(0,(night.capNanoUsd-Number(row.metered)-Number(row.reserved))/nano),halted:Boolean(saved.halted),haltReason:saved.halted??null}};
 }
 function registerNightBase(base,scope=null){nightControllers.set(base,async({nightId,capUsd=40})=>{
  assertOpen();if(typeof nightId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,120}$/.test(nightId)||capUsd!==40)throw error('E2E_NIGHT_BUDGET_IDENTITY_INVALID');
  const night=transaction(()=>{const prior=database.prepare('SELECT descriptor FROM budget_nights WHERE night_id=?').get(nightId);if(prior){const existing=JSON.parse(prior.descriptor);if(existing.schemaVersion!==1||existing.nightId!==nightId||existing.capNanoUsd!==40*nano||existing.rootIdentityHash!==sha256(identity))throw error('E2E_NIGHT_BUDGET_CHANGED');nightState(existing,scope);return existing;}const current=totals(),descriptor={schemaVersion:1,nightId,capUsd:40,capNanoUsd:40*nano,rootIdentityHash:sha256(identity),baselineRootCalls:current.calls,baselineRootMeteredNanoUsd:toNano(current.meteredUsd),baselineRootReservedNanoUsd:toNano(current.reservedUsd),createdAt:new Date().toISOString()};database.prepare('INSERT INTO budget_nights(night_id,descriptor,halted) VALUES(?,?,NULL)').run(nightId,JSON.stringify(descriptor));return descriptor;});
  let aliasClosed=false;const own=requestId=>{assertOpen();if(aliasClosed)throw error('E2E_BUDGET_CLOSED');return Boolean(database.prepare('SELECT request_id FROM budget_night_attempts WHERE night_id=? AND request_id=?').get(nightId,requestId));},requireOwn=requestId=>{if(!own(requestId))throw error('E2E_NIGHT_REQUEST_REQUIRED');};
  const alias=Object.freeze({file,identity:base.identity,nightId,
   async reserve(options={}){assertOpen();if(aliasClosed)throw error('E2E_BUDGET_CLOSED');if(options.maxOutputTokens!==4096)throw error('E2E_BUDGET_SCOPE_SETTINGS_CHANGED');return reserveAttempt(options,scope,night);},
   async settle(requestId,options){requireOwn(requestId);const settled=await base.settle(requestId,options);return{...settled,...nightState(night,scope)};},
   async markUnknown(requestId){requireOwn(requestId);await base.markUnknown(requestId);return nightState(night,scope);},
   async inspect(requestId){return own(requestId)?base.inspect(requestId):null;},
   async status(){assertOpen();if(aliasClosed)throw error('E2E_BUDGET_CLOSED');return storeOperation('READ',()=>nightState(night,scope));},
   async close(){aliasClosed=true;}
  });instances.set(alias,base.identity);nightControllers.set(alias,async options=>{if(options.nightId!==nightId||options.capUsd!==undefined&&options.capUsd!==40)throw error('E2E_NIGHT_BUDGET_CHANGED');return createE2eNightBudget({budget:base,...options});});
  const controller=scopeControllers.get(base);if(controller)scopeControllers.set(alias,async options=>{const proof=stagedScopeProofs.get(options.authorization);if(proof){if(proof.budget!==alias)throw error('E2E_BUDGET_STAGED_AUTHORITY_REQUIRED');stagedScopeProofs.set(options.authorization,{...proof,budget:base});}const child=await controller(options);return createE2eNightBudget({budget:child,nightId,capUsd:40});});
  return alias;
 });}
 async function reserveAttempt({requestId,provider,payloadHash,itemId,trial,condition,attempt=1,maxOutputTokens=768}={},scope=null,night=null){
  assertOpen();if(typeof requestId!=='string'||!requestId||requestId.startsWith('carry:')||!E2E_PRICING[provider]||!hash(payloadHash)||typeof itemId!=='string'||!itemId||!Number.isInteger(trial)||trial<1||trial>3||!['raw','handoff'].includes(condition)||!Number.isInteger(attempt)||attempt<1||attempt>3)throw error('E2E_RESERVATION_INVALID');
  const reservation=estimateE2eReservation(provider,{maxOutputTokens});if(scope&&maxOutputTokens!==scope.maxOutputTokens)throw error('E2E_BUDGET_SCOPE_SETTINGS_CHANGED');let stop=false;
  const result=transaction(()=>{
   const current=totals();
   if(night){if(provider!=='gemini')throw error('E2E_NIGHT_GOOGLE_ONLY');const state=nightState(night,scope);if(state.night.halted||toNano(state.night.committedUsd)+toNano(reservation.costUsd)>night.capNanoUsd){database.prepare("UPDATE budget_nights SET halted='E2E_NIGHT_SUBCAP' WHERE night_id=?").run(night.nightId);stop=true;return nightState(night,scope);}}
   if(current.halted||current.calls>=maxCalls||toNano(current.committedUsd)+toNano(reservation.costUsd)>capNano){halt('E2E_SPEND_CAP');stop=true;return scope?scopeState(scope):totals();}
   if(scope){const state=scopeState(scope),quotaCalls=scope.quotaMode==='OWN_NIGHT_ATTEMPTS'?state.scope.calls:Math.max(state.scope.calls,state.scope.additionalSharedLedgerCalls);if(state.scope.halted||quotaCalls>=scope.maxCalls){database.prepare("UPDATE budget_scopes SET halted='E2E_SCOPE_CALL_CAP' WHERE scope_id=?").run(scope.scopeId);stop=true;return scopeState(scope);}}
   if(database.prepare('SELECT request_id FROM attempts WHERE request_id=?').get(requestId))throw error('E2E_REQUEST_ALREADY_RESERVED');
   database.prepare('INSERT INTO attempts(request_id,provider,payload_hash,item_id,trial,condition,attempt,upper_nano,upper_tokens,state,reserved_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(requestId,provider,payloadHash,itemId,trial,condition,attempt,toNano(reservation.costUsd),reservation.totalTokens,'reserved',new Date().toISOString());
   if(scope)database.prepare('INSERT INTO budget_scope_attempts(scope_id,request_id) VALUES(?,?)').run(scope.scopeId,requestId);
   if(night)database.prepare('INSERT INTO budget_night_attempts(night_id,request_id) VALUES(?,?)').run(night.nightId,requestId);
   return{...(night?nightState(night,scope):scope?scopeState(scope):totals()),requestId,reservation};
  });if(stop)throw Object.assign(error('E2E_SPEND_CAP'),{budget:result});return result;
 }
 const verifyCarry=proof=>{const value=carryProofs.get(proof);if(!value||proof.smokePlanHash===planHash)throw error(carryCode);const stored=database.prepare("SELECT value FROM metadata WHERE key='smoke-carry-forward'").get();if(!stored||stored.value!==JSON.stringify(value.descriptor))throw error(carryCode);const actual=database.prepare("SELECT * FROM attempts WHERE request_id LIKE 'carry:%' ORDER BY request_id").all().map(row=>({...row})),expected=value.attempts.map(row=>({...row,request_id:'carry:'+sha256({planHash:proof.smokePlanHash,requestId:row.request_id})})).sort((a,b)=>a.request_id.localeCompare(b.request_id));if(sha256(actual)!==sha256(expected))throw error(carryCode);return true;};
 const budget=Object.freeze({file,identity:Object.freeze(identity),
  async importCarryForward(proof){assertOpen();const value=carryProofs.get(proof);if(!value||proof.smokePlanHash===planHash)throw error(carryCode);return transaction(()=>{const prior=database.prepare("SELECT value FROM metadata WHERE key='smoke-carry-forward'").get();if(prior){verifyCarry(proof);return totals();}if(totals().calls!==0||value.attempts.length>maxCalls||proof.committedNanoUsd>capNano)throw error(carryCode);const columns=['request_id','provider','payload_hash','item_id','trial','condition','attempt','upper_nano','upper_tokens','state','cost_nano','provider_cost_nano','input_tokens','completion_tokens','reasoning_tokens','total_tokens','reserved_at','settled_at'],insert=database.prepare('INSERT INTO attempts('+columns.join(',')+') VALUES('+columns.map(()=>'?').join(',')+')');for(const row of value.attempts){const imported={...row,request_id:'carry:'+sha256({planHash:proof.smokePlanHash,requestId:row.request_id})};insert.run(...columns.map(key=>imported[key]));}database.prepare("INSERT INTO metadata(key,value) VALUES('smoke-carry-forward',?)").run(JSON.stringify(value.descriptor));if(value.halt)halt(value.halt);verifyCarry(proof);return totals();});},
  async assertCarryForward(proof){assertOpen();return storeOperation('READ',()=>verifyCarry(proof));},
  async reserve(options){return reserveAttempt(options);},
  async settle(requestId,{usage,providerReportedCostUsd=null}={}){assertOpen();if(String(requestId).startsWith('carry:'))throw error(carryCode);let overrun=false;const result=transaction(()=>{const row=database.prepare('SELECT * FROM attempts WHERE request_id=?').get(requestId);if(!row)throw error('E2E_RESERVATION_REQUIRED');if(row.state==='settled')throw error('E2E_REQUEST_ALREADY_SETTLED');const priced=priceE2eUsage(row.provider,usage),providerNano=providerReportedCostUsd===null?null:toNano(providerReportedCostUsd),costNano=Math.max(toNano(priced.costUsd),providerNano??0);
    if(costNano>row.upper_nano||usage.total>row.upper_tokens){halt('E2E_RESERVATION_OVERRUN');overrun=true;}
    database.prepare("UPDATE attempts SET state='settled',cost_nano=?,provider_cost_nano=?,input_tokens=?,completion_tokens=?,reasoning_tokens=?,total_tokens=?,settled_at=? WHERE request_id=?").run(costNano,providerNano,usage.input,usage.completion,usage.reasoning,usage.total,new Date().toISOString(),requestId);
    if(toNano(totals().committedUsd)>capNano){halt('E2E_SPEND_CAP');overrun=true;}return{...totals(),requestId,meteredRequestUsd:costNano/nano,providerReportedRequestUsd:providerReportedCostUsd,usage:structuredClone(usage),overrun};});if(overrun)throw Object.assign(error('E2E_RESERVATION_OVERRUN'),{budget:result});return result;
  },
  async markUnknown(requestId){assertOpen();if(String(requestId).startsWith('carry:'))throw error(carryCode);return transaction(()=>{const row=database.prepare('SELECT state FROM attempts WHERE request_id=?').get(requestId);if(!row)throw error('E2E_RESERVATION_REQUIRED');if(row.state!=='settled')database.prepare("UPDATE attempts SET state='unknown' WHERE request_id=?").run(requestId);return totals();});},
  async inspect(requestId){assertOpen();return storeOperation('READ',()=>{const row=database.prepare('SELECT request_id,provider,payload_hash,item_id,trial,condition,attempt,state,upper_nano,cost_nano,provider_cost_nano,input_tokens,completion_tokens,reasoning_tokens,total_tokens FROM attempts WHERE request_id=?').get(requestId);return row?{requestId:row.request_id,provider:row.provider,payloadHash:row.payload_hash,itemId:row.item_id,trial:row.trial,condition:row.condition,attempt:row.attempt,state:row.state,reservedUsd:row.upper_nano/nano,outstandingReservedUsd:row.state==='settled'?0:row.upper_nano/nano,meteredUsd:row.cost_nano===null?null:row.cost_nano/nano,providerReportedCostUsd:row.provider_cost_nano===null?null:row.provider_cost_nano/nano,totalTokens:row.total_tokens,usage:row.state==='settled'?{input:row.input_tokens,completion:row.completion_tokens,reasoning:row.reasoning_tokens,total:row.total_tokens}:null}:null;});},
  async status(){assertOpen();return totals();},
  async close(){if(closed)return;closed=true;return storeOperation('CLOSE',()=>database.close());},
 });instances.set(budget,budget.identity);
 scopeControllers.set(budget,async({runId:scopeRunId,planHash:scopePlanHash,maxCalls:scopeMaxCalls,maxOutputTokens,authorization})=>{
  const staged=stagedScopeProofs.get(authorization);stagedScopeProofs.delete(authorization);
  assertOpen();if(typeof scopeRunId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,180}$/.test(scopeRunId)||scopeRunId===runId||!hash(scopePlanHash)||scopePlanHash===planHash||!Number.isSafeInteger(scopeMaxCalls)||scopeMaxCalls<1||scopeMaxCalls>40&&(!staged||staged.budget!==budget||staged.runId!==scopeRunId||staged.planHash!==scopePlanHash||staged.maxCalls!==scopeMaxCalls)||maxOutputTokens!==4096)throw error('E2E_BUDGET_SCOPE_SETTINGS_INVALID');
  const scopeId=sha256({scopeRunId}),scope=transaction(()=>{
   const saved=database.prepare('SELECT descriptor FROM budget_scopes WHERE scope_id=?').get(scopeId);
   if(saved){const prior=JSON.parse(saved.descriptor);if(prior.schemaVersion!==1||prior.scopeId!==scopeId||prior.rootIdentityHash!==sha256(identity)||prior.runId!==scopeRunId||prior.planHash!==scopePlanHash||prior.maxCalls!==scopeMaxCalls||prior.maxOutputTokens!==maxOutputTokens||(prior.quotaMode??'LEGACY_SHARED_ATTEMPTS')!==(staged?.quotaMode??'LEGACY_SHARED_ATTEMPTS')||!integer(prior.baselineCalls)||!integer(prior.baselineMeteredNanoUsd)||!integer(prior.baselineReservedNanoUsd))throw error('E2E_BUDGET_SCOPE_CHANGED');scopeState(prior);return prior;}
   const current=totals(),value={schemaVersion:1,scopeId,rootIdentityHash:sha256(identity),runId:scopeRunId,planHash:scopePlanHash,maxCalls:scopeMaxCalls,maxOutputTokens,...(staged?.quotaMode==='OWN_NIGHT_ATTEMPTS'?{quotaMode:'OWN_NIGHT_ATTEMPTS'}:{}),baselineCalls:current.calls,baselineMeteredNanoUsd:toNano(current.meteredUsd),baselineReservedNanoUsd:toNano(current.reservedUsd),createdAt:new Date().toISOString()};
   database.prepare('INSERT INTO budget_scopes(scope_id,descriptor,halted) VALUES(?,?,NULL)').run(scopeId,JSON.stringify(value));return value;
  });let scopeClosed=false;
  const assertScopeOpen=()=>{assertOpen();if(scopeClosed)throw error('E2E_BUDGET_CLOSED');};
  const belongs=requestId=>{assertScopeOpen();return storeOperation('READ',()=>{scopeState(scope);return Boolean(database.prepare('SELECT request_id FROM budget_scope_attempts WHERE scope_id=? AND request_id=?').get(scope.scopeId,requestId));});};
  const requireOwn=requestId=>{if(!belongs(requestId))throw error('E2E_BUDGET_SCOPE_REQUEST_REQUIRED');};
  const alias=Object.freeze({file,identity:Object.freeze({schemaVersion:1,runId:scopeRunId,planHash:scopePlanHash,capUsd:500,maxCalls:scopeMaxCalls,maxOutputTokens,pricingHash:identity.pricingHash,sharedLedgerRunId:runId,sharedLedgerPlanHash:planHash}),
   async reserve(options={}){assertScopeOpen();if(options.maxOutputTokens!==undefined&&options.maxOutputTokens!==maxOutputTokens)throw error('E2E_BUDGET_SCOPE_SETTINGS_CHANGED');return reserveAttempt({...options,maxOutputTokens},scope);},
   async settle(requestId,options){requireOwn(requestId);const settled=await budget.settle(requestId,options);return{...settled,...await alias.status()};},
   async markUnknown(requestId){requireOwn(requestId);await budget.markUnknown(requestId);return alias.status();},
   async inspect(requestId){return belongs(requestId)?budget.inspect(requestId):null;},
   async status(){assertScopeOpen();return storeOperation('READ',()=>scopeState(scope));},
   async close(){scopeClosed=true;},
  });instances.set(alias,alias.identity);registerNightBase(alias,scope);return alias;
 });registerNightBase(budget);return budget;
}
