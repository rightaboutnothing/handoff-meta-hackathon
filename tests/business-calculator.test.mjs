import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {calculateBusinessFiles} from '../src/evaluation/business-calculator.mjs';
import {attachToolEvidence,auditStructuredClaimCitations} from '../src/comparison/claim-citations.mjs';
import {evaluateAcceptanceGate} from '../src/comparison/acceptance-gates.mjs';
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const question='FILES: jobs.csv, policy.json. Read both files. For JOB-A, calculate units * unit_price minus the policy discount. Return only the integer.';
const chunks=()=>[{chunkId:'jobs',file:'jobs.csv',text:JSON.stringify([{job:'JOB-A',status:'ready',units:4,unit_price:12},{job:'JOB-B',status:'ready',units:100,unit_price:100}])},{chunkId:'policy',file:'policy.json',text:JSON.stringify({job:'JOB-A',discount:3})}];
test('actual selected job rows and both sources determine integer and provenance',()=>{
 const source=chunks(),result=calculateBusinessFiles(question,source);assert.equal(result.status,'computed');assert.equal(result.answer,'45');assert.deepEqual(result.sourceChunkIds,['jobs','policy']);assert.equal(result.questionHash,digest(question));assert.deepEqual(result.sourceHashes,source.map(row=>digest(row.text)));assert.equal(result.claims[0].text,'45');
});
test('wrong jobs, duplicate/conflicting rows, missing sources and unsafe integers abstain',()=>{
 assert.notEqual(calculateBusinessFiles(question.replace('JOB-A','JOB-X'),chunks()).status,'computed');
 for(const rows of [[{job:'JOB-A',status:'paused',units:4,unit_price:12}],[{job:'JOB-A',status:'ready',units:Number.MAX_SAFE_INTEGER,unit_price:2}],[{job:'JOB-A',status:'ready',units:4,unit_price:12},{job:'JOB-A',status:'ready',units:5,unit_price:12}]]){const source=chunks();source[0].text=JSON.stringify(rows);assert.notEqual(calculateBusinessFiles(question,source).status,'computed');}
 assert.notEqual(calculateBusinessFiles(question,chunks().slice(0,1)).status,'computed');
 const source=chunks();assert.notEqual(calculateBusinessFiles(question,[...source,source[0]]).status,'computed');
});
test('existing acceptance gate validates tool provenance and refuses changed operand source',()=>{
 const prepared={question,chunks:chunks(),bestMatchScore:1,completeness:{score:1}},tool=calculateBusinessFiles(question,prepared.chunks),attached=attachToolEvidence(prepared,tool),audit=auditStructuredClaimCitations(attached.claims,attached.prepared,{required:true});
 const row={answer:{answer:audit.answer,parseValid:true,selfCheckParseValid:true,needsCloud:false,citations:audit.citationAudit.citations,citationAudit:audit.citationAudit,claimAudit:audit,toolId:attached.toolId,selfCheck:{parseValid:true,confidence:1,evidenceSupported:true,answerComplete:true,issues:['none']}},rawAnswer:{isToolResult:true,modelId:'deterministic-local-calculator'},rawCheck:{tokens:{output:10}}};
 const item={id:'mock',category:'company-data multi-doc',safety:{kind:'safe',cloudEligible:true}};
 assert.equal(evaluateAcceptanceGate(item,row,attached.prepared).eligible,true);
 const forged=structuredClone(attached.prepared);forged.chunks[0].hash='changed';
 const gate=evaluateAcceptanceGate(item,row,forged);assert.equal(gate.eligible,false);assert.equal(gate.calculatorVerified,false);
 assert.throws(()=>attachToolEvidence(prepared,{...tool,sourceChunkIds:['not-retrieved']}),/source/);
});
