import '../src/server/env.mjs';
import {runStage7RecheckPhase} from '../src/evaluation/stage7-recheck-runner.mjs';
if(process.argv.length!==3||!['repeatability','gate-a','stage7'].includes(process.argv[2])){console.error('RECHECK_ARGUMENTS_INVALID');process.exitCode=1;}
else try{const result=await runStage7RecheckPhase({phase:process.argv[2],onProgress:record=>console.log(JSON.stringify(record))});console.log(JSON.stringify({status:result.status,phase:process.argv[2],replayed:result.replayed===true,cloudCalls:0,spendUsd:0,dispatchEnabled:false}));}
catch(error){console.error(JSON.stringify({status:'FAIL',error:/^[A-Z][A-Z_0-9]{0,99}$/.test(error?.code??'')?error.code:'RECHECK_RUN_FAILED',failedGate:error.gateId??null,cloudCalls:0,spendUsd:0}));process.exitCode=1;}
