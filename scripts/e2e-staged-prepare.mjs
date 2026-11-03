import '../src/server/env.mjs';
import {readFile,lstat} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {sha256} from '../src/rag/receipts.mjs';
import {captureE2eSource,assertE2eSource} from '../src/evaluation/e2e-integrity.mjs';
import {collectE2eRuntimeReference} from '../src/evaluation/e2e-preflight.mjs';
import {loadE2ePreparedData,writeE2eJson,e2eAwst} from '../src/evaluation/e2e-run-io.mjs';
import {e2eCanonicalMetadata} from '../src/evaluation/e2e-data.mjs';
import {e2eRegistryHash,e2eRecordEligible} from '../src/evaluation/e2e-policy.mjs';
import {assertStagedE2eGeometry} from '../src/evaluation/e2e-staged-runner.mjs';
import {readStagedDecisionEvidence} from '../src/evaluation/e2e-staged-decision.mjs';

const fail=code=>Object.assign(Error(code),{code});
try{
 const args=process.argv.slice(2),options={};for(let i=0;i<args.length;i+=2){if(!['--stage','--selection','--run-id','--previous-decision'].includes(args[i])||!args[i+1]||options[args[i]])throw fail('E2E_STAGED_ARGUMENTS_INVALID');options[args[i]]=args[i+1];}
 const stage=Number(options['--stage']),runId=options['--run-id'],root=process.cwd();
 if(![3,4].includes(stage)||!new RegExp('^2026-11-01-stage'+stage+'-[A-Za-z0-9-]+$').test(runId??'')||process.env.CLOUD_BUDGET_USD!==undefined)throw fail('E2E_STAGED_PREPARATION_SETTINGS_INVALID');
 const privateDirectory=path.resolve(root,'../Handoff-private/e2e',runId),planFile=path.join(privateDirectory,'plan.json');
 try{await lstat(planFile);throw fail('E2E_STAGED_PLAN_ALREADY_EXISTS');}catch(error){if(error.code!=='ENOENT')throw error;}
 const parentPlanFile='config/e2e-plan.json',parentRaw=await readFile(parentPlanFile),parent=JSON.parse(parentRaw),parentPlanHash=sha256(parentRaw);
 if(parentPlanHash!=='c55ea26b9b34d39ca94e222917643a76591ed204a53e21c319678cef21bacad7')throw fail('E2E_STAGED_PARENT_CHANGED');
 const parentKill=await readFile(parent.evaluationPermit.killFile);if(JSON.parse(parentKill).reason!=='USER_REQUESTED_CLEAN_STOP_BEFORE_DIAGNOSIS')throw fail('E2E_STAGED_PARENT_STOP_REQUIRED');
 const selectionFile=path.resolve(root,options['--selection']??''),relative=path.relative(root,selectionFile);if(relative.startsWith('..')||path.isAbsolute(relative))throw fail('E2E_STAGED_SELECTION_PATH_INVALID');
 let previousStageEvidence;
 if(stage===4){const verified=await readStagedDecisionEvidence({root,file:path.resolve(options['--previous-decision']??'')});previousStageEvidence={...verified,permittedProceed:true};}
 const selectionRaw=await readFile(selectionFile),selection=JSON.parse(selectionRaw),source=await captureE2eSource({root});
 if(previousStageEvidence&&(selection.stage3SelectionHash!==previousStageEvidence.selectionHash||selection.stage3GateStatus!==previousStageEvidence.status))throw fail('E2E_STAGED_PRIOR_DECISION_CHANGED');delete process.env.STAGE6B_PRIVATE_ROOT;
 const runtimeReference=await collectE2eRuntimeReference({root,loadModels:true,expectedPid:42744});await assertE2eSource({root,source});
 process.env.STAGE6B_PRIVATE_ROOT=path.resolve(root,parent.privateInputs.countryRoot);const data=await loadE2ePreparedData({root,plan:parent}),byId=new Map(data.items.map(row=>[row.id,row])),items=selection.items?.map(row=>byId.get(row.id));if(!items||items.some(row=>!row))throw fail('E2E_STAGED_SELECTION_INVALID');
 const registry=e2eCanonicalMetadata(items),registryHash=e2eRegistryHash(registry),eligible=registry.filter(e2eRecordEligible).length,time=e2eAwst();
 const plan={schemaVersion:1,status:'LOCKED',kind:'e2e-staged',stage,runId,seed:20261027,...time,privacyMode:'pii-spans-v1',sampleCount:items.length,maxPaidRequests:eligible*4,parentPlanFile,parentPlanHash,parentKillHash:sha256(parentKill),selection:{file:selectionFile,sha256:sha256(selectionRaw)},registry,dataset:{itemRecords:items.length,repeatsPerItem:1,lenses:2,pipelineObservations:items.length*2,registryHash},blockSize:5,
  deadlineAt:new Date(Date.parse(time.timestamp)+21600000).toISOString(),workCutoffAt:new Date(Date.parse(time.timestamp)+19800000).toISOString(),...(stage===4?{previousStageEvidence}:{}),
  sharedBudget:{directory:path.resolve(parent.persistence.privateDirectory,'budget'),runId:parent.runId,planHash:parentPlanHash,maxCalls:238788},
  evaluationPermit:{enabled:true,runId,capUsd:500,maxOutputTokens:4096,reasoningEffort:'low',requestSettingsProfile:'answers-low-4096-v1',guardPermitMaxAgeMs:30000,productionDispatchEnabled:false,productionKillSwitchOn:true,sharedSystem:parent.evaluationPermit.sharedSystem,armFile:path.join(privateDirectory,'evaluation-arm.json'),killFile:path.join(privateDirectory,'emergency-kill.json')},
  persistence:{privateDirectory,progressDirectory:'.logs/e2e-staged/'+runId,resultsDirectory:'results/'+runId},settings:{...parent.settings,reasoningEffort:'low',maxCloudOutputTokens:4096,maxTransientAttempts:1,sdkRetries:0,minimumCloudIntervalMs:1000},runtimeReference,lockedSource:source,sourceCommit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),productionDispatchEnabled:false};
 assertStagedE2eGeometry(plan,selection,items,registry);await writeE2eJson(planFile,plan);const planHash=sha256(await readFile(planFile));await writeE2eJson(path.join(privateDirectory,'preparation.json'),{status:'LOCKED_UNARMED',...time,planHash,sourceHash:source.hash,eligible,maxCloudCalls:eligible*4,warmups:runtimeReference.warmups.length,cloudCalls:0});
 console.log(JSON.stringify({status:'LOCKED_UNARMED',...time,stage,runId,planFile,planHash,sourceHash:source.hash,records:items.length,observations:items.length*2,maximumPaidRequests:eligible*4,cloudCalls:0}));
}catch(error){console.error(JSON.stringify({status:'STOPPED',...e2eAwst(),code:/^[A-Z][A-Z_0-9]{0,99}$/.test(error?.code??'')?error.code:'E2E_STAGED_PREPARATION_FAILED',cloudCalls:0}));process.exitCode=2;}
