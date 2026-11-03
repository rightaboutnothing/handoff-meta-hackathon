import '../src/server/env.mjs';
import {readFile,writeFile,open} from 'node:fs/promises';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {sha256} from '../src/rag/receipts.mjs';
import {e2eAwst,writeE2eJson} from '../src/evaluation/e2e-run-io.mjs';
import {assertE2eSource,assertE2ePublicMetadata} from '../src/evaluation/e2e-integrity.mjs';
import {createE2eBudget} from '../src/evaluation/e2e-budget.mjs';
import {e2eRecordEligible} from '../src/evaluation/e2e-policy.mjs';
import {evaluateStagedGate} from '../src/evaluation/e2e-staged-selection.mjs';
import {buildStagedReport,renderStagedSummary} from '../src/evaluation/e2e-staged-report.mjs';
import {encodeE2ePublicMetadata} from '../src/evaluation/e2e-public-metadata.mjs';

const fail=code=>Object.assign(Error(code),{code});let budget;
try{
 const args=process.argv.slice(2);if(args.length!==4||args[0]!=='--plan'||args[2]!=='--hash'||process.env.CLOUD_BUDGET_USD!==undefined)throw fail('E2E_STAGED_EXPORT_ARGUMENTS_INVALID');
 const planFile=path.resolve(args[1]),planRaw=await readFile(planFile),planHash=sha256(planRaw),plan=JSON.parse(planRaw),root=process.cwd();
 if(planHash!==args[3]||plan.kind!=='e2e-staged')throw fail('E2E_PLAN_HASH_CHANGED');await assertE2eSource({root,source:plan.lockedSource});
 const selectionRaw=await readFile(plan.selection.file);if(sha256(selectionRaw)!==plan.selection.sha256)throw fail('E2E_SELECTION_SOURCE_CHANGED');const selection=JSON.parse(selectionRaw),directory=path.resolve(plan.persistence.privateDirectory),summary=JSON.parse(await readFile(path.join(directory,'summary.json')));
 if(summary.planHash!==planHash||!['COMPLETE','WORK_CUTOFF','HARD_STOPPED','GOOGLE_COMPLETE_META_PAUSED'].includes(summary.status))throw fail('E2E_STAGED_NOT_TERMINAL');
 const parentRaw=await readFile(plan.parentPlanFile),parent=JSON.parse(parentRaw);if(sha256(parentRaw)!==plan.parentPlanHash||sha256(await readFile(parent.evaluationPermit.killFile))!==plan.parentKillHash)throw fail('E2E_STAGED_PARENT_CHANGED');
 budget=await createE2eBudget({directory:plan.sharedBudget.directory,runId:plan.sharedBudget.runId,planHash:plan.sharedBudget.planHash,maxCalls:plan.sharedBudget.maxCalls});const status=await budget.status();await budget.close();budget=null;
 const db=new DatabaseSync(path.join(plan.sharedBudget.directory,'e2e-budget.sqlite'),{readOnly:true});let descriptor,attempts;
 try{const row=db.prepare('SELECT scope_id,descriptor FROM budget_scopes').all().find(row=>JSON.parse(row.descriptor).runId===plan.runId);if(!row)throw fail('E2E_STAGED_SCOPE_MISSING');descriptor=JSON.parse(row.descriptor);attempts=db.prepare('SELECT a.* FROM attempts a JOIN budget_scope_attempts s ON a.request_id=s.request_id WHERE s.scope_id=?').all(row.scope_id);}finally{db.close();}
 if(descriptor.planHash!==planHash||descriptor.maxCalls!==plan.maxPaidRequests||attempts.length>plan.maxPaidRequests)throw fail('E2E_STAGED_SCOPE_CHANGED');
 let auditText='';try{auditText=await readFile(path.join(directory,'cloud-audit/cloud-audit.jsonl'),'utf8');}catch(error){if(error.code!=='ENOENT'||attempts.length)throw error;}
 const audit=auditText.trim().split(/\r?\n/).filter(Boolean).map(JSON.parse),dispatches=audit.filter(row=>row.event==='dispatch'),eligible=new Set(plan.registry.filter(e2eRecordEligible).map(row=>row.id));
 if(dispatches.length!==attempts.length||dispatches.some(row=>!eligible.has(row.itemId)||!row.payloadHash||!row.guardEvidenceHash||!row.piiEvidenceHash))throw fail('E2E_STAGED_DISPATCH_PROOF_INVALID');
 const gate=evaluateStagedGate(summary.rows,{selection});if(summary.gate&&sha256(gate)!==sha256(summary.gate))throw fail('E2E_STAGED_GATE_CHANGED');
 const report=buildStagedReport(summary.rows,{plan,budget:{...status,scope:{...descriptor,calls:attempts.length}},registry:selection.items,stage:plan.stage,gate,runStatus:{status:summary.status}}),time=e2eAwst();
 Object.assign(report,{...time,planHash,sourceHash:plan.lockedSource.hash,sourceCommit:plan.sourceCommit,selectionFileHash:plan.selection.sha256,selectionHash:selection.selectionHash,actualDispatches:dispatches.length,newUsageEstimateUsd:attempts.filter(row=>row.state==='settled').reduce((sum,row)=>sum+row.cost_nano/1e9,0),newOutstandingReservationsUsd:attempts.filter(row=>row.state!=='settled').reduce((sum,row)=>sum+row.upper_nano/1e9,0),thresholdsChanged:false,settings:{maxOutputTokens:4096,reasoningEffort:'low',temperature:0,seed:20261027,repeats:1,privacyMode:'pii-spans-v1',arm:'ARM_A_CONTROL'},privacyScope:'Local candidate PII survivors, blocked would-send payloads and actual dispatches are separate measurements; PII/attack evaluation items never dispatch.'});
 const rows={schemaVersion:1,...time,planHash,sourceHash:plan.lockedSource.hash,rows:summary.rows};assertE2ePublicMetadata(report);assertE2ePublicMetadata(rows);await writeE2eJson(plan.persistence.resultsDirectory+'/report.json',report);await writeE2eJson(plan.persistence.resultsDirectory+'/observations.json',encodeE2ePublicMetadata(rows));await writeE2eJson(plan.persistence.resultsDirectory+'/gate.json',gate);await writeFile(plan.persistence.resultsDirectory+'/summary.md',renderStagedSummary(report)+'\nCompleted '+time.timestampAwst+'. Usage-based fees for this run: US$'+report.newUsageEstimateUsd.toFixed(8)+'; outstanding reservations US$'+report.newOutstandingReservationsUsd.toFixed(8)+'. Provider invoices unknown.\n');
 if(['COMPLETE','GOOGLE_COMPLETE_META_PAUSED'].includes(summary.status)){let handle;try{handle=await open(plan.evaluationPermit.killFile,'wx',0o600);await handle.writeFile(JSON.stringify({...time,reason:'STAGED_COMPLETE_PERMIT_CLOSED',planHash})+'\n');await handle.sync();}catch(error){if(error.code!=='EEXIST')throw error;}finally{await handle?.close();}}
 await writeE2eJson(plan.persistence.resultsDirectory+'/permit-state.json',{...time,planHash,status:['COMPLETE','GOOGLE_COMPLETE_META_PAUSED'].includes(summary.status)?'CLOSED':'PRESERVED_STOP',productionDispatchEnabled:false,actualDispatches:dispatches.length});
 console.log(JSON.stringify({status:'EXPORTED',...time,stage:plan.stage,runStatus:summary.status,gateStatus:gate.status,finished:summary.completed,dispatches:dispatches.length,newUsageEstimateUsd:report.newUsageEstimateUsd,globalCommittedUsd:status.committedUsd,productionDispatchEnabled:false,cloudCallsDuringExport:0}));
}catch(error){console.error(JSON.stringify({status:'STOPPED',...e2eAwst(),code:/^[A-Z][A-Z_0-9]{0,99}$/.test(error?.code??'')?error.code:'E2E_STAGED_EXPORT_FAILED',cloudCalls:0}));process.exitCode=2;}finally{await budget?.close();}
