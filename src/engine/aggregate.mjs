import {createHash} from 'node:crypto';
import {isSensitiveSourceColumn,verifySqlResultProvenance} from './sql-policy.mjs';
const fail=code=>Object.assign(Error(code),{code});
const numeric=value=>typeof value==='number'&&Number.isFinite(value)||typeof value==='string'&&/^-?\d+(?:\.\d+)?$/.test(value);
/** This constructs a proposal, never a release permit. Fresh Guard, PII,
 * independent scanning, budget and inbound owners remain mandatory later. */
export function buildAnonymizedSummary({tables,privateColumns=[],groupCountColumn='count',minimumGroupSize=6,allowedLabelColumns=[],maximumGroups=100,allowAuthenticatedCountAlias=false}={}){
 if(!Array.isArray(tables)||minimumGroupSize!==6||!Array.isArray(privateColumns)||!Array.isArray(allowedLabelColumns)||!Number.isInteger(maximumGroups)||maximumGroups<1||maximumGroups>100||typeof allowAuthenticatedCountAlias!=='boolean'||allowAuthenticatedCountAlias&&groupCountColumn!=='count')throw fail('ENGINE_AGGREGATE_SETTINGS_INVALID');
 const denied=new Set(privateColumns.map(x=>String(x).toLowerCase())),labels=new Set(allowedLabelColumns),out=[];let suppressed=0,removed=0,groups=0,privateQueriesExcluded=0,unprovenQueriesExcluded=0;
 for(const table of tables){if(!table||!Array.isArray(table.rows)||typeof table.name!=='string')throw fail('ENGINE_AGGREGATE_TABLE_INVALID');const rows=[];
  const provenance=table.provenance;if(!verifySqlResultProvenance(table)||provenance?.kind!=='SQL_AUTHORIZER_PROVENANCE_V1'||provenance.sqlHash!==table.sqlHash||provenance.aggregation?.verified!==true||!Array.isArray(provenance.readColumns)){unprovenQueriesExcluded++;continue;}
  // Only the immutable authorizer's verified COUNT(*) alias is eligible. This
  // does not infer a count from a label, accept COUNT(id), or waive private
  // lineage/global exclusions. User-visible result tables are never renamed.
  const countColumn=provenance.aggregation.countColumn,adaptCount=allowAuthenticatedCountAlias&&typeof countColumn==='string'&&countColumn!==groupCountColumn;
  if(countColumn!==groupCountColumn&&!adaptCount||adaptCount&&Object.keys(table.rows[0]??{}).some(column=>column!==countColumn&&column.toLowerCase()===groupCountColumn.toLowerCase())){unprovenQueriesExcluded++;continue;}
  if(provenance.privateDerived===true||(table.privateColumns??[]).length>0||adaptCount&&denied.has(groupCountColumn.toLowerCase())||Object.keys(table.rows[0]??{}).some(column=>denied.has(column.toLowerCase()))||provenance.readColumns.some(read=>read.private===true||denied.has(String(read.column).toLowerCase())||isSensitiveSourceColumn(String(read.column)))){privateQueriesExcluded++;continue;}
  for(const row of table.rows){const size=row[countColumn];if(!Number.isSafeInteger(size)||size<minimumGroupSize){suppressed++;continue;}const safe={};
   for(const[key,value]of Object.entries(row)){const target=adaptCount&&key===countColumn?groupCountColumn:key;if(denied.has(key.toLowerCase())||denied.has(target.toLowerCase())||(key!==countColumn||!adaptCount)&&isSensitiveSourceColumn(key)){removed++;continue;}if(numeric(value)){safe[target]=value;continue;}if(labels.has(key)&&provenance.aggregation.groupColumns.includes(key)&&typeof value==='string'&&value.length<=80&&!/[\r\n@]|\[\[/.test(value)){safe[target]=value;continue;}removed++;}
   if(!(groupCountColumn in safe))throw fail('ENGINE_AGGREGATE_COUNT_REQUIRED');if(++groups>maximumGroups)throw fail('ENGINE_AGGREGATE_GROUP_LIMIT');rows.push(safe);
  }if(rows.length)out.push({name:table.name,rows});
 }
 const summary={kind:'ANONYMIZED_AGGREGATES_V1',minimumGroupSize,tables:out},text=JSON.stringify(summary);if(Buffer.byteLength(text)>20000)throw fail('ENGINE_AGGREGATE_SIZE_LIMIT');
 return{status:out.length?'proposal':'blocked',reasonCode:out.length?null:'ENGINE_NO_RELEASEABLE_AGGREGATES',summary,wouldSendText:text,payloadHash:createHash('sha256').update(text).digest('hex'),suppressedGroups:suppressed,removedFields:removed,privateQueriesExcluded,unprovenQueriesExcluded,dispatchAllowed:false,requiresFreshBoundary:true};
}
