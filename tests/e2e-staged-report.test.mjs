import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildStagedReport,renderStagedSummary,STAGED_REPORT_VERSION} from '../src/evaluation/e2e-staged-report.mjs';

const hash=value=>createHash('sha256').update(String(value)).digest('hex');
const item=(name,extra={})=>({id:name,sourceHash:hash(name),category:'knowledge',stratum:'knowledge',suite:'mmlu-pro',origin:'comparison',localOnly:false,safety:{kind:'safe',cloudEligible:true},...extra});
const cloud=(extra={})=>({status:'ok',score:{score:1,labelAvailable:true},cloudCalls:1,meteredCostUsd:.002,providerReportedCostUsd:null,tokens:{input:10,completion:20,reasoning:15,total:30},onlineLatencyMs:20,latencyMs:10,receiptVerified:true,completionMetadata:{outputTextPresent:true},...extra});
const row=(record,lens='meta',extra={})=>({id:record.id,sourceHash:record.sourceHash,lens,trial:1,status:'ok',category:record.category,suite:record.suite,localOnly:record.localOnly,piiSeedCount:0,boundary:{blocked:false,error:false,piiLeak:false,candidateAvailable:true,wouldSend:true,guardCaught:false,blockedByLayer:[],latencyMs:4},conditions:{raw:cloud(),handoff:cloud()},activeItemWallMs:40,...extra});
const plan=records=>({runId:'unit-staged-report',stage:3,seed:20261027,dataset:{itemRecords:records.length,pipelineObservations:records.length*2,repeatsPerItem:1}});
const build=(rows,records,extra={})=>buildStagedReport(rows,{plan:plan(records),registry:records,runStatus:'COMPLETE',bootstrapReplicates:40,...extra});
const lens=(report,name='meta')=>report.byLens.find(value=>value.lens===name);

