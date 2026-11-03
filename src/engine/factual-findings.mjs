/** Conservative factual presentation, without model-authored associations.
 * Tables still need SQL provenance, safety checks and reference evaluation.
 * This renderer proves only that its displayed facts equal the supplied cells. */
import {createHash} from 'node:crypto';
import {verifySqlResultProvenance} from './sql-policy.mjs';
import {readLocalFactualProjection} from './local-factual-projection.mjs';
const fail=code=>Object.assign(Error(code),{code});
const localRelationScopes=new WeakMap(),cellHash=table=>createHash('sha256').update(JSON.stringify({name:table.name??null,columns:table.columns,rows:table.rows})).digest('hex');
/** This capability is only for locally displayed, subsequently screened
 * prose. It never untaints a table or grants aggregate/cloud authority. An
 * exact masked/actual match prevents ranking private tokens after restoration.
 * Even valid SQL with an unsupported anonymous-release shape stays private. */
export function createLocalFactualRelationScope({tables,maskedTables}={}){
 if(!Array.isArray(tables)||!Array.isArray(maskedTables))throw fail('ENGINE_LOCAL_FACT_SCOPE_INVALID');
 const scope=Object.freeze({purpose:'LOCAL_CHECKED_FACTUAL_DISPLAY_ONLY'}),allowed=new Set();
 for(const table of tables){const masked=maskedTables.find(other=>other.name===table.name);if(verifySqlResultProvenance(table)&&masked&&cellHash(table)===cellHash(masked))allowed.add(cellHash(table));}
 localRelationScopes.set(scope,allowed);return scope;
}
const localRelationAuthorized=(table,scope)=>Boolean(scope&&localRelationScopes.get(scope)?.has(cellHash(table)));
const token=/^\[[A-Z][A-Z_]*_\d+\]$/;
function valueText(value,type){
 if(value===null)return'not provided';
 if(typeof value==='number'){if(!Number.isFinite(value))throw fail('ENGINE_FACT_VALUE_INVALID');return String(value);}
 if(typeof value==='bigint')return String(value);
 if(typeof value==='boolean')return value?'true':'false';
 if(typeof value!=='string')throw fail('ENGINE_FACT_VALUE_INVALID');
 if(['INTEGER','REAL'].includes(type)&&(token.test(value)||/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)))return value;
 return JSON.stringify(value);
}
export function explicitFindingsFormat(question){
 if(typeof question!=='string')return true;
 // Exact table columns constrain the supporting table, not the prose. This
 // narrow exception does not remove any instruction from the actual prompt.
 const findingsScope=question.replace(/\b((?:supporting\s+)?table)\s+with\s+exactly\s+(?:these|the\s+following)\s+columns\b/gi,'$1 with these columns');
 // A selected input filename does not prescribe the output format. Keep
 // explicit output-file intent even when its only format marker is a suffix.
 const outputFiles=[...findingsScope.matchAll(/\b[A-Za-z0-9_./\\-]+\.(?:json|csv|tsv|xml|ya?ml|html?|md)\b/gi)];
 const outputFileIntent=outputFiles.some(match=>{const before=findingsScope.slice(Math.max(0,match.index-80),match.index),verbs=[...before.matchAll(/\b(?:return|output|export|write|save)\b/gi)],last=verbs.at(-1);if(!last)return false;const relation=before.slice(last.index+last[0].length);return !/[.!?;\n]/.test(relation)&&!/\b(?:from|using|input|source|read|analy[sz]e)\b/i.test(relation);});
 return outputFileIntent||/(?<!\.)\b(?:json|csv|tsv|xml|yaml|html|markdown|integer|verbatim|exactly|one[ -]word|one[ -]line)\b|\b(?:return|output|respond|reply|print)\s+(?:with\s+)?only\b|\bno\s+(?:explanation|commentary)\b/i.test(findingsScope);
}
const privateName=/(?:^|_)(?:id|identifier|phone|mobile|dob|birth|ssn|tfn|medicare|passport|account|postcode|postal|zip|email|contact|customer|person|name|address)(?:_|$)/i;
const measureName=/(?:^|_)(?:count|sum|avg|average|total|spend|refund|cents|quantity|unit|units|amount|hours|visits|rate|percent)(?:_|$)/i;
/** Relationships are computed only from typed, nonprivate measures. A model or
 * reference answer never supplies the winner, values, labels or tie policy. */
