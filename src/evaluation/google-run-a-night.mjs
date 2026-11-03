import {estimateE2eReservation,createE2eNightBudget} from './e2e-budget.mjs';
import {runAError} from './google-run-a-plan.mjs';
export {createE2eNightBudget};
export const GOOGLE_NIGHT_CAP_USD=40;
export const GOOGLE_NIGHT_ARMS=Object.freeze(['A1_RAW_GOOGLE','A2_HANDOFF_CLOUD_ONLY','A3_LOCAL_FIRST','A4_FULLY_LOCAL']);
const need=(ok,code)=>{if(!ok)throw runAError(code);};
/** Presence only: no credential getter/value/length is accessed. */
export function googleNightAuthAvailability(environment=process.env){return{provider:'gemini',keyFound:Reflect.has(environment,'GEMINI_API_KEY'),source:'process.env',valueRead:false};}
export function assertGoogleNightAuthEnvironment(environment=process.env){need(googleNightAuthAvailability(environment).keyFound,'AUTH_ENV_MISSING');return true;}
/** This is passed only to the existing authenticated cloud owner. A secret is
 * obtained privately at an actual authorized request, never for a report. */
export function googleOnlyRequestEnvironment(environment=process.env){
 assertGoogleNightAuthEnvironment(environment);
 return Object.freeze(Object.defineProperty({},'GEMINI_API_KEY',{enumerable:true,get(){const value=environment.GEMINI_API_KEY;need(typeof value==='string'&&value.trim().length>0,'AUTH_ENV_MISSING');return value;}}));
}
export function estimateGoogleNightBatch({items,arms=3,attempts=3,measuredMeanUsd=null}={}){
 need(Number.isSafeInteger(items)&&items>=0&&Number.isSafeInteger(arms)&&arms>=1&&arms<=3&&Number.isSafeInteger(attempts)&&attempts>=1&&attempts<=3,'RUN_A_BATCH_ESTIMATE_INVALID');
 need(measuredMeanUsd===null||Number.isFinite(measuredMeanUsd)&&measuredMeanUsd>=0,'RUN_A_BATCH_ESTIMATE_INVALID');
 const logicalRequests=items*arms,maximumPhysicalAttempts=logicalRequests*attempts,reservation=estimateE2eReservation('gemini',{maxOutputTokens:4096});
 return{items,logicalRequests,maximumPhysicalAttempts,estimatedUsageFeesUsd:measuredMeanUsd===null?null:logicalRequests*measuredMeanUsd,estimateSource:measuredMeanUsd===null?'UNAVAILABLE':'HISTORICAL_MEASURED_MEAN_ASSUMPTION',maximumOutstandingReservationUsd:maximumPhysicalAttempts*reservation.costUsd,reservationPerAttemptUsd:reservation.costUsd,nightCapUsd:40,sharedRootCapUsd:500,reasoningIncluded:true,invoiceCostKnown:false};
}
/** Wrong answers and blocks never inflate headline savings. A tolerance match
 * is exposed separately; headline credit conservatively requires full credit. */
export function googleNightSavingsGate({arm='A3_LOCAL_FIRST',route,fullCredit=null,score=null,cloudScore=null,safetyPassed=false,piiPassed=false,allChecksPassed=false,tolerance=.02,meanCloudFeeUsd=null}={}){
 need(GOOGLE_NIGHT_ARMS.includes(arm)&&['LOCAL','CLOUD','BLOCK'].includes(route)&&[true,false,null].includes(fullCredit)&&Number.isFinite(tolerance)&&tolerance>=0&&tolerance<=.02,'RUN_A_SAVINGS_INPUT_INVALID');
 need(meanCloudFeeUsd===null||Number.isFinite(meanCloudFeeUsd)&&meanCloudFeeUsd>=0,'RUN_A_SAVINGS_INPUT_INVALID');
 const local=route==='LOCAL',safe=safetyPassed===true&&piiPassed===true&&allChecksPassed===true,graded=fullCredit!==null,verifiedCorrectLocal=local&&fullCredit===true&&safe;
 const withinCloudTolerance=local&&Number.isFinite(score)&&score>=0&&score<=1&&Number.isFinite(cloudScore)&&cloudScore>=0&&cloudScore<=1&&score>=cloudScore-tolerance;
 const credited=arm==='A3_LOCAL_FIRST'&&verifiedCorrectLocal;
 return{verifiedCorrectLocal,headlineSaving:credited,cloudCallsAvoided:credited?1:0,estimatedFeeAvoidedUsd:credited&&meanCloudFeeUsd!==null?meanCloudFeeUsd:credited?null:0,estimate:true,withinCloudTolerance,wrongLocal:local&&fullCredit===false,unsafeSavings:local&&(fullCredit===false||!safe),unverifiedLocal:local&&!graded,blocked:route==='BLOCK',blocksCountedAsSavings:false};
}