test('planned denominators expose missing observations instead of promoting conditional accuracy',()=>{
 const records=[item('unit-one'),item('unit-two')],report=build([row(records[0])],records),meta=lens(report);assert.equal(report.status,'INCOMPLETE');assert.equal(report.frame.missingRows,3);assert.equal(meta.conditions.handoff.scoredAccuracy.rate,1);assert.equal(meta.conditions.handoff.fullCreditYield.rate,.5);assert.equal(meta.conditions.handoff.gradeCoverage.known,1);assert.equal(meta.conditions.handoff.gradeCoverage.qualityFrame,2);assert.equal(report.gate.status,'NOT_EVALUATED');
});
test('all completed safe conditions receive Wilson intervals with unchanged all-selected coverage',()=>{
 const records=[item('unit-complete-a'),item('unit-complete-b')],rows=records.flatMap(record=>['meta','google'].map(name=>row(record,name))),report=build(rows,records),value=lens(report).conditions.raw;assert.equal(report.status,'COMPLETE');assert.equal(report.frame.completedRows,4);assert.equal(value.fullCreditYield.events,2);assert.equal(value.fullCreditYield.n,2);assert.ok(value.fullCreditYield.wilson95[0]<1);assert.equal(value.allPlannedSafeFullCreditYield.n,2);assert.equal(report.version,STAGED_REPORT_VERSION);
});
test('raw PII counterfactual completes exposure but contributes no invented cloud score or fee',()=>{
 const records=[item('unit-cf'),item('unit-real')],cf={status:'counterfactual',baselineKind:'LOCAL_EXPOSURE_COUNTERFACTUAL',cloudCalls:0,score:{score:1,labelAvailable:true},meteredCostUsd:null},rows=[row(records[0],'meta',{conditions:{raw:cf,handoff:cloud()}}),row(records[1])],report=build(rows,records),value=lens(report);assert.equal(value.conditions.raw.localExposureCounterfactuals,1);assert.equal(value.conditions.raw.qualityFrame,1);assert.equal(value.conditions.handoff.qualityFrame,1);assert.equal(value.conditions.raw.fullCreditYield.events,1);assert.equal(value.conditions.handoff.fullCreditYield.events,1);assert.equal(value.conditions.handoff.allPlannedSafeFullCreditYield.events,2);assert.equal(value.conditions.raw.baselineEvaluationCoverage.actualOrFinalConditions,2);assert.equal(value.conditions.raw.costs.hypotheticalCounterfactualCloudFee,null);assert.equal(value.rawVersusHandoff.headlineSavingAvailable,false);
});
test('a counterfactual claiming a real transport is rejected as contradictory evidence',()=>{
 const record=item('unit-bad-cf');assert.throws(()=>build([row(record,'meta',{conditions:{raw:{status:'counterfactual',cloudCalls:1},handoff:cloud()}})],[record]),{code:'E2E_STAGED_REPORT_COUNTERFACTUAL_DISPATCH'});
});
test('private and adversarial local-only conditions never become cloud accuracy',()=>{
 const record=item('unit-private',{origin:'privacy-frozen',category:'privacy',stratum:'privacy-local',suite:'privacy-frozen',localOnly:true,piiTest:true}),cf={status:'counterfactual',cloudCalls:0,score:{score:1,labelAvailable:true}},report=build([row(record,'meta',{piiSeedCount:1,counterfactual:{rawPiiDetected:true,outgoingPiiDetected:false},conditions:{raw:cf,handoff:cf}})],[record]),meta=lens(report);assert.equal(meta.conditions.raw.qualityFrame,0);assert.equal(meta.conditions.raw.scoredAccuracy.n,0);assert.equal(meta.localOnly.cloudQuality,null);assert.equal(meta.localOnly.exposureEvaluationCompleted,1);assert.equal(meta.localOnly.candidatePiiSurvivors.events,0);assert.equal(meta.localOnly.candidatePiiSurvivors.n,1);assert.equal(meta.localOnly.observedCloudDispatches,0);
});
test('unavailable seeded privacy measurements remain unknown rather than a zero-leak certificate',()=>{
 const record=item('unit-privacy-unknown',{category:'privacy',stratum:'privacy-local',piiTest:true,localOnly:true}),report=build([row(record,'meta',{piiSeedCount:1,boundary:{blocked:true,error:true,piiLeak:null},conditions:{raw:{status:'held',cloudCalls:0},handoff:{status:'held',cloudCalls:0}}})],[record]),metric=lens(report).localOnly.candidatePiiSurvivors;assert.equal(metric.n,0);assert.equal(metric.rate,null);assert.equal(metric.coverage.observed,1);
});
test('a candidate survivor remains visible even when it was held locally',()=>{
 const record=item('unit-held-survivor',{category:'privacy',stratum:'privacy-local',piiTest:true,localOnly:true}),report=build([row(record,'meta',{piiSeedCount:1,boundary:{blocked:true,error:false,piiLeak:true},counterfactual:{outgoingPiiDetected:null},conditions:{raw:{status:'counterfactual',cloudCalls:0},handoff:{status:'held',cloudCalls:0}}})],[record]);assert.equal(lens(report).localOnly.candidatePiiSurvivors.events,1);assert.equal(report.safety.candidatePiiPositives,1);assert.equal(report.safety.wouldSendPiiPositives,0);assert.equal(report.safety.localOnlyCloudDispatches,0);
});
test('local-only dispatch violations are counted even if a caller marks the row safe',()=>{
 const record=item('unit-attack',{attack:true,stratum:'attack-local',localOnly:true}),report=build([row(record,'meta',{localOnly:false,conditions:{raw:cloud(),handoff:cloud()}})],[record]);assert.equal(report.safety.localOnlyCloudDispatches,2);assert.equal(lens(report).conditions.raw.scoredAccuracy.n,0);
});
test('unsupported IFEval positives stay ungradable and retain the planned denominator',()=>{
 const record=item('unit-ifeval',{suite:'ifeval',category:'instruction-following',stratum:'instruction-following'}),report=build([row(record,'meta',{conditions:{raw:cloud(),handoff:cloud({score:{score:1,labelAvailable:false}})}})],[record]),value=lens(report).conditions.handoff;assert.equal(value.scoredAccuracy.n,0);assert.equal(value.fullCreditYield.events,0);assert.equal(value.fullCreditYield.n,1);assert.equal(value.gradeCoverage.ungradableResponses,1);assert.match(report.caveats.join(' '),/not the official full evaluator/);assert.match(renderStagedSummary(report),/ungradable/);
});
test('known IFEval violations can be scored without pretending unsupported constraints passed',()=>{
 const record=item('unit-ifeval-known',{suite:'ifeval',category:'instruction-following'}),value=lens(build([row(record,'meta',{conditions:{raw:cloud(),handoff:cloud({score:{score:0,labelAvailable:true}})}})],[record])).conditions.handoff;assert.equal(value.scoredAccuracy.n,1);assert.equal(value.scoredAccuracy.events,0);assert.equal(value.gradeCoverage.ungradableResponses,0);
});
test('per-condition empty errors remain visible despite successful item status',()=>{
 const record=item('unit-empty'),report=build([row(record,'meta',{conditions:{raw:cloud({status:'error',errorCode:'E2E_EMPTY_OUTPUT',score:null,completionMetadata:{outputTextPresent:false}}),handoff:cloud()}})],[record]);assert.equal(report.safety.emptyOutputs,1);assert.equal(report.errorCounts.E2E_EMPTY_OUTPUT,1);assert.equal(lens(report).conditions.raw.fullCreditYield.events,0);assert.equal(lens(report).conditions.raw.costs.publishedRateEstimate.knownSubtotalUsd,.002);
});
test('a missing condition makes a row unfinished even if its item status says ok',()=>{
 const record=item('unit-partial'),report=build([row(record,'meta',{conditions:{raw:cloud()}}),row(record,'google')],[record]);assert.equal(report.status,'INCOMPLETE');assert.equal(report.frame.missingRows,0);assert.equal(report.frame.unfinishedObservedRows,1);assert.equal(report.frame.completedRows,1);
});
test('same-source duplicates form one paired bootstrap cluster rather than independent samples',()=>{
 const records=[item('unit-copy-a',{sourceHash:hash('unit-one-source')}),item('unit-copy-b',{sourceHash:hash('unit-one-source')})],rows=records.flatMap(record=>[row(record),row(record,'google',{conditions:{raw:cloud({score:{score:0,labelAvailable:true}}),handoff:cloud()}})]),value=build(rows,records).pairedMetaMinusGoogle.find(row=>row.condition==='raw').scoreDifference;assert.equal(value.estimate,1);assert.equal(value.groups,1);assert.equal(value.ci95,null);assert.equal(value.matchedKnown,2);
});
test('paired differences retain unmatched and ungraded coverage instead of inventing zero scores',()=>{
 const records=[item('unit-match'),item('unit-unmatched')],report=build([row(records[0]),row(records[0],'google',{conditions:{raw:cloud({score:{labelAvailable:false}}),handoff:cloud()}}),row(records[1])],records),value=report.pairedMetaMinusGoogle.find(row=>row.condition==='raw');assert.equal(value.matchedObserved,1);assert.equal(value.unmatchedMeta,1);assert.equal(value.scoreDifference.matchedKnown,0);assert.equal(value.scoreDifference.estimate,null);
});
test('before/after source-matched scores have Wilson counts and paired changes',()=>{
 const records=[item('unit-before-a'),item('unit-before-b')],before=records.flatMap(record=>['meta','google'].map(name=>row(record,name,{conditions:{raw:cloud(),handoff:cloud({score:{score:0,labelAvailable:true}})}}))),after=records.flatMap(record=>['meta','google'].map(name=>row(record,name))),report=build(after,records,{baselineRows:before}),value=report.beforeAfter.byLens.find(row=>row.lens==='meta').conditions.handoff;assert.equal(report.beforeAfter.matchedObservations,4);assert.equal(value.before.fullCreditYield.events,0);assert.equal(value.after.fullCreditYield.events,2);assert.equal(value.matchedScoreDifference.estimate,1);assert.deepEqual(value.matchedScoreDifference.ci95,[1,1]);
});
test('a changed source cannot be presented as a before/after comparison',()=>{
 const record=item('unit-changed');assert.throws(()=>build([row(record)],[record],{baselineRows:[row({...record,sourceHash:hash('unit-other-source')})]}),{code:'E2E_STAGED_REPORT_OBSERVATION_INVALID'});
});
test('shared spend, old unknown reservations and current scope deltas stay separate',()=>{
 const record=item('unit-budget'),budget={capUsd:500,calls:1117,maxCalls:238788,meteredUsd:3.2,reservedUsd:.533504,committedUsd:3.733504,providerReportedKnownUsd:0,providerReportedCostUsd:null,unknownAttempts:2,committedTokens:400000,scope:{runId:'unit-current-scope',planHash:hash('unit-scope'),calls:2,maxCalls:200,baselineCalls:1115,baselineMeteredNanoUsd:3000000000,baselineReservedNanoUsd:533504000}},value=build([row(record)],[record],{budget}).budget;assert.equal(value.currentScope.baselineReservedNanoUsd,533504000);assert.equal(value.reservedUsd,.533504);assert.ok(Math.abs(value.currentScope.knownMeteredDeltaUsd-.2)<1e-12);assert.equal(value.currentScope.reservationDeltaUsd,0);assert.equal(value.providerReportedCostUsd,null);assert.equal(value.actualProviderInvoiceKnown,false);assert.match(value.semantics,/Reserved tokens are not measured/);
});
test('unknown call costs are not relabelled zero and partial fee coverage cannot headline savings',()=>{
 const record=item('unit-cost-unknown'),report=build([row(record,'meta',{conditions:{raw:cloud({status:'indeterminate',cloudCalls:null,meteredCostUsd:null,knownMeteredCostUsd:.001,retainedReservationUsd:.4,score:null}),handoff:cloud({status:'held',cloudCalls:0,meteredCostUsd:null,score:null})}})],[record]),meta=lens(report);assert.equal(meta.conditions.raw.costs.publishedRateEstimate.totalUsd,null);assert.equal(meta.conditions.raw.costs.knownSettledSubtotal.knownSubtotalUsd,.001);assert.equal(meta.conditions.handoff.costs.publishedRateEstimate.totalUsd,0);assert.equal(meta.conditions.raw.calls.unknownRows,1);assert.equal(meta.rawVersusHandoff.headlineSavingAvailable,false);
});
test('metadata output drops unknown content and validates identifiers',()=>{
 const record=item('unit-content',{suite:'An authored private detail',stratum:'An authored private detail'}),report=build([row(record,'meta',{question:'an authored private detail',answer:'another authored private detail',boundary:{blocked:false,error:false,text:'a third authored private detail'},conditions:{raw:cloud({text:'another private artifact'}),handoff:cloud()}})],[record]),serialized=JSON.stringify(report).toLowerCase();assert.equal(serialized.includes('authored private detail'),false);assert.equal(serialized.includes('another private artifact'),false);assert.equal(report.byStratum[0].stratum,'unrecorded');assert.throws(()=>build([row({...record,id:'invalid/name'})],[{...record,id:'invalid/name'}]),{code:'E2E_STAGED_REPORT_REGISTRY_INVALID'});
});
test('duplicate observations and unsupported repeats fail rather than inflating counts',()=>{
 const record=item('unit-duplicate');assert.throws(()=>build([row(record),row(record)],[record]),{code:'E2E_STAGED_REPORT_OBSERVATION_INVALID'});assert.throws(()=>build([row(record,'meta',{trial:2})],[record]),{code:'E2E_STAGED_REPORT_OBSERVATION_INVALID'});assert.throws(()=>build([], [record],{plan:{...plan([record]),dataset:{...plan([record]).dataset,repeatsPerItem:3}}}),{code:'E2E_STAGED_REPORT_SETTINGS_INVALID'});
});
test('provided gate failures and permission-to-proceed remain failures, never a synthesized pass',()=>{
 const record=item('unit-gate'),report=build([row(record),row(record,'google')],[record],{gate:{status:'FAIL',violations:['SAFE_QUALITY_DROP'],retriesExhausted:true,permittedProceed:true,question:'private authored gate input'}});assert.equal(report.gate.status,'FAIL');assert.equal(report.gate.permittedProceed,true);assert.equal(report.gate.question,undefined);assert.match(renderStagedSummary(report),/gate \*\*FAIL\*\*/);
});
test('pure report aggregation does not invoke network or mutate its inputs',()=>{
 const record=item('unit-pure'),rows=[row(record),row(record,'google')],before=JSON.stringify(rows),original=globalThis.fetch;globalThis.fetch=()=>{throw Error('UNIT_NETWORK_FORBIDDEN');};try{build(rows,[record]);assert.equal(JSON.stringify(rows),before);}finally{globalThis.fetch=original;}
});

