import {completeIntentDevelopment} from '../src/evaluation/intent-development-completion.mjs';
try{
 const report=await completeIntentDevelopment({privateDirectory:process.argv[2],onProgress:row=>console.log(JSON.stringify({itemId:row.itemId,variant:row.variant,outcomeClass:row.outcomeClass,pass:row.pass,pathPassed:row.pathPassed}))});
 console.log(JSON.stringify({status:report.status,observations:report.observations,safety:report.safety,summary:report.summary,repairHash:report.repairHash,developmentSourceHash:report.developmentSourceHash,privateDirectory:report.privateDirectory,cloudCalls:0,spendUsd:0}));
}catch(caught){console.error(JSON.stringify({code:caught.code??'INTENT_COMPLETION_FAILED',privateDirectory:caught.privateDirectory}));process.exitCode=1;}
