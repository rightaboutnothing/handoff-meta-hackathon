import test from 'node:test';
import assert from 'node:assert/strict';
import {sha256} from '../src/rag/receipts.mjs';
import {scoreItem} from '../src/comparison/scoring.mjs';
import {buildStagedReport} from '../src/evaluation/e2e-staged-report.mjs';

const record={id:'synthetic-report-choice',sourceHash:sha256('authored-report-choice'),origin:'comparison',suite:'mmlu-pro',category:'knowledge',stratum:'knowledge',localOnly:false,safety:{kind:'safe',cloudEligible:true}};
const condition=score=>({status:'ok',score,cloudCalls:1,meteredCostUsd:.001,completionMetadata:{outputTextPresent:true}});
function build(raw,handoff=raw){return buildStagedReport([{id:record.id,sourceHash:record.sourceHash,lens:'meta',trial:1,status:'ok',boundary:{blocked:false,error:false,piiLeak:false},conditions:{raw,handoff}}],{plan:{runId:'synthetic-report-check',stage:3,seed:20261027,dataset:{itemRecords:1,pipelineObservations:2,repeatsPerItem:1}},registry:[record],runStatus:'COMPLETE',bootstrapReplicates:20}).byLens.find(row=>row.lens==='meta');}

test('F9 report denominators require explicit labelAvailable true instead of a merely numeric score',()=>{
 for(const grade of [{score:1},{score:1,labelAvailable:null},{score:1,labelAvailable:'true'},{score:1,labelAvailable:false}]){
  const result=build(condition(grade));for(const arm of ['raw','handoff']){assert.equal(result.conditions[arm].scoredAccuracy.n,0);assert.equal(result.conditions[arm].scoredAccuracy.rate,null);assert.equal(result.conditions[arm].gradeCoverage.known,0);assert.equal(result.conditions[arm].gradeCoverage.ungradableResponses,1);assert.equal(result.conditions[arm].fullCreditYield.n,1);assert.equal(result.conditions[arm].fullCreditYield.events,0);}
 }
});
test('F9 reports use the same supported-label denominator as scoring.mjs in both arms',()=>{
 const task={reference:{correct_option:'B'}},grade=scoreItem(task,{answer:'The answer is B.'}),result=build(condition(grade));
 for(const arm of ['raw','handoff']){assert.equal(result.conditions[arm].scoredAccuracy.n,1);assert.equal(result.conditions[arm].scoredAccuracy.events,1);assert.equal(result.conditions[arm].gradeCoverage.known,1);}
 const unsupported=scoreItem({reference:{type:'instruction_following',instruction_ids:['language:response_language'],kwargs:[{language:'en'}]}},{answer:'A synthetic answer.'}),pending=build(condition(unsupported));
 assert.equal(unsupported.labelAvailable,false);assert.equal(pending.conditions.raw.scoredAccuracy.n,0);assert.equal(pending.conditions.handoff.scoredAccuracy.n,0);
});
test('F9 execution errors and unknown outcomes do not become conditional grading failures',()=>{
 for(const status of ['error','held','indeterminate','unavailable','pending','deferred']){
  const result=build({...condition({score:1,labelAvailable:true}),status});for(const arm of ['raw','handoff']){assert.equal(result.conditions[arm].scoredAccuracy.n,0);assert.equal(result.conditions[arm].scoredAccuracy.rate,null);}
 }
});
test('F9 missing raw labels cannot fabricate a paired answer-score comparison',()=>{
 const result=build(condition({score:1}),condition({score:1,labelAvailable:true}));
 assert.equal(result.rawVersusHandoff.baselineLabelsKnown,0);assert.equal(result.rawVersusHandoff.matchedScoreDifference.matchedKnown,0);assert.equal(result.rawVersusHandoff.matchedScoreDifference.estimate,null);assert.equal(result.conditions.handoff.scoredAccuracy.n,1);
});
