/** Read-only admission proof for the already approved ledger. This module can
 * neither create a budget/night nor settle, erase or reinterpret an attempt. */
import {lstat,realpath} from 'node:fs/promises';import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';import {sha256} from '../rag/receipts.mjs';
const need=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
export const ENGINE_PRESERVED_LEDGER_FLOORS=Object.freeze({calls:1989,meteredNano:4019351200,reservedNano:3974144000,unknownAttempts:14,nightCalls:484,nightMeteredNano:265273000});
async function existingRegular(file){
 let info;try{info=await lstat(file);}catch(error){if(error.code==='ENOENT')throw Object.assign(Error('ENGINE_EXISTING_BUDGET_MISSING'),{code:'ENGINE_EXISTING_BUDGET_MISSING'});throw error;}
 need(info.isFile()&&!info.isSymbolicLink(),'ENGINE_EXISTING_BUDGET_FILE_INVALID');let cursor=path.dirname(file);for(;;){const ancestor=await lstat(cursor);need(ancestor.isDirectory()&&!ancestor.isSymbolicLink(),'ENGINE_EXISTING_BUDGET_SYMLINK_DENIED');const parent=path.dirname(cursor);if(parent===cursor)break;cursor=parent;}
 need(path.resolve(await realpath(file))===path.resolve(file),'ENGINE_EXISTING_BUDGET_PATH_CHANGED');
 for(const suffix of ['-wal','-shm'])try{const side=await lstat(file+suffix);need(side.isFile()&&!side.isSymbolicLink(),'ENGINE_EXISTING_BUDGET_FILE_INVALID');}catch(error){if(error.code!=='ENOENT')throw error;}
}
export async function verifyExistingEngineNightLedger({directory,expectedIdentity,nightId='overnight-20261102',preservedBaseline=null}={}){
 need(path.isAbsolute(directory??'')&&expectedIdentity?.runId==='2026-11-01-full-e2e-arm-a-v1'&&expectedIdentity.planHash==='c55ea26b9b34d39ca94e222917643a76591ed204a53e21c319678cef21bacad7'&&expectedIdentity.capUsd===500&&expectedIdentity.maxCalls===238788&&nightId==='overnight-20261102','ENGINE_EXISTING_BUDGET_EXPECTATION_INVALID');
 const file=path.join(directory,'e2e-budget.sqlite');await existingRegular(file);let db;
 try{db=new DatabaseSync(file,{readOnly:true,allowExtension:false});db.exec('PRAGMA query_only=ON; BEGIN');
  const identityRow=db.prepare("SELECT value FROM metadata WHERE key='identity'").get();let identity;try{identity=JSON.parse(identityRow?.value);}catch{need(false,'ENGINE_EXISTING_BUDGET_IDENTITY_INVALID');}
  need(sha256(identity)===sha256(expectedIdentity),'ENGINE_EXISTING_BUDGET_IDENTITY_CHANGED');
  const nightRow=db.prepare('SELECT descriptor,halted FROM budget_nights WHERE night_id=?').get(nightId);need(nightRow,'ENGINE_EXISTING_NIGHT_MISSING');let night;try{night=JSON.parse(nightRow.descriptor);}catch{need(false,'ENGINE_EXISTING_NIGHT_INVALID');}
  need(night.schemaVersion===1&&night.nightId===nightId&&night.capUsd===40&&night.capNanoUsd===40000000000&&night.rootIdentityHash===sha256(identity),'ENGINE_EXISTING_NIGHT_CHANGED');
  const total=db.prepare("SELECT COUNT(*) AS calls,COALESCE(SUM(CASE WHEN state='settled' THEN cost_nano ELSE 0 END),0) AS meteredNano,COALESCE(SUM(CASE WHEN state!='settled' THEN upper_nano ELSE 0 END),0) AS reservedNano,COALESCE(SUM(CASE WHEN state!='settled' THEN 1 ELSE 0 END),0) AS unknownAttempts FROM attempts").get(),nightTotal=db.prepare("SELECT COUNT(*) AS calls,COALESCE(SUM(CASE WHEN a.state='settled' THEN a.cost_nano ELSE 0 END),0) AS meteredNano FROM attempts a JOIN budget_night_attempts n ON n.request_id=a.request_id WHERE n.night_id=?").get(nightId),rootHalt=db.prepare("SELECT value FROM metadata WHERE key='halted'").get();
  need(!rootHalt&&!nightRow.halted,'ENGINE_EXISTING_BUDGET_HALTED');
  const floors=ENGINE_PRESERVED_LEDGER_FLOORS;need(total.calls>=floors.calls&&total.meteredNano>=floors.meteredNano&&nightTotal.calls>=floors.nightCalls&&nightTotal.meteredNano>=floors.nightMeteredNano,'ENGINE_EXISTING_BUDGET_BELOW_PRESERVED_FLOOR');
  // A lower reservation requires separately reviewed settlement evidence. The
  // guard never infers settlement from a missing row or silently clears one.
  need(total.reservedNano>=floors.reservedNano&&total.unknownAttempts>=floors.unknownAttempts,'ENGINE_EXISTING_BUDGET_RESERVATION_PROOF_REQUIRED');
  const unknown=db.prepare("SELECT request_id,upper_nano,state FROM attempts WHERE state!='settled' ORDER BY request_id").all().map(row=>{need(typeof row.request_id==='string'&&row.request_id.length>0&&['unknown','reserved'].includes(row.state)&&Number.isSafeInteger(row.upper_nano)&&row.upper_nano>=0,'ENGINE_EXISTING_BUDGET_RESERVATION_INVALID');return{requestHash:sha256({requestId:row.request_id}),upperNano:row.upper_nano,state:row.state};});
  const rootIdentityHash=sha256(identity);if(preservedBaseline){need(preservedBaseline.rootIdentityHash===rootIdentityHash&&preservedBaseline.nightId===nightId&&Array.isArray(preservedBaseline.unknownReservations),'ENGINE_EXISTING_BUDGET_BASELINE_CHANGED');const current=new Map(unknown.map(row=>[row.requestHash,row]));for(const prior of preservedBaseline.unknownReservations){const row=current.get(prior.requestHash);need(row&&row.upperNano===prior.upperNano,'ENGINE_EXISTING_BUDGET_RESERVATION_PROOF_REQUIRED');}}
  db.exec('COMMIT');return{kind:'EXISTING_LEDGER_READ_ONLY_ADMISSION_V1',rootIdentityHash,nightId,calls:total.calls,meteredNano:total.meteredNano,reservedNano:total.reservedNano,unknownAttempts:total.unknownAttempts,nightCalls:nightTotal.calls,nightMeteredNano:nightTotal.meteredNano,unknownReservations:unknown,readOnly:true,ledgerCreated:false,nightCreated:false,attemptsChanged:0};
 }catch(error){if(/^ENGINE_[A-Z0-9_]+$/.test(error.code??''))throw error;throw Object.assign(Error('ENGINE_EXISTING_BUDGET_SCHEMA_INVALID'),{code:'ENGINE_EXISTING_BUDGET_SCHEMA_INVALID'});}finally{db?.close();}
}
