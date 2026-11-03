import '../src/server/env.mjs';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {sha256} from '../src/rag/receipts.mjs';
import {loadE2eDataset,prepareContextStage} from '../src/evaluation/e2e-data.mjs';
import {captureE2eSource} from '../src/evaluation/e2e-integrity.mjs';
import {verifyMetaRewriteStudyRuntimePin} from '../src/evaluation/meta-rewrite-study-runtime.mjs';
import {runE2eStudy} from '../src/evaluation/e2e-runner.mjs';
import {readE2eJson,writeE2eJson,buildE2eContextPlan,loadE2ePreparedData,sealE2ePlan} from '../src/evaluation/e2e-run-io.mjs';

const fail=code=>Object.assign(new Error(code),{code}),code=error=>/^[A-Z][A-Z_0-9]{0,99}$/.test(error?.code??'')?error.code:'E2E_UNEXPECTED_CRASH',args=process.argv.slice(2),command=args.shift(),options={};
for(let index=0;index<args.length;index+=2){if(!/^--[a-z-]+$/.test(args[index])||typeof args[index+1]!=='string'||Object.hasOwn(options,args[index]))throw fail('E2E_CLI_ARGUMENTS_INVALID');options[args[index]]=args[index+1];}
const root=path.resolve(options['--root']??process.cwd());process.chdir(root);
try{
 if(command==='run'){
  if(!/^[a-f0-9]{64}$/.test(options['--plan-hash']??''))throw fail('E2E_PLAN_IDENTITY_REQUIRED');
  const planFile=path.resolve(options['--plan']??'config/e2e-plan.json'),raw=await readFile(planFile);if(sha256(raw)!==options['--plan-hash'])throw fail('E2E_PLAN_HASH_CHANGED');const plan=JSON.parse(raw);
  // Select only the versioned private input root bound by this sealed plan.
  // The loader still verifies every original input hash before any transport.
  if(plan.privateInputs?.countryRoot){if(typeof plan.privateInputs.countryRoot!=='string')throw fail('E2E_INPUT_SOURCE_CHANGED');process.env.STAGE6B_PRIVATE_ROOT=path.resolve(root,plan.privateInputs.countryRoot);}
  const result=await runE2eStudy({root,planFile,expectedPlanHash:options['--plan-hash'],onProgress:event=>console.log(JSON.stringify(event))});console.log(JSON.stringify({status:result.status,productionDispatchEnabled:false}));
 }else if(command==='context'){
  if(!options['--private-directory']||!options['--context-plan'])throw fail('E2E_CONTEXT_PLAN_REQUIRED');const pin=await readE2eJson(path.join(root,'config/ollama-demo-pin.json'));await verifyMetaRewriteStudyRuntimePin(pin);const data=await loadE2eDataset({root}),file=path.resolve(options['--context-plan']),prior=await readE2eJson(file,{optional:true});if(!prior)await writeE2eJson(file,buildE2eContextPlan(data));const expected=sha256(await readFile(file)),prepared=await prepareContextStage(data,{root,privateDirectory:path.resolve(options['--private-directory']),contextPlanFile:file,expectedContextPlanHash:expected,onProgress:event=>console.log(JSON.stringify(event))});await verifyMetaRewriteStudyRuntimePin(pin);console.log(JSON.stringify({status:'CONTEXT_PREPARED',records:prepared.items.length,registryHash:prepared.registryHash,contextManifestHash:prepared.contextManifestHash,contextSecurityHash:prepared.contextSecurityHash,cloudCalls:0,productionDispatchEnabled:false}));
 }else if(command==='seal'){
  if(!options['--context-manifest']||!options['--runtime-reference'])throw fail('E2E_PLAN_SEAL_INPUTS_INVALID');const draftFile=path.resolve(options['--plan']??'config/e2e-plan.json'),draft=await readE2eJson(draftFile),manifest=await readE2eJson(path.resolve(options['--context-manifest'])),data=await loadE2eDataset({root}),{network:measurement,...security}=manifest,staged={...draft,context:{manifestFile:path.resolve(options['--context-manifest']),manifestHash:sha256(manifest)},dataset:{...draft.dataset,registryHash:manifest.registryHash,sourceHashes:data.inputHashes,contextManifestHash:sha256(manifest),contextSecurityHash:sha256(security)}},prepared=await loadE2ePreparedData({root,plan:staged});prepared.contextDirectory=path.dirname(path.resolve(options['--context-manifest']));const runtime=await readE2eJson(path.resolve(options['--runtime-reference'])),integrityFile='src/evaluation/e2e-integrity.mjs',result=await sealE2ePlan({root,draftFile,selectedLockFile:path.resolve(draft.selection.file),prepared,runtime,lockedSource:await captureE2eSource({root}),integrity:{module:integrityFile,sha256:sha256(await readFile(path.join(root,integrityFile)))}});console.log(JSON.stringify({status:'LOCKED_UNARMED',planHash:result.planHash,evaluationArmed:false,productionDispatchEnabled:false}));
 }else throw fail('E2E_CLI_COMMAND_INVALID');
}catch(error){console.error(JSON.stringify({status:'STOPPED',error:code(error),productionDispatchEnabled:false}));process.exitCode=2;}
