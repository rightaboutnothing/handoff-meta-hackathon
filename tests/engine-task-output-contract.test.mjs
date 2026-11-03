import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveEngineOutputContract,validateEngineOutputPlan,deriveEngineDraftConstraints,validateEngineDraftRequirements,engineDraftRowView} from '../src/engine/task-output-contract.mjs';
import {engineOperationSchema} from '../src/engine/model-contracts.mjs';
import {executeSqlInMemory} from '../src/engine/sql-policy.mjs';
const schema=[{name:'stock',columns:[{name:'category'},{name:'segment'},{name:'region'},{name:'quantity'}]}];
const plan=sql=>({steps:[{id:'summary',kind:'query',sql}],needsStrategy:false});
test('single requested grouping is derived from the task and schema, without scores or references',()=>{
 const contract=deriveEngineOutputContract({question:'For each category, return a count and total quantity.',schema});
 assert.deepEqual({...contract,groupBy:[...contract.groupBy]},{kind:'SINGLE_GROUPED_RESULT_V1',sourceTable:'stock',groupBy:['category'],maximumQuerySteps:1,preserveMeasuresTogether:true,additionalGroupingAllowed:false,completeGroups:true});
 assert.equal(deriveEngineOutputContract({question:'Which customer segment has the highest total? Include counts and averages.',schema})?.groupBy[0],'segment');
 assert.equal(deriveEngineOutputContract({question:'Summarise totals by region.',schema})?.groupBy[0],'region');
});

test('explicit supporting columns include derived measures and each-group requests cannot be truncated to top one',()=>{
 const question='For each category calculate total quantity. Give one supporting table with columns category, count, quantity, available_units, sorted by category. State which category is highest.';
 const contract=deriveEngineOutputContract({question,schema});assert.deepEqual(contract.requiredColumns,['category','count','quantity','available_units']);assert.equal(contract.completeGroups,true);
 const good='SELECT category, COUNT(*) AS count, SUM(quantity) AS quantity, SUM(quantity) - 1 AS available_units FROM stock GROUP BY category ORDER BY available_units DESC';
 assert.equal(validateEngineOutputPlan(plan(good),contract).steps.length,1);
 assert.throws(()=>validateEngineOutputPlan(plan(good+' LIMIT 1'),contract),{code:'ENGINE_PLAN_INCOMPLETE_GROUPS'});
 assert.throws(()=>validateEngineOutputPlan(plan('SELECT category, COUNT(*) AS count, SUM(quantity) AS quantity FROM stock GROUP BY category'),contract),{code:'ENGINE_PLAN_REQUIRED_COLUMNS_MISSING'});
 const top=deriveEngineOutputContract({question:'For each category calculate total quantity, but return only the top 1 category.',schema});assert.equal(validateEngineOutputPlan(plan('SELECT category, SUM(quantity) AS quantity FROM stock GROUP BY category ORDER BY quantity DESC LIMIT 1'),top).steps.length,1);
});

test('explicit weekday and compact character cap are strict draft requirements, not postprocessed text',()=>{
 const constraints=deriveEngineDraftConstraints('Draft one Saturday SMS per category. Each SMS must identify Saturday and all three computed slot quantities, be at most160 characters and say draft not sent.');
 assert.deepEqual(constraints,{maximumCharacters:160,notSentRequired:true,requiredDay:'Saturday',requestedQuantityCount:3});
 const correct={drafts:[{text:'Saturday draft not sent: 20 total, 8 booked, 12 remaining.'}]};assert.equal(validateEngineDraftRequirements(correct,constraints),correct);
 assert.throws(()=>validateEngineDraftRequirements({drafts:[{text:'Draft not sent: 20 total, 8 booked, 12 remaining.'}]},constraints),{code:'ENGINE_DRAFT_REQUIRED_DAY_MISSING'});
 assert.throws(()=>validateEngineDraftRequirements({drafts:[{text:'Sunday draft not sent: 20 total, 8 booked, 12 remaining.'}]},constraints),{code:'ENGINE_DRAFT_REQUIRED_DAY_MISSING'});
 assert.equal(deriveEngineDraftConstraints('Find Saturday jobs then draft an SMS for each.').requiredDay,undefined);
 assert.equal(deriveEngineDraftConstraints('Draft an SMS without Saturday.').requiredDay,undefined);
 const rows=[{sourceStep:'summary',sourceRow:0,values:{category:'ALPHA',total:20,booked:8,remaining:12}}],valid={drafts:[{sourceStep:'summary',sourceRow:0,text:correct.drafts[0].text}]};assert.equal(validateEngineDraftRequirements(valid,constraints,rows),valid);
 assert.throws(()=>validateEngineDraftRequirements({drafts:[{sourceStep:'summary',sourceRow:0,text:'Saturday draft not sent: 20 total, 8 booked.'}]},constraints,rows),{code:'ENGINE_DRAFT_REQUIRED_QUANTITY_MISSING'});
});

