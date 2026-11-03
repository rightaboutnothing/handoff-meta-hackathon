import test from 'node:test';
import assert from 'node:assert/strict';
import {buildBusinessReport,validateBusinessReportCell,renderBusinessCalibrationTable,BUSINESS_CALIBRATION_BASELINE,buildBusinessBillingSavings} from '../scripts/business-report.mjs';
const cell=(id,extra={})=>({id,lens:'google',arm:'A3_LOCAL_FIRST',stratum:'company-single-doc',status:'ok',route:'local_answer',score:1,labelAvailable:true,cloudCalls:0,actualCostUsd:0,localCostUsd:0,baselineCostUsd:.01,allChecksPassed:true,...extra});
test('reuse retains grades but adds zero new physical fees/calls',()=>{
 const prior=cell('old',{arm:'A1_RAW',route:'cloud',cloudCalls:1,actualCostUsd:.02,reused:true,originalRunId:'overnight-20261102',originalCellHash:'a'.repeat(64),newCloudCalls:0});
 const report=buildBusinessReport({cells:[prior,cell('fresh',{arm:'A1_RAW',route:'cloud',cloudCalls:1,actualCostUsd:.03})],budget:{committedUsd:1.5},budgetAtStart:{committedUsd:1}});
 assert.equal(report.accounting.newPhysicalCloudCalls,1);assert.equal(report.accounting.newKnownCloudCostUsd,.03);assert.equal(report.accounting.reusedHistoricalKnownCostUsd,.02);assert.equal(report.budget.incrementalSinceBusinessStartUsd,.5);
 const arm=report.byLens.find(r=>r.lens==='google').arms.find(a=>a.arm==='A1_RAW');assert.equal(arm.fullCredit.total,2);assert.equal(arm.cloud.recordedPhysicalCalls,1);assert.equal(arm.cloud.knownCostUsd,.03);
});
test('only safe correct A3 locals qualify; wrong locals and blocks remain separate',()=>{
 const report=buildBusinessReport({cells:[cell('correct'),cell('wrong',{score:0}),cell('blocked',{status:'held',route:'blocked_local',score:null,labelAvailable:false}),cell('unknown',{score:null,labelAvailable:false})]});
 const lens=report.byLens.find(r=>r.lens==='google'),m=lens.qualityAndSavings.byArm.find(a=>a.arm==='A3_LOCAL_FIRST');assert.equal(m.savings.qualifiedLocalAnswers,1);assert.equal(m.savings.unsafeSavings.wrongLocalAnswers,1);assert.equal(m.savings.blockedNeverSavings,1);assert.equal(m.fullCredit.total,2);assert.equal(m.fullCredit.successes,1);assert.equal(lens.arms.find(a=>a.arm==='A3_LOCAL_FIRST').ungradedOrUnavailableCells,2);
 assert.equal(report.budget.incrementalSinceBusinessStartUsd,null);assert.equal(report.plannedCells,3200);
});
test('cell validator rejects content, malformed reuse proofs and untyped extras',()=>{
 assert.throws(()=>validateBusinessReportCell(cell('bad',{prompt:'forbidden'})),/NONMETADATA/);
 assert.throws(()=>validateBusinessReportCell(cell('bad',{reused:true,originalRunId:'overnight-20261102',originalCellHash:'a'.repeat(64),newCloudCalls:1})),/REUSE_PROOF/);
 assert.throws(()=>validateBusinessReportCell(cell('bad',{newCloudCalls:'0'})),/NEW_CALLS/);
 assert.throws(()=>validateBusinessReportCell(cell('bad',{reused:'true'})),/REUSE_FLAG/);
});
test('availability uses expected queries and infrastructure failures stay unknown',()=>{
 const records=['yes','held','infra','missing'].map(id=>({id,category:'business',stratum:'company-single-doc'}));
 const report=buildBusinessReport({manifestRecords:records,cells:[cell('yes'),cell('held',{status:'deferred',route:'deferred',score:null,labelAvailable:false}),cell('infra',{status:'infra_error',route:'deferred',score:null,labelAvailable:false})]});
 const a=report.byLens.find(l=>l.lens==='google').arms.find(a=>a.arm==='A3_LOCAL_FIRST');
 assert.equal(a.service.conditionalGradedAccuracy.rate,1);assert.equal(a.service.answerAvailability.rate,.25);assert.equal(a.service.endToEndCorrect.lowerBound,.25);assert.equal(a.service.endToEndCorrect.unknownQueries,2);assert.equal(a.service.endToEndCorrect.knownOutcomeCoverage,.5);assert.equal(a.perCategory[0].expected,4);
});
test('raw private exposure counterfactual is excluded from cloud quality but retained as exposure',()=>{
 const report=buildBusinessReport({manifestRecords:[{id:'private',stratum:'private',localOnly:true}],cells:[cell('private',{arm:'A1_RAW',stratum:'private',baselineKind:'LOCAL_COUNTERFACTUAL_NOT_CLOUD_QUALITY',reasonCode:'LOCAL_ONLY_EXPOSURE_COUNTERFACTUAL'})]});
 const a=report.byLens.find(l=>l.lens==='google').arms.find(a=>a.arm==='A1_RAW');assert.equal(a.fullCredit.total,0);assert.equal(a.service.cloudQualityCounterfactualExcluded,1);assert.equal(a.service.qualityExpectedQueries,0);assert.equal(a.service.rawPiiCounterfactualExposure.knownExposureDecisions,1);
 assert.equal(report.goalVerdicts.ACCURATE.bothLensCloudParity,'WEAK');assert.equal(report.goalVerdicts.SAFE.status,'WEAK');
});
test('held-out table labels protected A2 proxy and frozen gate with Wilson intervals',()=>{
 const count={coverage:.5,local:{successes:4,total:5,rate:.8,lower:.4,upper:.99},cloud:{successes:5,total:5,rate:1,lower:.6,upper:1},pointDifference:-.2,pointWithinTwoPercentagePoints:false};
 const text=renderBusinessCalibrationTable({selection:{gate:'native-n3',threshold:2},validation:{counts:{meta:count,google:count}}});
 assert.ok(text.includes(BUSINESS_CALIBRATION_BASELINE));assert.ok(text.includes('native-n3 / 2'));assert.ok(text.includes('80.0% [40.0%,99.0%] (4/5)'));assert.ok(text.includes('locally redacted'));assert.ok(text.includes('not certify'));
});
test('billing excludes private controls and uses only explicit or paid A2 baseline',()=>{
 const records=[{id:'private',localOnly:true,cloudEligible:false},{id:'matched',cloudEligible:true},{id:'raw-only',cloudEligible:true},{id:'explicit',cloudEligible:true}];
 const cells=[cell('private',{baselineCostUsd:0}),cell('matched',{baselineCostUsd:null}),cell('matched',{arm:'A2_HANDOFF_CLOUD_ONLY',route:'cloud',cloudCalls:1,actualCostUsd:.03}),cell('raw-only',{baselineCostUsd:null}),cell('raw-only',{arm:'A1_RAW',route:'cloud',cloudCalls:1,actualCostUsd:.09}),cell('explicit',{baselineCostUsd:.02})];
 const bill=buildBusinessBillingSavings(cells,records,{expectedItems:400}).perLens.find(r=>r.lens==='google');
 assert.equal(bill.eligibleCorrectSafeLocal,3);assert.equal(bill.privateLocalControlsExcludedFromBilling,1);assert.equal(bill.matchedPaidBaselineLocals,2);assert.equal(bill.logicalCloudCallsAvoided,2);assert.equal(bill.estimatedFeeAvoidedUsd,.05);assert.equal(bill.unknownBaselineLocals,1);assert.equal(bill.monthly[0].estimatedFeeAvoidedUsd,.125);assert.equal(bill.monthly[0].logicalCloudCallsAvoided,5);
});
test('Meta deferred comparator remains unknown and earns no billing avoidance',()=>{
 const bill=buildBusinessBillingSavings([cell('meta',{lens:'meta',baselineCostUsd:null}),cell('meta',{lens:'meta',arm:'A2_HANDOFF_CLOUD_ONLY',status:'deferred',route:'deferred',score:null,labelAvailable:false,actualCostUsd:null,cloudCalls:0})],[{id:'meta',cloudEligible:true}]).perLens.find(r=>r.lens==='meta');
 assert.equal(bill.unknownBaselineLocals,1);assert.equal(bill.logicalCloudCallsAvoided,0);assert.equal(bill.estimatedFeeAvoidedUsd,0);assert.equal(bill.status,'PENDING_UNKNOWN_BASELINE');
});
