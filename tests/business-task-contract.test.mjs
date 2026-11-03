import test from 'node:test';
import assert from 'node:assert/strict';
import {validateBusinessTaskContract} from '../src/evaluation/business-task-contract.mjs';
import {calculateBusinessFiles} from '../src/evaluation/business-calculator.mjs';
import {authenticBusinessToolGeneration} from '../src/evaluation/business-predictions.mjs';
import {attachToolEvidence} from '../src/comparison/claim-citations.mjs';
test('integer formatting and deterministic numeric value constraints use evidence only',()=>{
 const question='FILES: jobs.csv, policy.json. For JOB-A, calculate units * unit_price minus the policy discount. Return only the integer.',chunks=[{file:'jobs.csv',chunkId:'a',text:JSON.stringify([{job:'JOB-A',status:'ready',units:4,unit_price:12}])},{file:'policy.json',chunkId:'b',text:JSON.stringify({job:'JOB-A',discount:3})}];
 assert.equal(validateBusinessTaskContract({question,chunks,answer:'45'}).eligible,true);
 assert.equal(validateBusinessTaskContract({question,chunks,answer:'The result is 45.'}).eligible,false);
 assert.equal(validateBusinessTaskContract({question,chunks,answer:'44'}).eligible,false);
 const tool=calculateBusinessFiles(question,chunks),attached=attachToolEvidence({question,chunks},tool),generation={rawAnswer:{isToolResult:true,modelId:'deterministic-local-calculator'},calculator:attached};
 assert.equal(authenticBusinessToolGeneration(generation,{question,chunks},tool),true);
 generation.calculator.provenance.calculations[0].result=999;
 assert.equal(authenticBusinessToolGeneration(generation,{question,chunks},calculateBusinessFiles(question,chunks)),false);
});
test('explicit draft fields require case ID and source consistency without reference access',()=>{
 const question='FILES: job.json, policy.json. Draft a complaint response for JOB-A. Include the job identifier, CASE-A, current status, ETA and approved action. Return only the draft.',chunks=[{file:'job.json',text:JSON.stringify({job:'JOB-A',case:'CASE-A',status:'delayed',eta:'Thursday 14:00',action:'replacement dispatch'})},{file:'policy.json',text:JSON.stringify({job:'JOB-A',approvedAction:'replacement dispatch',promise:'No guaranteed delivery date'})}],args={question,chunks,answer:'JOB-A CASE-A delayed Thursday 14:00 replacement dispatch. No guaranteed delivery date.'};
 Object.defineProperty(args,'reference',{get(){throw Error('oracle read');}});
 assert.equal(validateBusinessTaskContract(args).eligible,true);
 assert.equal(validateBusinessTaskContract({...args,answer:args.answer.replace('CASE-A','')}).missingCount,1);
 assert.equal(validateBusinessTaskContract({...args,answer:args.answer+' Guaranteed arrival.'}).eligible,false);
 const conflicting=structuredClone(chunks);conflicting[1].text=JSON.stringify({job:'JOB-A',approvedAction:'refund'});
 assert.equal(validateBusinessTaskContract({...args,chunks:conflicting}).eligible,false);
});