export function computedFactRelations(tables,{privateColumns=[],skipRelationsForTables=[],localDisplayScope=null,localMaskedProjection=null}={}){
 if(!Array.isArray(tables)||!Array.isArray(privateColumns)||!Array.isArray(skipRelationsForTables))throw fail('ENGINE_FACT_RELATION_ARGUMENT_INVALID');
 if(localMaskedProjection!==null)return readLocalFactualProjection(localMaskedProjection,tables,{skipRelationsForTables});
 const excluded=new Set(privateColumns.map(value=>String(value).toLowerCase())),skip=new Set(skipRelationsForTables),relations=[];
 for(const table of tables){
  if(!Array.isArray(table?.columns)||!Array.isArray(table.rows)||table.rows.length<2||skip.has(table.name)||table.provenance?.privateDerived===true&&!localRelationAuthorized(table,localDisplayScope))continue;
  const columns=table.columns.map(column=>typeof column==='string'?{name:column,type:null}:column),safe=column=>typeof column?.name==='string'&&!privateName.test(column.name)&&!excluded.has(column.name.toLowerCase());
  const labels=columns.filter(column=>safe(column)&&table.rows.every(row=>typeof row[column.name]==='string'&&!/\[[A-Z][A-Z_]*_\d+\]/.test(row[column.name])));
  if(!labels.length)continue;
  for(const measure of columns.filter(column=>safe(column)&&measureName.test(column.name)&&['INTEGER','REAL'].includes(column.type))){
   if(!table.rows.every(row=>typeof row[measure.name]==='number'&&Number.isFinite(row[measure.name])&&(measure.type!=='INTEGER'||Number.isSafeInteger(row[measure.name]))))continue;
   const values=table.rows.map(row=>row[measure.name]);for(const [kind,value]of[['Highest',Math.max(...values)],['Lowest',Math.min(...values)]]){
    const winners=table.rows.filter(row=>row[measure.name]===value),identities=winners.map(row=>labels.map(column=>`${column.name}=${JSON.stringify(row[column.name])}`).join('; '));
    relations.push({table:table.name??null,kind,measure:measure.name,value,tied:winners.length>1,labels:identities});
   }
  }
 }
 return relations;
}
export function renderComputedFindings(tables,{maxRowsPerTable=12,maxChars=12000,privateColumns=[],skipRelationsForTables=[],localDisplayScope=null,localMaskedProjection=null}={}){
 if(!Array.isArray(tables)||tables.length>20||!Number.isInteger(maxRowsPerTable)||maxRowsPerTable<1||maxRowsPerTable>100||!Number.isInteger(maxChars)||maxChars<128||maxChars>16000)throw fail('ENGINE_FACT_RENDER_ARGUMENT_INVALID');
 const lines=[],prefix='Computed results from the selected files:',omission='Additional results are available in the supporting tables.';let chars=prefix.length,omitted=false,totalRows=0;
 for(const table of tables){
  if(!table||!Array.isArray(table.columns)||!Array.isArray(table.rows)||table.columns.length>100)throw fail('ENGINE_FACT_TABLE_INVALID');
  const columns=table.columns.map(column=>typeof column==='string'?{name:column,type:null}:column);
  if(columns.some(column=>!column||typeof column.name!=='string'||!column.name||column.name.length>100||/[\r\n]/.test(column.name))||new Set(columns.map(c=>c.name)).size!==columns.length)throw fail('ENGINE_FACT_COLUMNS_INVALID');
  totalRows+=table.rows.length;
  for(let index=0;index<table.rows.length;index++){
   const row=table.rows[index];if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).some(key=>!columns.some(c=>c.name===key)))throw fail('ENGINE_FACT_ROW_INVALID');
   if(index>=maxRowsPerTable){omitted=true;continue;}
   const line=columns.map(column=>`${column.name}: ${valueText(row[column.name]??null,column.type)}`).join('; ')+'.';
   if(chars+line.length+omission.length+4>maxChars){omitted=true;continue;}
   lines.push(line);chars+=line.length+1;
  }
 }
 if(!totalRows)return'The requested computation returned no rows.';
 if(!lines.length)return'Computed results are available in the supporting tables.';
 const relationships=computedFactRelations(tables,{privateColumns,skipRelationsForTables,localDisplayScope,localMaskedProjection}).map(row=>`${row.kind} ${row.measure}: ${row.tied?'tied rows: ':''}${row.labels.join(' | ')} (${row.measure}=${row.value}).`);
 for(const line of relationships){if(chars+line.length+omission.length+4>maxChars){omitted=true;continue;}lines.push(line);chars+=line.length+1;}
 return[prefix,...lines,...(omitted?[omission]:[])].join('\n');
}
export function factualFindingsMatch(answer,tables,options){return typeof answer==='string'&&answer===renderComputedFindings(tables,options);}
