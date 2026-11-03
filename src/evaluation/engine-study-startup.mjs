/** Failure recording wraps startup as well as the running controller. It has
 * no ledger/client/filesystem owner; tests inject a metadata-only recorder. */
import {engineStudyHardFailure,assertEngineStudyMetadata} from './engine-study.mjs';
import {nightTime,atomicNightJson,optionalNightJson,nightHash} from './overnight-io.mjs';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
const errorCode=error=>/^[A-Z][A-Z0-9_]{0,110}$/.test(error?.code??'')?error.code:'ENGINE_STUDY_DRIVER_INFRA_ERROR';
export function engineStudyFailureMetadata(error,{runId,phase='STARTUP'}={}){
 const value={status:'STOPPED',...nightTime(),runId,phase,reasonCode:errorCode(error),hardStop:engineStudyHardFailure(error)||phase==='STARTUP',tuesdayRunStarted:false,productionDispatchEnabled:false,metaApiCalls:0};assertEngineStudyMetadata(value);return value;
}
export async function guardEngineStudyOperation({operation,persistFailure,runId}={}){
 try{return await operation();}catch(caught){const error=caught instanceof Error?caught:Object.assign(Error('ENGINE_STUDY_UNKNOWN_STARTUP_FAILURE'),{code:'ENGINE_STUDY_UNKNOWN_STARTUP_FAILURE'}),record=error.engineStudyFailure??engineStudyFailureMetadata(error,{runId,phase:'STARTUP'});error.engineStudyFailure=record;try{await persistFailure(record);}catch{error.engineFailurePersistenceUnavailable=true;}throw error;}
}
export function createEngineFailureRecorder({directory}={}){
 if(typeof directory!=='string'||!path.isAbsolute(directory))throw Object.assign(Error('ENGINE_FAILURE_DIRECTORY_INVALID'),{code:'ENGINE_FAILURE_DIRECTORY_INVALID'});
 return async record=>{assertEngineStudyMetadata(record);await mkdir(path.join(directory,'failure-history'),{recursive:true});await atomicNightJson(path.join(directory,'failure-history',Date.now()+'-'+randomUUID()+'-'+nightHash(record).slice(0,12)+'.json'),record);const hardFile=path.join(directory,'hardstop.json'),priorHard=await optionalNightJson(hardFile);if(record.hardStop&&!priorHard)await atomicNightJson(hardFile,record);const prior=await optionalNightJson(path.join(directory,'stop.json'));if(!prior?.hardStop)await atomicNightJson(path.join(directory,'stop.json'),record);};
}
