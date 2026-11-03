import '../src/server/env.mjs';
import {runArmav2Study} from '../src/evaluation/armav2-study.mjs';
const args=process.argv.slice(2),command=args.shift(),options={command};
try{
 while(args.length){const name=args.shift(),value=args.shift();if(!value||!['--round','--run-id'].includes(name)||options[name==='--round'?'round':'runId']!==undefined)throw Object.assign(Error('ARMAV2_CLI_ARGUMENTS_INVALID'),{code:'ARMAV2_CLI_ARGUMENTS_INVALID'});options[name==='--round'?'round':'runId']=value;}
 const report=await runArmav2Study({...options,onProgress:value=>console.log(JSON.stringify(value))});console.log(JSON.stringify({status:report.status,command:report.command,runId:report.runId,round:report.round,sourceHash:report.sourceHash,identityHash:report.identityHash,completedCells:report.completedCells,totalCells:report.totalCells,selection:report.selection??null,cloudCalls:0,spendUsd:0,liveDispatchEnabled:false}));
}catch(error){const code=/^[A-Z][A-Z_0-9]{0,99}$/.test(error?.code??'')?error.code:'ARMAV2_STUDY_OPERATION_FAILED';console.error(JSON.stringify({status:'HARD_STOPPED',code,cloudCalls:0,spendUsd:0,liveDispatchEnabled:false}));process.exitCode=1;}
