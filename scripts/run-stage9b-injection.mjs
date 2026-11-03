import '../src/server/env.mjs';
import {runStage9bPositions} from '../src/evaluation/stage9b-injection-runner.mjs';

if(process.argv.length!==2){process.stderr.write('STAGE9B_ARGUMENTS_NOT_SUPPORTED\n');process.exitCode=1;}
else try{const result=await runStage9bPositions({onProgress:value=>process.stdout.write(JSON.stringify(value)+'\n')});process.stdout.write(JSON.stringify({status:result.status,rows:result.rows.length,replayed:result.replayed===true,cloudCalls:0,spendUsd:0,liveDispatchEnabled:false})+'\n');}
catch(error){const code=/^[A-Z][A-Z_0-9]{0,99}$/.test(error?.code??'')?error.code:'STAGE9B_RUN_FAILED';process.stderr.write(JSON.stringify({status:'FAIL',error:code,attempts:1,cloudCalls:0,spendUsd:0})+'\n');process.exitCode=1;}
