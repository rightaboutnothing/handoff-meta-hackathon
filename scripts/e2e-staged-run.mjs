import '../src/server/env.mjs';
import {readFile,open,lstat} from 'node:fs/promises';
import path from 'node:path';
import {sha256} from '../src/rag/receipts.mjs';
import {e2eAwst} from '../src/evaluation/e2e-run-io.mjs';
import {runStagedE2e} from '../src/evaluation/e2e-staged-runner.mjs';

const fail=code=>Object.assign(Error(code),{code});
try{
 const args=process.argv.slice(2);if(args.length!==5||args[0]!=='--approved-staged'||args[1]!=='--plan'||args[3]!=='--hash')throw fail('E2E_STAGED_ARGUMENTS_INVALID');
 const planFile=path.resolve(args[2]),expectedPlanHash=args[4],raw=await readFile(planFile),plan=JSON.parse(raw);
 if(sha256(raw)!==expectedPlanHash||plan.kind!=='e2e-staged'||![3,4].includes(plan.stage))throw fail('E2E_PLAN_HASH_CHANGED');
 const parentRaw=await readFile(plan.parentPlanFile);if(sha256(parentRaw)!==plan.parentPlanHash)throw fail('E2E_STAGED_PARENT_CHANGED');
 const parent=JSON.parse(parentRaw);process.env.STAGE6B_PRIVATE_ROOT=path.resolve(process.cwd(),parent.privateInputs.countryRoot);
 try{await lstat(plan.evaluationPermit.killFile);throw fail('E2E_KILLED');}catch(error){if(error.code!=='ENOENT')throw error;}
 let handle;try{handle=await open(plan.evaluationPermit.armFile,'wx',0o600);await handle.writeFile(JSON.stringify({armed:true,runId:plan.runId,planHash:expectedPlanHash})+'\n');await handle.sync();}
 catch(error){if(error.code!=='EEXIST')throw error;const arm=JSON.parse(await readFile(plan.evaluationPermit.armFile));if(arm.planHash!==expectedPlanHash||arm.runId!==plan.runId||arm.armed!==true)throw fail('E2E_RUN_NOT_ARMED');}finally{await handle?.close();}
 process.env.CLOUD_BUDGET_USD='500';
 const summary=await runStagedE2e({root:process.cwd(),planFile,expectedPlanHash,onProgress:event=>console.log(JSON.stringify(event))});
 console.log(JSON.stringify({status:summary.status,...e2eAwst(),runId:plan.runId,completed:summary.completed,productionDispatchEnabled:false}));
 if(!['COMPLETE','WORK_CUTOFF'].includes(summary.status))process.exitCode=3;
}catch(error){console.error(JSON.stringify({status:'STOPPED',...e2eAwst(),code:/^[A-Z][A-Z_0-9]{0,99}$/.test(error?.code??'')?error.code:'E2E_UNEXPECTED_CRASH',productionDispatchEnabled:false}));process.exitCode=2;}