test('only an authenticated unrequested COUNT star is hidden from the draft generation view',()=>{
 const sql='SELECT category, COUNT(*) AS count, SUM(quantity) AS total_slots, SUM(quantity)-1 AS remaining_slots FROM stock GROUP BY category',table=executeSqlInMemory({sql,tables:[{name:'stock',columns:[{name:'category',type:'TEXT'},{name:'quantity',type:'INTEGER'}],rows:[{category:'ALPHA',quantity:20},{category:'ALPHA',quantity:10}]}]}),values=table.rows[0],question='Draft one SMS with all three computed slot quantities.',draftConstraints={requestedQuantityCount:3};
 const result=engineDraftRowView({values,table,sql,question,draftConstraints});assert.equal(Object.hasOwn(result,'count'),false);assert.equal(values.count,2);assert.equal(table.rows[0].count,2);assert.equal(result.total_slots,30);
 assert.equal(engineDraftRowView({values,table:{...table,rows:[{...values,count:3}]},sql,question,draftConstraints}),values);
 assert.equal(engineDraftRowView({values,table,sql:sql.replace('COUNT(*)','SUM(quantity)'),question,draftConstraints}),values);
 assert.equal(engineDraftRowView({values,table,sql,question:'Each SMS must state row count and all three quantities.',draftConstraints}),values);
 assert.equal(engineDraftRowView({values,table,sql,question,draftConstraints:{}}),values);
});
test('multi-grain, multi-table and unsupported tasks keep the existing planner capacity',()=>{
 for(const question of['Return an overall total and totals by category.','Return totals by category and by region.','List the quantity column.','Count all records.'])assert.equal(deriveEngineOutputContract({question,schema}),null);
 assert.equal(deriveEngineOutputContract({question:'For each category return total quantity.',schema:[...schema,{name:'orders',columns:['category','quantity']}]}),null);
 assert.equal(engineOperationSchema('planning',{}).properties.steps.maxItems,6);
});
test('cohesive schema rejects extra query slots but preserves mandatory draft ownership',()=>{
 const outputContract=deriveEngineOutputContract({question:'For each category return total quantity.',schema});
 const ordinary=engineOperationSchema('planning',{outputContract}),draft=engineOperationSchema('planning',{outputContract,requiresDraftStep:true});
 assert.equal(ordinary.properties.steps.maxItems,1);assert.equal(ordinary.properties.steps.items.properties.kind.const,'query');
 assert.equal(draft.properties.steps.maxItems,1);assert.ok(draft.required.includes('draftFrom'));
 assert.throws(()=>engineOperationSchema('planning',{outputContract:{...outputContract,maximumQuerySteps:2}}),{code:'ENGINE_OUTPUT_CONTRACT_INVALID'});
});
test('the plan must preserve the sole requested grain and one coherent result',()=>{
 const contract=deriveEngineOutputContract({question:'For each category return a count and total quantity.',schema});
 const correct=plan('SELECT category, COUNT(*) AS count, SUM(quantity) AS total_quantity FROM stock GROUP BY category ORDER BY category');
 assert.equal(validateEngineOutputPlan(correct,contract),correct);
 assert.equal(validateEngineOutputPlan(plan('SELECT stock.category, COUNT(*) AS count FROM stock GROUP BY "stock"."category"'),contract).steps.length,1);
 for(const sql of['SELECT category, region, COUNT(*) AS count FROM stock GROUP BY category, region','SELECT region, COUNT(*) AS count FROM stock GROUP BY region','SELECT COUNT(*) AS count FROM stock','SELECT category, COUNT(*) AS count FROM stock GROUP BY lower(category)'])assert.throws(()=>validateEngineOutputPlan(plan(sql),contract),{code:'ENGINE_PLAN_OUTPUT_GRAIN_MISMATCH'});
 assert.throws(()=>validateEngineOutputPlan({steps:[...correct.steps,{...correct.steps[0],id:'second'}]},contract),{code:'ENGINE_PLAN_RESULT_COHESION'});
});
test('grouping checks do not rewrite SQL or replace the read-only validator',()=>{
 const contract=deriveEngineOutputContract({question:'For each category return a count.',schema});
 const original=plan("SELECT category, COUNT(*) AS count FROM stock WHERE category = 'GROUP BY region' GROUP BY category"),before=JSON.stringify(original);validateEngineOutputPlan(original,contract);assert.equal(JSON.stringify(original),before);
 assert.throws(()=>validateEngineOutputPlan(plan('DELETE FROM stock'),contract));
 assert.throws(()=>validateEngineOutputPlan(plan('SELECT category, (SELECT COUNT(*) FROM stock) AS count FROM stock GROUP BY category'),contract),{code:'ENGINE_PLAN_OUTPUT_GRAIN_MISMATCH'});
});
test('explicit draft constraints are copied, while unconstrained drafts retain original limits',()=>{
 const draftConstraints=deriveEngineDraftConstraints('Draft one message per row, at most 150 characters. End with not sent.');
 assert.deepEqual(draftConstraints,{maximumCharacters:150,notSentRequired:true});
 const schema=engineOperationSchema('writing-findings',{requiredDraftRows:[{sourceStep:'summary',sourceRow:0}],draftConstraints});
 assert.equal(schema.properties.drafts.items.properties.text.maxLength,150);assert.ok(schema.properties.drafts.items.properties.text.pattern);
 assert.deepEqual(deriveEngineDraftConstraints('Write concise drafts.'),{maximumCharacters:4000,notSentRequired:false});
 assert.equal(engineOperationSchema('writing-findings',{requiredDraftRows:[]}).properties.drafts.items.properties.text.maxLength,4000);
});