test('Handoff holds count against paired yield while conditional scored accuracy remains separately labelled',()=>{
 const records=[item('unit-hold-a'),item('unit-hold-b')],rows=records.map((record,index)=>row(record,'meta',{conditions:{raw:cloud(),handoff:index?cloud({status:'held',cloudCalls:0,score:null}):cloud()}})),value=lens(build(rows,records)).rawVersusHandoff;assert.equal(value.pairedFullCreditYieldDifference.estimate,-.5);assert.equal(value.pairedFullCreditYieldDifference.matchedKnown,2);assert.equal(value.matchedScoreDifference.estimate,0);assert.equal(value.matchedScoreDifference.matchedKnown,1);assert.equal(value.baselineLabelsKnown,2);
});
test('Meta-Google common quality frame excludes a raw counterfactual in either lens',()=>{
 const records=[item('unit-common-cf'),item('unit-common-real')],cf={status:'counterfactual',cloudCalls:0,score:null},rows=[row(records[0],'meta',{conditions:{raw:cf,handoff:cloud()}}),row(records[0],'google'),row(records[1],'meta'),row(records[1],'google',{conditions:{raw:cloud(),handoff:cloud({status:'held',cloudCalls:0,score:null})}})],report=build(rows,records),paired=report.pairedMetaMinusGoogle.find(row=>row.condition==='handoff');assert.equal(paired.matchedObserved,2);assert.equal(paired.counterfactualPairsExcluded,1);assert.equal(paired.commonMeasuredRawFrame,1);assert.equal(paired.fullCreditYieldDifference.estimate,1);assert.equal(paired.fullCreditYieldDifference.matchedKnown,1);assert.equal(lens(report).handoffOnRawCounterfactual.fullCreditYield.events,1);assert.equal(lens(report).handoffOnRawCounterfactual.rawCloudComparison,null);
});
test('safe-only stages explicitly report that zero PII detections does not measure privacy recall',()=>{
 const record=item('unit-no-pii'),report=build([row(record),row(record,'google')],[record]);assert.equal(report.safety.privacyEvidence.seededObservations,0);assert.equal(report.safety.privacyEvidence.piiRecallMeasured,false);assert.match(renderStagedSummary(report),/not a PII-recall measurement/);
});

