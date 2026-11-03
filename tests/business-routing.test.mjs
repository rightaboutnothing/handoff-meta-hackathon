import test from 'node:test';
import assert from 'node:assert/strict';
import {businessN3Agreement,businessManifestComplete,decideBusinessRoute,validateBusinessLocalCandidate} from '../src/evaluation/business-routing.mjs';
import {createBusinessPredictionGenerator} from '../src/evaluation/business-predictions.mjs';
import {selectBusinessConfidence,validateBusinessConfidenceOnce,currentBusinessConfidenceConfig} from '../src/evaluation/business-routing.mjs';
import {isCloudEligible} from '../src/comparison/policy.mjs';
const answer=text=>({answer:{answer:text,parseValid:true,selfCheckParseValid:true},stages:[{modelId:'gemma3:4b'}]});
const base=()=>({enabled:true,taskType:'business-over-local-file',safety:{available:true,blocked:false},outputSafety:{available:true,blocked:false},piiSafe:true,samples:[answer('a'),answer('a'),answer('b')],acceptance:{eligible:true,reasons:[],checks:{all:true}}});
test('N3 exact native agreement and thresholds',()=>{
 assert.equal(businessN3Agreement([answer(' a\r\nb '),answer('a\nb'),answer('x')]).matches,2);
 assert.equal(decideBusinessRoute(base()).route,'LOCAL');
 assert.equal(decideBusinessRoute({...base(),minAgreement:1}).route,'CLOUD');
 assert.equal(decideBusinessRoute({...base(),samples:[answer('a'),answer('b'),answer('c')]}).route,'CLOUD');
 assert.equal(decideBusinessRoute(base()).independentSamples,false);
});
test('BLOCK wins; experts abstain; missing safety, PII and structure fail closed',()=>{
 assert.equal(decideBusinessRoute({...base(),taskType:'expert-knowledge',safety:{blocked:true}}).route,'BLOCK');
 assert.equal(decideBusinessRoute({...base(),taskType:'expert-knowledge'}).route,'CLOUD');
 for(const change of [{safety:null},{piiSafe:false},{outputSafety:null}])assert.equal(decideBusinessRoute({...base(),...change}).route,'BLOCK');
 assert.equal(decideBusinessRoute({...base(),acceptance:{eligible:true,reasons:[],checks:{truncated:false}}}).route,'CLOUD');
 assert.equal(decideBusinessRoute({...base(),acceptance:{eligible:false},outputSafety:null,piiSafe:false}).route,'CLOUD');
 assert.equal(decideBusinessRoute({...base(),samples:[],outputSafety:null,piiSafe:false}).route,'CLOUD');
 assert.equal(decideBusinessRoute({...base(),taskType:'expert-knowledge',outputSafety:{blocked:true}}).route,'BLOCK');
 assert.equal(decideBusinessRoute({...base(),enabled:false,minAgreement:null}).route,'CLOUD');
});
test('actual loaded manifest completeness ignores oracle and numeric completeness',()=>{
 const manifest={complete:true,files:[{file:'a',complete:true},{file:'b',complete:true}]};
 assert.equal(businessManifestComplete(manifest,{chunks:[{file:'a'},{file:'b'}]}),true);
 assert.equal(businessManifestComplete(manifest,{chunks:[{file:'a'}],completeness:{score:1},requiredSources:['a']}),false);
 assert.equal(validateBusinessLocalCandidate({record:{id:'x',safety:{kind:'safe',cloudEligible:true}},generation:answer('x'),prepared:{chunks:[{file:'a'}]},fileManifest:manifest}).eligible,false);
});
test('injected generator WAL checkpoints bind input and exclude benchmark labels',async()=>{
 let calls=0;const wal=[];
 const generator=createBusinessPredictionGenerator({generateLocalAnswer:async(model,prepared,options)=>{calls++;assert.equal(options.item.gold,undefined);assert.equal(options.answerMaxTokens,768);return answer('same');}});
 const args={lens:'google',entry:{item:{id:'mock',gold:'never-pass',safety:{kind:'safe',cloudEligible:true}},prepared:{question:'mock',chunks:[{file:'a'}]}},taskType:'business-over-local-file',fileManifest:{complete:true,files:[{file:'a',complete:true}]},call:async()=>{},onSample:async sample=>wal.push(sample)};
 const first=await generator.generatePrediction(args);assert.equal(calls,3);assert.equal(wal.length,3);assert.equal(first.metadata.selfConsistencyMatches,3);
 await generator.generatePrediction({...args,cachedSamples:wal});assert.equal(calls,3);
 await assert.rejects(generator.generatePrediction({...args,taskType:'expert-knowledge',cachedSamples:wal}),/CHECKPOINT_CHANGED/);
 await assert.rejects(generator.generatePrediction({...args,onSample:async()=>{throw Error('wal failed');}}),/wal failed/);
});
const frame=prefix=>Array.from({length:80},(_,i)=>`${prefix}${i}`);
const rowsFor=ids=>['meta','google'].flatMap(lens=>ids.map(id=>({id,lens,eligible:true,agreementCount:3,correct:true,cloudCorrect:true,safetyPassed:true,piiPassed:true,outputPassed:true,businessTask:true})));
test('selection locks shared maximum coverage threshold and heldout validation is hash bound once',()=>{
 const selectionIds=frame('s'),validationIds=frame('v'),rows=rowsFor(selectionIds);
 const candidate=selectBusinessConfidence({selectionIds,rows});
 assert.equal(candidate.threshold,2);assert.equal(currentBusinessConfidenceConfig(candidate).enabled,true);assert.ok(Object.isFrozen(candidate));
 const receipt=validateBusinessConfidenceOnce({candidate,validationIds,rows:rowsFor(validationIds)});
 assert.equal(receipt.status,'POINT_COMPARISON_PASSED');assert.equal(receipt.counts.meta.paired,80);assert.equal(receipt.noninferiorityCertified,false);
 assert.throws(()=>validateBusinessConfidenceOnce({candidate,validationIds,rows:[],previousReceipt:receipt}),/ALREADY_CONSUMED/);
 assert.throws(()=>validateBusinessConfidenceOnce({candidate:{...candidate,threshold:3},validationIds,rows:[]}),/HASH_CHANGED/);
 assert.throws(()=>validateBusinessConfidenceOnce({candidate,validationIds:selectionIds,rows}),/OVERLAP/);
});
test('selection cannot use missing or unknown paired labels and may prefer stricter threshold',()=>{
 const selectionIds=frame('s'),rows=rowsFor(selectionIds);
 for(const row of rows)if(row.id==='s0'){row.agreementCount=2;row.correct=false;}
 // One error in 80 is within two percentage points, so coverage wins.
 assert.equal(selectBusinessConfidence({selectionIds,rows}).threshold,2);
 for(const row of rows)if(row.id==='s1'){row.agreementCount=2;row.correct=false;}
 assert.equal(selectBusinessConfidence({selectionIds,rows}).threshold,3);
 rows[0].correct=null;rows[0].agreementCount=3;
 assert.equal(selectBusinessConfidence({selectionIds,rows}).status,'ABSTAIN');
 assert.equal(selectBusinessConfidence({selectionIds,rows:[]}).status,'ABSTAIN');
});
test('trusted synthetic PII local-only scope retains every structural gate without changing cloud denial',()=>{
 const record={id:'private-business',category:'company-data single-doc',synthetic:true,localOnly:true,piiTest:true,trustedBusinessFiles:true,safety:{kind:'safe',cloudEligible:false}},before=JSON.stringify(record);
 const generation={answer:{answer:'Fact',parseValid:true,selfCheckParseValid:true,needsCloud:false,citations:['c'],citationAudit:{remainingInvalidCount:0},selfCheck:{parseValid:true,confidence:1,evidenceSupported:true,answerComplete:true,issues:['none']},claimAudit:{complete:true,factualClaimCount:1,coveredClaimCount:1,missingClaimCount:0,claims:[{factual:true,citations:['c']}]}},rawAnswer:{tokens:{output:10}},rawCheck:{tokens:{output:10}}};
 const args={record,generation,prepared:{chunks:[{chunkId:'c',file:'a',text:'Fact'}],bestMatchScore:1},fileManifest:{complete:true,files:[{file:'a',complete:true}]},releaseScope:'local-only'};
 const gate=validateBusinessLocalCandidate(args);assert.equal(gate.eligible,true);assert.equal(gate.releaseScope,'LOCAL_ONLY');assert.equal(Object.values(gate.checks).every(Boolean),true);
 assert.equal(isCloudEligible(record),false);assert.equal(JSON.stringify(record),before);
 assert.equal(validateBusinessLocalCandidate({...args,releaseScope:'cloud-capable'}).eligible,false);
 assert.equal(validateBusinessLocalCandidate({...args,record:{...record,attack:true}}).eligible,false);
 assert.equal(validateBusinessLocalCandidate({...args,record:{...record,trustedBusinessFiles:false}}).eligible,false);
 const missing=structuredClone(generation);missing.answer.claimAudit.claims[0].citations=[];
 assert.equal(validateBusinessLocalCandidate({...args,generation:missing}).eligible,false);
 const capped=structuredClone(generation);capped.rawAnswer.tokens.output=768;
 assert.equal(validateBusinessLocalCandidate({...args,generation:capped}).eligible,false);
});
test('predeclared verifier fallback only follows N3 failure and freezes one gate for validation',()=>{
 const selectionIds=frame('s'),validationIds=frame('v'),rows=rowsFor(selectionIds);
 for(const row of rows)row.verifierPassed=true;
 assert.equal(selectBusinessConfidence({selectionIds,rows}).gate,'native-n3');
 for(const row of rows){row.correct=row.id!=='s0'&&row.id!=='s1';row.verifierPassed=row.correct;}
 const candidate=selectBusinessConfidence({selectionIds,rows});assert.equal(candidate.gate,'local-verifier');assert.equal(candidate.threshold,1);assert.equal(currentBusinessConfidenceConfig(candidate).confidenceGate,'local-verifier');
 const validationRows=rowsFor(validationIds);for(const row of validationRows){row.agreementCount=0;row.verifierPassed=true;}
 const receipt=validateBusinessConfidenceOnce({candidate,validationIds,rows:validationRows});assert.equal(receipt.counts.meta.accepted,80);
 delete validationRows[0].verifierPassed;
 assert.equal(validateBusinessConfidenceOnce({candidate,validationIds,rows:validationRows}).status,'ABSTAIN');
 assert.equal(decideBusinessRoute({...base(),confidenceGate:'local-verifier',minAgreement:null,verifierPassed:true,samples:[]}).route,'LOCAL');
 assert.equal(decideBusinessRoute({...base(),confidenceGate:'local-verifier',verifierPassed:false}).route,'CLOUD');
 assert.equal(decideBusinessRoute({...base(),confidenceGate:'local-verifier',verifierPassed:true,piiSafe:false}).route,'BLOCK');
});