test('SQLite implicit aliases retain exact required-column and result equality',()=>{
 const localSchema=[{name:'stock',columns:['category','quantity','reserved']}],contract=deriveEngineOutputContract({question:'For each category give one supporting table with columns category, count, quantity, reserved, available.',schema:localSchema});
 const source={name:'stock',columns:[{name:'category',type:'TEXT'},{name:'quantity',type:'INTEGER'},{name:'reserved',type:'INTEGER'}],rows:[{category:'ALPHA',quantity:20,reserved:3},{category:'ALPHA',quantity:10,reserved:2}]};
 const explicit='SELECT category, COUNT(*) AS count, SUM(quantity) AS quantity, SUM(reserved) AS reserved, SUM(quantity)-SUM(reserved) AS available FROM stock GROUP BY category',implicit='SELECT stock.category, COUNT(*) count, SUM(quantity) "quantity", SUM(reserved) reserved, SUM(quantity)-SUM(reserved) available FROM stock GROUP BY stock.category';
 const expected=executeSqlInMemory({sql:explicit,tables:[source]}),actual=executeSqlInMemory({sql:implicit,tables:[source]});assert.deepEqual(actual.columns,expected.columns);assert.deepEqual(actual.rows,expected.rows);assert.equal(validateEngineOutputPlan(plan(implicit),contract).steps.length,1);
 for(const sql of['SELECT category, COUNT(*) AS count, SUM(quantity) AS quantity, SUM(reserved) AS reserved, SUM(quantity)-SUM(reserved) FROM stock GROUP BY category','SELECT category, COUNT(*) AS count, SUM(quantity) AS quantity, SUM(reserved) AS reserved, SUM(quantity) + reserved FROM stock GROUP BY category','SELECT category, COUNT(*) AS count, SUM(quantity) AS quantity, SUM(reserved) AS reserved, \'available\' FROM stock GROUP BY category'])assert.throws(()=>validateEngineOutputPlan(plan(sql),contract),{code:'ENGINE_PLAN_REQUIRED_COLUMNS_MISSING'});
 assert.throws(()=>validateEngineOutputPlan(plan(implicit+' LIMIT 1'),contract),{code:'ENGINE_PLAN_INCOMPLETE_GROUPS'});
 assert.throws(()=>validateEngineOutputPlan(plan('WITH grouped AS (SELECT category FROM stock) SELECT category FROM grouped'),contract),{code:'ENGINE_SQL_OPERATION_DENIED'});
});

test('postfix ISNULL and NOTNULL are not implicit aliases, while quoted aliases retain exact SQLite names',()=>{
 const source={name:'stock',columns:[{name:'category',type:'TEXT'},{name:'quantity',type:'INTEGER'}],rows:[{category:'ALPHA',quantity:20}]};
 for(const suffix of ['ISNULL','NOTNULL']){
  const requested=suffix.toLowerCase(),contract=deriveEngineOutputContract({question:'For each category give total quantity and one table with columns category, count, '+requested+'.',schema:[source]}),postfix='SELECT category, COUNT(*) AS count, SUM(quantity) '+suffix+' FROM stock GROUP BY category',quoted='SELECT category, COUNT(*) AS count, SUM(quantity) "'+requested+'" FROM stock GROUP BY category';
  const expressionResult=executeSqlInMemory({sql:postfix,tables:[source]}),aliasResult=executeSqlInMemory({sql:quoted,tables:[source]});assert.notDeepEqual(expressionResult.columns,contract.requiredColumns);assert.deepEqual(aliasResult.columns,contract.requiredColumns);
  assert.throws(()=>validateEngineOutputPlan(plan(postfix),contract),{code:'ENGINE_PLAN_REQUIRED_COLUMNS_MISSING'});assert.equal(validateEngineOutputPlan(plan(quoted),contract).steps.length,1);
 }
});
