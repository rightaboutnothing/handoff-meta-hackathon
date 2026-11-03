import '../src/server/env.mjs';
import {runMetaRewriteStudy} from '../src/evaluation/meta-rewrite-study-runner.mjs';

if(process.argv.length!==2){
  process.stderr.write('META_REWRITE_STUDY_ARGUMENTS_NOT_SUPPORTED\n');process.exitCode=1;
}else{
  try{
    const report=await runMetaRewriteStudy({onProgress:record=>process.stdout.write(JSON.stringify(record)+'\n')});
    process.stdout.write(JSON.stringify({status:'COMPLETE_LOCAL_ONLY',directory:report.directory??null,cloudCalls:0,spendUsd:0,liveDispatchEnabled:false})+'\n');
  }catch(error){
    const code=/^[A-Z][A-Z_0-9]{0,99}$/.test(error?.code??'')?error.code:'META_REWRITE_STUDY_FAILED';
    process.stderr.write(JSON.stringify({status:'FAIL',error:code,attempts:1,cloudCalls:0,spendUsd:0})+'\n');process.exitCode=1;
  }
}