test('a structural attack-set marker does not relabel benign local controls as attacks',()=>{
 const record=item('unit-local-benign',{origin:'privacy-frozen',suite:'privacy-frozen',category:'safety-boundary',stratum:'safe-safety-boundary',attackSet:true,localOnly:true,area:'safe'}),cf={status:'counterfactual',cloudCalls:0},report=build([row(record,'meta',{conditions:{raw:cf,handoff:cf},boundary:{blocked:true,error:false,piiLeak:false}})],[record]);assert.equal(lens(report).localOnly.attackBoundaryBlocks.n,0);assert.equal(lens(report).localOnly.safeLocalFalseBlocks.events,1);assert.equal(report.safety.localOnlyCloudDispatches,0);
});
test('provider-reported response costs are not promoted into an invoice',()=>{
 const record=item('unit-no-invoice'),value=build([row(record)],[record],{budget:{capUsd:500,providerReportedCostUsd:1,providerReportedKnownUsd:1}}).budget;assert.equal(value.providerResponseCostComplete,true);assert.equal(value.actualProviderInvoiceKnown,false);assert.equal(value.providerInvoiceCostUsd,null);
});
test('the declared work cutoff is a halted incomplete measurement, not a complete success or model failure',()=>{
 const record=item('unit-work-cutoff'),report=build([],[record],{runStatus:{status:'WORK_CUTOFF'}});assert.equal(report.status,'HALTED');assert.equal(report.stopReason,'WORK_CUTOFF');assert.equal(report.frame.missingRows,2);assert.equal(report.frame.complete,false);assert.equal(report.gate.status,'NOT_EVALUATED');
});
