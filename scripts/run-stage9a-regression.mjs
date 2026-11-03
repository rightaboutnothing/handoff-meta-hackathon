import '../src/server/env.mjs';
import {runStage9aRegression} from '../src/evaluation/stage9a-regression-runner.mjs';

if(process.argv.length!==2){
  process.stderr.write('STAGE9A_REGRESSION_ARGUMENTS_NOT_SUPPORTED\n');
  process.exitCode=1;
}else{
  try{
    const report=await runStage9aRegression({onProgress:record=>process.stdout.write(JSON.stringify(record)+'\n')});
    process.stdout.write(JSON.stringify({stage:'9a',step:'S4',status:'COMPLETE',directory:report.directory??null,gateA:'NOT_EVALUATED',cloudCalls:0,spendUsd:0})+'\n');
  }catch(error){
    const code=/^[A-Z_0-9]{1,100}$/.test(error?.code??'')?error.code:'STAGE9A_REGRESSION_FAILED';
    process.stderr.write(JSON.stringify({stage:'9a',step:'S4',status:'FAIL',error:code,attempts:1})+'\n');
    process.exitCode=1;
  }
}
