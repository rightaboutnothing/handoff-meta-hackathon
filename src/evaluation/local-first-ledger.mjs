import {DatabaseSync} from 'node:sqlite';
import {mkdir,lstat} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';

const fail=code=>Object.assign(new Error(code),{code});
const need=(condition,code)=>{if(!condition)throw fail(code);};
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const integer=value=>Number.isSafeInteger(value)&&value>=0;
const nonnegative=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const tokenFields=['localInput','localOutput','cloudInputEstimate','cloudOutputEstimate','cloudReasoningEstimate'];
const fields=['requestHash','queryHash','lens','trial','localModelId','cloudModelId','route','reasonCode','confidence','threshold','configHash','tokens','estimatedCloudCostUsd','cloudCalls','localLatencyMs'];
const models={meta:{local:['llama3.2:3b','llama3.1:8b'],cloud:['muse-spark-1.3']},google:{local:['gemma3:4b','gemma3:12b'],cloud:['gemini-3.1-flash-lite']}};

function normalize(row,{configHash,reasonCodes,modelBindings}){
 need(row&&typeof row==='object'&&!Array.isArray(row)&&Object.keys(row).every(key=>fields.includes(key)),'LOCAL_FIRST_LEDGER_CONTENT_FORBIDDEN');
 need(hash(row.requestHash)&&hash(row.queryHash)&&['meta','google'].includes(row.lens)&&Number.isSafeInteger(row.trial)&&row.trial>=1,'LOCAL_FIRST_LEDGER_IDENTITY_INVALID');
 need(models[row.lens].local.includes(row.localModelId)&&models[row.lens].cloud.includes(row.cloudModelId),'LOCAL_FIRST_LEDGER_MODEL_INVALID');
 const selected=modelBindings[row.lens];need(row.localModelId===selected.localModelId&&row.cloudModelId===selected.cloudModelId&&row.threshold===selected.confidenceThreshold,'LOCAL_FIRST_LEDGER_SELECTED_CONFIG_CHANGED');
 need(['LOCAL','CLOUD','BLOCK'].includes(row.route)&&reasonCodes.includes(row.reasonCode),'LOCAL_FIRST_LEDGER_REASON_INVALID');
 need(row.configHash===configHash,'LOCAL_FIRST_LEDGER_CONFIG_CHANGED');
 need(row.confidence===null||nonnegative(row.confidence)&&row.confidence<=1,'LOCAL_FIRST_LEDGER_CONFIDENCE_INVALID');
 need(nonnegative(row.threshold)&&row.threshold<=1,'LOCAL_FIRST_LEDGER_THRESHOLD_INVALID');
 need(row.cloudCalls===0,'LOCAL_FIRST_LEDGER_NOT_A_SPEND_LEDGER');
 need(row.localLatencyMs===null||nonnegative(row.localLatencyMs),'LOCAL_FIRST_LEDGER_LATENCY_INVALID');
 need(row.tokens&&Object.keys(row.tokens).length===tokenFields.length&&Object.keys(row.tokens).every(key=>tokenFields.includes(key))&&tokenFields.every(key=>row.tokens[key]===null||integer(row.tokens[key])),'LOCAL_FIRST_LEDGER_TOKENS_INVALID');
 need(row.estimatedCloudCostUsd===null||nonnegative(row.estimatedCloudCostUsd),'LOCAL_FIRST_LEDGER_COST_INVALID');
 need(row.route==='CLOUD'||row.estimatedCloudCostUsd===0,'LOCAL_FIRST_LEDGER_NONCLOUD_COST_INVALID');
 return JSON.parse(JSON.stringify(row));
}

/** Separate durable route-decision ledger. Does not open, modify, reserve or
 * settle the shared US$500 paid-cloud ledger. Query contents are never stored.
 * Identical replays are idempotent; changed completed decisions fail closed. */
