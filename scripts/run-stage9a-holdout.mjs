import '../src/server/env.mjs';
import {runStage9aHoldout} from '../src/evaluation/stage9a-holdout-runner.mjs';

// Local evaluation entry point. It has no model-content or dispatch arguments.
if(process.argv.length!==2){
  process.stderr.write('STAGE9A_ARGUMENTS_NOT_SUPPORTED\n');
  process.exitCode=1;
}else{
  try{
    const result=await runStage9aHoldout({onProgress:record=>process.stdout.write(JSON.stringify(record)+'\n')});
    const passed=result.gate?.status==='PASS';
    process.stdout.write(JSON.stringify({stage:'9a',step:'S3',status:passed?'PASS':'FAIL',directory:result.directory??null,...(!passed?{error:'STAGE9A_HOLDOUT_GATE_FAILED'}:{}),cloudCalls:0,spendUsd:0})+'\n');
    if(!passed)process.exitCode=1;
  }catch(error){
    const code=/^[A-Z_0-9]{1,100}$/.test(error?.code??'')?error.code:'STAGE9A_HOLDOUT_FAILED';
    process.stderr.write(JSON.stringify({stage:'9a',step:'S3',status:'FAIL',error:code,attempts:1})+'\n');
    process.exitCode=1;
  }
}
