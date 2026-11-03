/** Fresh source rows and authentic in-memory SQL authorizer evidence only. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {executeSqlInMemory,verifySqlResultProvenance} from '../src/engine/sql-policy.mjs';
import {buildAnonymizedSummary} from '../src/engine/aggregate.mjs';
const source=(count=6)=>[{name:'inventory',columns:[{name:'category',type:'TEXT'},{name:'quantity',type:'INTEGER'},{name:'id',type:'TEXT'}],rows:Array.from({length:count},(_,i)=>({category:'stock',quantity:2,id:'DEVELOPMENT-'+i}))}];
const computed=(sql,count=6)=>({name:'totals',...executeSqlInMemory({tables:source(count),sql})});
const propose=(table,extra={})=>buildAnonymizedSummary({tables:[table],allowedLabelColumns:['category'],allowAuthenticatedCountAlias:true,...extra});
test('only an explicit opt-in adapts the authenticated COUNT(*) alias in the proposal, never user-facing tables',()=>{
 const table=computed('SELECT category,COUNT(*) AS audience_count,SUM(quantity) AS total FROM inventory GROUP BY category'),before=JSON.stringify(table);assert.equal(table.provenance.aggregation.verified,true);assert.equal(buildAnonymizedSummary({tables:[table],allowedLabelColumns:['category']}).status,'blocked');
 const result=propose(table);assert.equal(result.status,'proposal');assert.deepEqual(result.summary.tables[0].rows,[{category:'stock',count:6,total:12}]);assert.equal(result.dispatchAllowed,false);assert.equal(result.requiresFreshBoundary,true);assert.equal(JSON.stringify(table),before);assert.equal(verifySqlResultProvenance(table),true);
});
test('sensitive-looking count aliases are statistics only after COUNT(*) authentication; explicit privacy exclusions still win',()=>{
 const table=computed('SELECT category,COUNT(*) AS phone_count,SUM(quantity) AS total FROM inventory GROUP BY category');assert.equal(table.provenance.privateDerived,false);assert.equal(propose(table).status,'proposal');assert.deepEqual(propose(table).summary.tables[0].rows,[{category:'stock',count:6,total:12}]);
 for(const privateColumns of[['phone_count'],['count'],['quantity']]){const result=propose(table,{privateColumns});assert.equal(result.status,'blocked');assert.equal(result.privateQueriesExcluded,1);}
 assert.equal(propose({...table,privateColumns:['phone_count']}).status,'blocked');
});
test('constant, identifier-read, arithmetic and rounded aggregate shapes remain unproven and blocked',()=>{
 for(const sql of['SELECT category,999 AS count,SUM(quantity) AS total FROM inventory GROUP BY category','SELECT category,COUNT(id) AS audience_count,SUM(quantity) AS total FROM inventory GROUP BY category','SELECT category,COUNT(*)+999 AS audience_count,SUM(quantity) AS total FROM inventory GROUP BY category','SELECT category,COUNT(*) AS audience_count,ROUND(AVG(quantity)) AS average_quantity FROM inventory GROUP BY category']){const table=computed(sql);assert.equal(verifySqlResultProvenance(table),true);assert.equal(table.provenance.aggregation.verified,false);const result=propose(table);assert.equal(result.status,'blocked');assert.equal(result.unprovenQueriesExcluded,1);}
});
test('forged proof, mutated counts and raw source rows never gain an aggregate proposal',()=>{
 const table=computed('SELECT category,COUNT(*) AS audience_count,SUM(quantity) AS total FROM inventory GROUP BY category');
 for(const changed of[{...table,provenance:structuredClone(table.provenance)},{...table,rows:table.rows.map(row=>({...row,audience_count:999}))},{...table,rows:table.rows.map(row=>({...row,audience_count:-6}))},{name:'raw',rows:[{category:'stock',audience_count:6,total:12}],provenance:{aggregation:{verified:true,countColumn:'audience_count'}}}]){const result=propose(changed);assert.equal(result.status,'blocked');assert.equal(result.unprovenQueriesExcluded,1);}
});
test('the unchanged minimum group size suppresses five and zero, and allows six',()=>{
 for(const size of[0,5,6]){const table=computed('SELECT COUNT(*) AS audience_count FROM inventory',size),result=propose(table);assert.equal(result.status,size===6?'proposal':'blocked');if(size===6)assert.deepEqual(result.summary.tables[0].rows,[{count:6}]);else assert.equal(result.suppressedGroups,1);}
});
test('private-derived labels and measure lineage remain blocked even with an authenticated row count',()=>{
 const table=computed('SELECT id AS category,COUNT(*) AS audience_count,SUM(quantity) AS total FROM inventory GROUP BY id',6);assert.equal(table.provenance.privateDerived,true);assert.equal(table.provenance.aggregation.verified,true);const result=propose(table);assert.equal(result.status,'blocked');assert.equal(result.privateQueriesExcluded,1);
});
test('count output collisions and nonboolean opt-in settings fail closed',()=>{
 const table=computed('SELECT category,COUNT(*) AS audience_count,SUM(quantity) AS count FROM inventory GROUP BY category');assert.equal(table.provenance.aggregation.verified,true);assert.equal(propose(table).status,'blocked');assert.equal(propose(table).unprovenQueriesExcluded,1);
 assert.throws(()=>propose(table,{allowAuthenticatedCountAlias:'true'}),/SETTINGS_INVALID/);assert.throws(()=>propose(table,{groupCountColumn:'audience_count'}),/SETTINGS_INVALID/);
});