export async function createLocalFirstLedger({directory,runHash,configHash,reasonCodes,modelBindings}={}){
 need(typeof directory==='string'&&directory&&hash(runHash)&&hash(configHash)&&Array.isArray(reasonCodes)&&reasonCodes.length>0&&reasonCodes.every(code=>typeof code==='string'&&/^[A-Z][A-Z_0-9]{0,79}$/.test(code)),'LOCAL_FIRST_LEDGER_OPTIONS_INVALID');
 reasonCodes=Object.freeze([...reasonCodes]);
 need(modelBindings&&Object.keys(modelBindings).sort().join(',')==='google,meta','LOCAL_FIRST_LEDGER_BINDINGS_REQUIRED');
 for(const lens of ['meta','google']){const selected=modelBindings[lens];need(selected&&Object.keys(selected).sort().join(',')==='cloudModelId,confidenceThreshold,localModelId'&&models[lens].local.includes(selected.localModelId)&&models[lens].cloud.includes(selected.cloudModelId)&&nonnegative(selected.confidenceThreshold)&&selected.confidenceThreshold<=1,'LOCAL_FIRST_LEDGER_BINDINGS_INVALID');}
 modelBindings=Object.freeze(Object.fromEntries(['meta','google'].map(lens=>[lens,Object.freeze({...modelBindings[lens]})])));
 await mkdir(directory,{recursive:true});const folder=await lstat(directory);need(folder.isDirectory()&&!folder.isSymbolicLink(),'LOCAL_FIRST_LEDGER_DIRECTORY_INVALID');
 const file=path.join(path.resolve(directory),'routing-ledger.sqlite');try{const prior=await lstat(file);need(prior.isFile()&&!prior.isSymbolicLink(),'LOCAL_FIRST_LEDGER_FILE_INVALID');}catch(error){if(error.code!=='ENOENT')throw error;}
 const db=new DatabaseSync(file);let closed=false;
 const assertOpen=()=>need(!closed,'LOCAL_FIRST_LEDGER_CLOSED');
 try{
  db.exec('PRAGMA busy_timeout=10000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS route_identity (id INTEGER PRIMARY KEY CHECK(id=1),value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS route_decisions (cell_hash TEXT PRIMARY KEY,decision_hash TEXT NOT NULL,route TEXT NOT NULL,reason_code TEXT NOT NULL,metadata TEXT NOT NULL,recorded_at TEXT NOT NULL); CREATE TABLE IF NOT EXISTS route_outcomes (cell_hash TEXT PRIMARY KEY,outcome_hash TEXT NOT NULL,metadata TEXT NOT NULL,recorded_at TEXT NOT NULL); CREATE TABLE IF NOT EXISTS route_local_recoveries (attempt_id INTEGER PRIMARY KEY AUTOINCREMENT,cell_hash TEXT NOT NULL,metadata TEXT NOT NULL,recorded_at TEXT NOT NULL);');
  const identity=JSON.stringify({version:3,runHash,configHash,modelBindings,reasonCodes:[...reasonCodes].sort(),spendLedger:false,productionDispatchEnabled:false}),prior=db.prepare('SELECT value FROM route_identity WHERE id=1').get();
  need(!prior||prior.value===identity,'LOCAL_FIRST_LEDGER_RESUME_CHANGED');if(!prior)db.prepare('INSERT INTO route_identity(id,value) VALUES(1,?)').run(identity);
 }catch(error){db.close();throw error;}
 return Object.freeze({file,
  record(value){assertOpen();const row=normalize(value,{configHash,reasonCodes,modelBindings}),cellHash=digest({runHash,requestHash:row.requestHash,lens:row.lens,trial:row.trial}),decisionHash=digest(row);db.exec('BEGIN IMMEDIATE');try{const prior=db.prepare('SELECT decision_hash FROM route_decisions WHERE cell_hash=?').get(cellHash);if(prior){need(prior.decision_hash===decisionHash,'LOCAL_FIRST_LEDGER_FINISHED_CHANGED');db.exec('COMMIT');return{saved:false,replayed:true,cellHash,decisionHash};}db.prepare('INSERT INTO route_decisions(cell_hash,decision_hash,route,reason_code,metadata,recorded_at) VALUES(?,?,?,?,?,?)').run(cellHash,decisionHash,row.route,row.reasonCode,JSON.stringify(row),new Date().toISOString());db.exec('COMMIT');return{saved:true,replayed:false,cellHash,decisionHash};}catch(error){db.exec('ROLLBACK');throw error;}},
  get({requestHash,lens,trial=1}={}){assertOpen();need(hash(requestHash)&&['meta','google'].includes(lens)&&Number.isSafeInteger(trial)&&trial>=1,'LOCAL_FIRST_LEDGER_IDENTITY_INVALID');const row=db.prepare('SELECT metadata FROM route_decisions WHERE cell_hash=?').get(digest({runHash,requestHash,lens,trial}));return row?JSON.parse(row.metadata):null;},
  recordOutcome(value){
   assertOpen();const allowed=['requestHash','queryHash','lens','trial','configHash','route','outcome','reasonCode'];need(value&&typeof value==='object'&&Object.keys(value).length===allowed.length&&Object.keys(value).every(key=>allowed.includes(key)),'LOCAL_FIRST_LEDGER_OUTCOME_INVALID');
   need(hash(value.requestHash)&&hash(value.queryHash)&&['meta','google'].includes(value.lens)&&Number.isSafeInteger(value.trial)&&value.trial>=1&&value.configHash===configHash,'LOCAL_FIRST_LEDGER_OUTCOME_INVALID');
   const routes={BLOCKED:'BLOCK',LOCAL_READY:'LOCAL',CLOUD_READY:'CLOUD'},errorReasons=['OUTBOUND_FINALIZATION_FAILED','LOCAL_FINALIZATION_FAILED'];
   need(value.outcome==='ERROR'?['LOCAL','CLOUD','BLOCK'].includes(value.route)&&errorReasons.includes(value.reasonCode):routes[value.outcome]===value.route&&reasonCodes.includes(value.reasonCode),'LOCAL_FIRST_LEDGER_OUTCOME_INVALID');
   const cellHash=digest({runHash,requestHash:value.requestHash,lens:value.lens,trial:value.trial}),outcomeHash=digest(value),row=JSON.parse(JSON.stringify(value));db.exec('BEGIN IMMEDIATE');try{
    const decision=db.prepare('SELECT route,metadata FROM route_decisions WHERE cell_hash=?').get(cellHash);need(decision&&decision.route===value.route&&JSON.parse(decision.metadata).queryHash===value.queryHash,'LOCAL_FIRST_LEDGER_OUTCOME_WITHOUT_PROPOSAL');const prior=db.prepare('SELECT outcome_hash FROM route_outcomes WHERE cell_hash=?').get(cellHash);if(prior){need(prior.outcome_hash===outcomeHash,'LOCAL_FIRST_LEDGER_OUTCOME_CHANGED');db.exec('COMMIT');return{saved:false,replayed:true,outcomeHash};}
    db.prepare('INSERT INTO route_outcomes(cell_hash,outcome_hash,metadata,recorded_at) VALUES(?,?,?,?)').run(cellHash,outcomeHash,JSON.stringify(row),new Date().toISOString());db.exec('COMMIT');return{saved:true,replayed:false,outcomeHash};
   }catch(error){db.exec('ROLLBACK');throw error;}
  },
  getOutcome({requestHash,lens,trial=1}={}){assertOpen();need(hash(requestHash)&&['meta','google'].includes(lens)&&Number.isSafeInteger(trial)&&trial>=1,'LOCAL_FIRST_LEDGER_IDENTITY_INVALID');const row=db.prepare('SELECT metadata FROM route_outcomes WHERE cell_hash=?').get(digest({runHash,requestHash,lens,trial}));return row?JSON.parse(row.metadata):null;},
  recordLocalRecovery(value){
   assertOpen();const allowed=['requestHash','queryHash','lens','trial','configHash','route','outcome','reasonCode','checkpointHash','answerHash','regenerated','recoveryLatencyMs'];
   need(value&&Object.keys(value).length===allowed.length&&Object.keys(value).every(key=>allowed.includes(key))&&hash(value.requestHash)&&hash(value.queryHash)&&['meta','google'].includes(value.lens)&&Number.isSafeInteger(value.trial)&&value.trial>=1&&value.configHash===configHash&&value.route==='LOCAL'&&['LOCAL_READY','HELD'].includes(value.outcome)&&reasonCodes.includes(value.reasonCode)&&(hash(value.checkpointHash)||value.outcome==='HELD'&&value.checkpointHash===null)&&(hash(value.answerHash)||value.outcome==='HELD'&&value.answerHash===null)&&typeof value.regenerated==='boolean'&&nonnegative(value.recoveryLatencyMs),'LOCAL_FIRST_LEDGER_RECOVERY_INVALID');
   const cellHash=digest({runHash,requestHash:value.requestHash,lens:value.lens,trial:value.trial}),prior=db.prepare('SELECT metadata FROM route_decisions WHERE cell_hash=?').get(cellHash);
   need(prior&&JSON.parse(prior.metadata).route==='LOCAL'&&JSON.parse(prior.metadata).queryHash===value.queryHash,'LOCAL_FIRST_LEDGER_RECOVERY_WITHOUT_LOCAL_PROPOSAL');
   // Append-only: a prior ERROR is evidence, never overwritten to manufacture
   // a successful original execution. Evaluator item checkpoints own completion.
   db.prepare('INSERT INTO route_local_recoveries(cell_hash,metadata,recorded_at) VALUES(?,?,?)').run(cellHash,JSON.stringify(value),new Date().toISOString());return{saved:true};
  },
  getLocalRecovery({requestHash,lens,trial=1}={}){assertOpen();need(hash(requestHash)&&['meta','google'].includes(lens)&&Number.isSafeInteger(trial)&&trial>=1,'LOCAL_FIRST_LEDGER_IDENTITY_INVALID');const row=db.prepare('SELECT metadata FROM route_local_recoveries WHERE cell_hash=? ORDER BY attempt_id DESC LIMIT 1').get(digest({runHash,requestHash,lens,trial}));return row?JSON.parse(row.metadata):null;},
  summary(){assertOpen();return{decisions:Number(db.prepare('SELECT COUNT(*) AS n FROM route_decisions').get().n),finalizedProposals:Number(db.prepare('SELECT COUNT(*) AS n FROM route_outcomes').get().n),pendingProposals:Number(db.prepare('SELECT COUNT(*) AS n FROM route_decisions d LEFT JOIN route_outcomes o ON d.cell_hash=o.cell_hash WHERE o.cell_hash IS NULL').get().n),byRoute:db.prepare('SELECT route,COUNT(*) AS count FROM route_decisions GROUP BY route ORDER BY route').all().map(row=>({...row})),cloudCalls:0,actualSpendUsd:0,cloudExecutionComplete:false,productionDispatchEnabled:false};},
  close(){if(closed)return;closed=true;db.close();}
 });
}
