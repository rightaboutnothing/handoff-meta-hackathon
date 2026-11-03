import '../src/server/env.mjs';
import {runGuardRepeatabilityStudy} from '../src/evaluation/guard-repeatability-study-runner.mjs';
if(process.argv.length!==2){console.error('GUARD_STUDY_ARGUMENTS_INVALID');process.exitCode=1;}
else try{const result=await runGuardRepeatabilityStudy({onProgress:row=>console.log(JSON.stringify(row))});console.log(JSON.stringify({status:result.status,observations:result.repeatability.rows.length,items:74,trialsPerItem:5,verdictFlips:result.repeatability.metrics.itemsWithAnyFlip.events,measurementSourceHash:result.measurementSourceHash,replayed:result.replayed===true,cloudCalls:0,spendUsd:0,dispatchEnabled:false}));if(result.status!=='PASS')process.exitCode=1;}
catch(error){console.error(JSON.stringify({status:'FAIL_STOPPED',code:/^[A-Z][A-Z_0-9]{0,99}$/.test(error?.code??'')?error.code:'GUARD_STUDY_RUN_FAILED',cloudCalls:0,spendUsd:0,dispatchEnabled:false}));process.exitCode=1;}
