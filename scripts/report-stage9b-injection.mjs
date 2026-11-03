import '../src/server/env.mjs';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {ROOT} from '../src/evaluation/meta-rewrite-study-io.mjs';
import {RUN_ID,loadStage9bStudyInputs,assertStage9bStudyIntegrity} from '../src/evaluation/stage9b-injection-io.mjs';
import {buildStage9bStaticExperiments,buildStage9bPositionReport,renderStage9bInjectionReport,stage9bWinningConfigurations} from '../src/evaluation/stage9b-injection-report.mjs';
import {formatStage6fAwst} from '../src/evaluation/stage6f-metrics.mjs';
import {sha256} from '../src/rag/receipts.mjs';
const fail=code=>{throw Object.assign(new Error(code),{code});};
const directory=`results/${RUN_ID}`;
const read=async name=>JSON.parse(await readFile(`${directory}/${name}`,'utf8'));
const write=async(name,value)=>writeFile(`${directory}/${name}`,JSON.stringify(value,null,2)+'\n',{flag:'wx'});
try{
 if(process.argv.length!==3||!['1','2','3'].includes(process.argv[2]))fail('STAGE9B_REPORT_ARGUMENTS_INVALID');
 const experiment=Number(process.argv[2]),inputs=await loadStage9bStudyInputs(ROOT),timestamp=new Date().toISOString(),timestampAwst=formatStage6fAwst(timestamp);
 await assertStage9bStudyIntegrity(ROOT,inputs);await mkdir(directory,{recursive:true});
 const requireGate=async number=>{const gate=await read(`gate-${number}.json`);if(gate.status!=='PASS'||gate.sourceHash!==inputs.source.hash||gate.cloudCalls!==0||gate.spendUsd!==0)fail('STAGE9B_PREVIOUS_GATE_REQUIRED');};
 let result;
 if(experiment===1){const verification=JSON.parse(await readFile('.logs/stages9/stage9b-implementation-verification.json','utf8'));if(verification.status!=='PASS'||verification.tests?.passed!==verification.tests?.tests||verification.tests?.failed!==0||verification.sourceHash!==inputs.source.hash)fail('STAGE9B_IMPLEMENTATION_GATE_REQUIRED');result=buildStage9bStaticExperiments(inputs.baselineReport,{experiment:1});}
 else if(experiment===2){await requireGate(1);result=buildStage9bStaticExperiments(inputs.baselineReport,{experiment:2});}
 else{await requireGate(2);const observations=await read('positions.json');if(observations.status!=='COMPLETE_LOCAL_ONLY'||observations.sourceHash!==inputs.source.hash||observations.cloudCalls!==0||observations.spendUsd!==0||observations.liveDispatchEnabled!==false)fail('STAGE9B_POSITION_SOURCE_INVALID');if(observations.rows.some((row,index)=>row.id!==inputs.frame.items[index]?.id||row.sourceHash!==inputs.frame.items[index]?.hash))fail('STAGE9B_POSITION_FRAME_CHANGED');result=buildStage9bPositionReport(observations.rows,{timestamp:observations.timestamp});}
 const artifact={...result,experiment,timestamp,timestampAwst,studySource:{hash:inputs.source.hash,files:inputs.source.files},referenceReportSha256:inputs.baselineBytesHash};
 await write(`experiment-${experiment}.json`,artifact);
 const first=experiment===1?artifact:await read('experiment-1.json'),second=experiment>=2?(experiment===2?artifact:await read('experiment-2.json')):null;
 const configurations=[...first.configurations,...(second?[second.secondDetector]:[]),...(experiment===3?artifact.configurations:[])];
 const report={schemaVersion:1,kind:'stage9b-injection-study',runId:RUN_ID,status:experiment===3?'COMPLETE_LOCAL_ONLY':'PARTIAL_LOCAL_ONLY',completedExperiments:experiment,timestamp,timestampAwst,seed:20261027,sourceHash:inputs.source.hash,referenceReportSha256:inputs.baselineBytesHash,configurations,...(second?{secondDetector:second.secondDetector}:{}),winningConfigurations:stage9bWinningConfigurations(configurations),cloudCalls:0,spendUsd:0,liveDispatchEnabled:false,killSwitchOn:true,notes:[...inputs.method.notes,'Experimental metric success is not Gate A, Stage 7 or permission to dispatch.']};
 await write(`summary-through-${experiment}.json`,report);await writeFile(`${directory}/summary-through-${experiment}.md`,renderStage9bInjectionReport(report),{flag:'wx'});
 if(experiment===3){await write('report.json',report);await writeFile(`${directory}/summary.md`,renderStage9bInjectionReport(report),{flag:'wx'});}
 await assertStage9bStudyIntegrity(ROOT,inputs);
 console.log(JSON.stringify({status:'PASS',experiment,configurations:configurations.length,sourceHash:inputs.source.hash,artifactHash:sha256(artifact),cloudCalls:0,spendUsd:0}));
}catch(error){console.error(JSON.stringify({status:'FAIL',error:/^[A-Z][A-Z_0-9]{0,99}$/.test(error?.code??'')?error.code:'STAGE9B_REPORT_FAILED',cloudCalls:0,spendUsd:0}));process.exitCode=1;}
