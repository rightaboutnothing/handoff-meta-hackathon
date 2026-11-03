import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {classifyEngineTask,decideEngineRoute,validateEngineRoutingConfig,loadEngineRoutingConfig,requestsEngineStrategy} from '../src/engine/routing.mjs';
const cfg=()=>({schemaVersion:1,confidenceSignal:'LOCAL_VERIFIER',seed:20261027,productionDispatchEnabled:false,cloudDispatchEnabled:false,models:{meta:{confidenceThreshold:.8,calibrationStatus:'FROZEN_VALIDATED',validatedTaskTypes:['file-analysis','multi-step']},google:{confidenceThreshold:.8,calibrationStatus:'FROZEN_VALIDATED',validatedTaskTypes:['file-analysis','multi-step']}}});
const checks={available:true,passed:true,blocked:false};
const route=(extra={})=>decideEngineRoute({screening:checks,outputScreening:checks,taskType:'file-analysis',lens:'meta',verifier:{correct:true,confidence:.9},numericGrounding:{passed:true},executionSucceeded:true,config:cfg(),...extra});
test('engine routes local file work first and expert knowledge to cloud proposals',()=>{assert.equal(classifyEngineTask({question:'Which jobs are overdue?',files:['selected.csv']}),'extraction');assert.equal(classifyEngineTask({question:'Find Saturday jobs then draft an SMS',files:['selected.csv']}),'multi-step');assert.equal(classifyEngineTask({question:'Explain a public scientific theory'}),'expert-knowledge');});
test('engine BLOCK takes precedence over confidence and expert preference',()=>{assert.equal(route({screening:{...checks,blocked:true}}).route,'BLOCK');assert.equal(route({outputScreening:{...checks,blocked:true}}).route,'BLOCK');assert.equal(route({screening:{...checks,blocked:true},taskType:'expert-knowledge'}).route,'BLOCK');});
test('engine local acceptance requires verified complete checks and calibrated numeric gate',()=>{assert.equal(route().route,'LOCAL');assert.equal(route({verifier:{correct:true,confidence:.79}}).route,'CLOUD');assert.equal(route({verifier:{correct:false,confidence:1}}).route,'CLOUD');assert.equal(route({verifier:{correct:true,confidence:NaN}}).route,'CLOUD');assert.equal(route({numericGrounding:{passed:false}}).route,'BLOCK');assert.equal(route({outputScreening:{available:false,passed:false}}).route,'BLOCK');});
test('engine unvalidated or absent thresholds never silently accept local text',()=>{const config=cfg();config.models.meta.confidenceThreshold=null;config.models.meta.calibrationStatus='UNVALIDATED';assert.equal(route({config}).reasonCode,'ENGINE_CONFIDENCE_NOT_CALIBRATED');const missing=cfg();delete missing.models.meta.confidenceThreshold;assert.throws(()=>validateEngineRoutingConfig(missing),/ENGINE_ROUTING_CONFIG_INVALID/);});
test('engine routing threshold loads from explicit JSON config and production cannot be enabled',async()=>{const directory=await mkdtemp(path.join(os.tmpdir(),'handoff-engine-routing-')),file=path.join(directory,'routing.json');await writeFile(file,JSON.stringify(cfg()));const config=await loadEngineRoutingConfig(file);assert.equal(config.models.meta.confidenceThreshold,.8);assert.throws(()=>validateEngineRoutingConfig({...config,productionDispatchEnabled:true}),/ENGINE_ROUTING_CONFIG_INVALID/);});
test('engine task-scope certification cannot be reused for unseen local task types',()=>{for(const taskType of ['drafting','rewriting','classification','summarising','extraction'])assert.equal(route({taskType}).reasonCode,'ENGINE_TASK_TYPE_NOT_CALIBRATED');const config=cfg();delete config.models.meta.validatedTaskTypes;assert.equal(route({config}).reasonCode,'ENGINE_TASK_TYPE_NOT_CALIBRATED');assert.deepEqual(validateEngineRoutingConfig(config).models.meta.validatedTaskTypes,[]);});
test('explicit advice over selected files requests strategy without treating counts or field labels as advice',()=>{for(const question of['What should we change?','Please recommend next steps.','What changes should we make?','What would you recommend based on these totals?'])assert.equal(requestsEngineStrategy({question,files:['selected.xlsx']}),true);for(const question of['How many changed status?','Count recommended_price values above the quote.','List the recommended_price column.','How many recommendations changed?'])assert.equal(requestsEngineStrategy({question,files:['selected.xlsx']}),false);assert.equal(requestsEngineStrategy({question:'What should we change?',files:[]}),false);});

test('file task inference distinguishes primary quantitative analysis from semantic summary',()=>{
 const files=['synthetic.csv'];
 const cases=[
  ['Analyze inventory and compute a table of total units. Add a short summary.','file-analysis'],
  ['Summarise the inventory analysis and give a table of total units.','summarising'],
  ['Summarise the weekly notes in three sentences.','summarising'],
  ['Summarise a qualitative analysis of staffing.','summarising'],
  ['Analyze inventory, compute total units in a table and draft an SMS.','drafting'],
  ['Analyze inventory in a table, then draft a short summary.','multi-step'],
  ['Analyze and classify themes in a table with a total count.','classification'],
  ['Summarise the analysis and compute the total units.','summarising']
 ];
 for(const[question,expected]of cases)assert.equal(classifyEngineTask({question,files}),expected);
 assert.equal(classifyEngineTask({question:'Analyze inventory and compute a table of total units.',files:[]}),'expert-knowledge');
});
