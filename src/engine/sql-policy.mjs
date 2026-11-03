import {createHash} from 'node:crypto';
import {DatabaseSync,constants} from 'node:sqlite';

const fail=code=>Object.assign(Error(code),{code});
const need=(value,code)=>{if(!value)throw fail(code);};
const resultOwners=new WeakMap(),hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const columnNames=table=>(table.columns??[]).map(column=>typeof column==='string'?column:column.name);
function ownResult(result){const proof=result.provenance;for(const row of proof.readColumns)Object.freeze(row);Object.freeze(proof.readColumns);Object.freeze(proof.functions);Object.freeze(proof.aggregation.groupColumns);Object.freeze(proof.aggregation);Object.freeze(proof);resultOwners.set(proof,{proofHash:hash(proof),rowsHash:hash(result.rows),columnsHash:hash(columnNames(result))});return result;}
export function verifySqlResultProvenance(table){const owned=resultOwners.get(table?.provenance);return Boolean(owned&&owned.proofHash===hash(table.provenance)&&owned.rowsHash===hash(table.rows)&&owned.columnsHash===hash(columnNames(table))&&table.sqlHash===table.provenance.sqlHash);}
/** Parent-side attestation of the trusted isolated interpreter response. */
export function adoptIsolatedSqlResult(result,{sql,tables}={}){const query=validateSelectSql(sql),data=normalizeSqlTables(tables),proof=result?.provenance;need(result.status==='ok'&&proof?.kind==='SQL_AUTHORIZER_PROVENANCE_V1'&&result.sqlHash===createHash('sha256').update(query).digest('hex')&&proof.sqlHash===result.sqlHash&&Array.isArray(proof.readColumns)&&Array.isArray(proof.functions)&&proof.aggregation&&typeof proof.aggregation.verified==='boolean'&&Array.isArray(proof.aggregation.groupColumns),'ENGINE_SQL_PROVENANCE_INVALID');for(const read of proof.readColumns){const table=data.find(t=>t.name.toLowerCase()===read.table);need(table&&(read.column===''||table.columns.some(c=>c.name.toLowerCase()===read.column))&&typeof read.private==='boolean','ENGINE_SQL_PROVENANCE_INVALID');const inherited=table.inheritedPrivate===true||isSensitiveSourceColumn(read.column)||(table.privateColumns??[]).some(c=>c.toLowerCase()===read.column);need(read.private===inherited,'ENGINE_SQL_PROVENANCE_INVALID');}need(proof.privateDerived===proof.readColumns.some(row=>row.private),'ENGINE_SQL_PROVENANCE_INVALID');return ownResult(result);}
export const SQL_LIMITS=Object.freeze({maxTables:20,maxColumns:100,maxRows:50000,maxInputBytes:16*1024*1024,maxSqlBytes:16000,maxResultRows:2000,maxResultBytes:2*1024*1024,sqliteHeapBytes:64*1024*1024});
const functions=new Set(['abs','avg','ceil','ceiling','coalesce','concat','concat_ws','count','date','datetime','floor','glob','if','ifnull','iif','instr','julianday','length','like','lower','ltrim','max','min','nullif','replace','round','rtrim','sign','strftime','substr','substring','sum','time','total','trim','typeof','unicode','unixepoch','upper']);
const forbidden=new Set(['WITH','RECURSIVE','ATTACH','DETACH','PRAGMA','INSERT','UPDATE','DELETE','DROP','ALTER','CREATE','REPLACE','REINDEX','VACUUM','ANALYZE','BEGIN','COMMIT','ROLLBACK','SAVEPOINT','RELEASE','LOAD_EXTENSION','WRITEFILE','READFILE']);
export const isSensitiveSourceColumn=value=>/^(?:id|.*(?:customer|person|patient|client|contact).*(?:id|name)|name|.*(?:email|phone|mobile|address|postcode|postal|birth|dob|passport|licen[cs]e|medicare|tfn|ssn|nhs|account|iban|card|token|notes|message|text|draft).*)$/i.test(value)
 ||/^(?:customers?|clients?|jobs?|tickets?|invoices?|orders?|references?|identifiers?|ref)(?:_?(?:id|ids|ref|reference|number|num|no|code|key|value))?(?:_?id)?$/i.test(value)
 ||/(?:^|_)(?:id|ids|ref|reference|identifier|serial)$/.test(String(value).toLowerCase());
function splitProjection(value){const parts=[];let depth=0,quote=null,start=0;for(let i=0;i<value.length;i++){const c=value[i];if(quote){if(c===quote){if(value[i+1]===quote)i++;else quote=null;}continue;}if(c==='"'||c==="'"){quote=c;continue;}if(c==='(')depth++;if(c===')')depth--;if(c===','&&depth===0){parts.push(value.slice(start,i).trim());start=i+1;}}parts.push(value.slice(start).trim());return parts;}
/** Conservative proof for aggregation release, distinct from SQL validity.
 * No row-level SELECT, constant count, arithmetic count, window, subquery or
 * bare non-grouped value can masquerade as a size-six anonymous aggregate. */
export function inspectAggregateShape(query){
 const invalid={verified:false,countColumn:null,groupColumns:[]};if(/\b(?:OVER|UNION|INTERSECT|EXCEPT|SELECT)\b/ig.test(query.replace(/^\s*SELECT\b/i,'')))return invalid;
 const match=/^\s*SELECT\s+([\s\S]+?)\s+FROM\s+/i.exec(query);if(!match)return invalid;const group=/\bGROUP\s+BY\s+([\s\S]+?)(?=\b(?:HAVING|ORDER\s+BY|LIMIT)\b|$)/i.exec(query),identifier='(?:"[A-Za-z_][A-Za-z0-9_]*"|[A-Za-z_][A-Za-z0-9_]*)(?:\\.(?:"[A-Za-z_][A-Za-z0-9_]*"|[A-Za-z_][A-Za-z0-9_]*))?';
 const simple=new RegExp('^'+identifier+'$'),canonical=value=>value.replaceAll('"','').toLowerCase(),groups=group?splitProjection(group[1]):[];if(groups.some(value=>!simple.test(value)))return invalid;const names=new Set(groups.map(canonical)),groupColumns=[];let countColumn=null;
 for(const projection of splitProjection(match[1])){const alias=/^([\s\S]+?)\s+AS\s+("?[A-Za-z_][A-Za-z0-9_]*"?)$/i.exec(projection),expression=(alias?alias[1]:projection).trim(),name=alias?alias[2].replaceAll('"',''):expression.split('.').at(-1).replaceAll('"','');
  if(/^COUNT\s*\(\s*\*\s*\)$/i.test(expression)){if(!alias||countColumn!==null)return invalid;countColumn=name;continue;}
  if(new RegExp('^(?:SUM|AVG|MIN|MAX|TOTAL)\\s*\\(\\s*'+identifier+'\\s*\\)$','i').test(expression)){if(!alias)return invalid;continue;}
  if(simple.test(expression)&&names.has(canonical(expression))){groupColumns.push(name);continue;}return invalid;
 }
 return countColumn===null?invalid:{verified:true,countColumn,groupColumns};
}
export function sqlIdentifier(value){need(typeof value==='string'&&/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(value)&&!/^sqlite_/i.test(value),'ENGINE_SQL_IDENTIFIER_INVALID');return '"'+value+'"';}
export function validateSelectSql(sql){
 need(typeof sql==='string'&&Buffer.byteLength(sql)>0&&Buffer.byteLength(sql)<=SQL_LIMITS.maxSqlBytes,'ENGINE_SQL_SIZE_INVALID');
 let i=0,ended=false;const words=[];
 while(i<sql.length){const c=sql[i];if(/\s/.test(c)){i++;continue;}need(!ended,'ENGINE_SQL_MULTIPLE_STATEMENTS');
  if(c===';' ){ended=true;i++;continue;}
  need(!(c==='-'&&sql[i+1]==='-')&&!(c==='/'&&sql[i+1]==='*'),'ENGINE_SQL_COMMENTS_DENIED');
  if(c==="'"||c==='"'){const quote=c;let value='';i++;let closed=false;while(i<sql.length){if(sql[i]===quote){if(sql[i+1]===quote){value+=quote;i+=2;continue;}i++;closed=true;break;}value+=sql[i++];}need(closed,'ENGINE_SQL_UNCLOSED_LITERAL');if(quote==='"')sqlIdentifier(value);continue;}
  if(/[A-Za-z_]/.test(c)){let word='';while(i<sql.length&&/[A-Za-z0-9_]/.test(sql[i]))word+=sql[i++];words.push(word.toUpperCase());need(!forbidden.has(word.toUpperCase()),'ENGINE_SQL_OPERATION_DENIED');continue;}
  need(/[0-9.,()+\-*/%=<>!|]/.test(c),'ENGINE_SQL_TOKEN_DENIED');i++;
 }
 need(words[0]==='SELECT','ENGINE_SQL_SELECT_REQUIRED');return sql.trim().replace(/;\s*$/,'');
}
export function normalizeSqlTables(tables,{trustedTransport=false}={}){
 need(Array.isArray(tables)&&tables.length>0&&tables.length<=SQL_LIMITS.maxTables,'ENGINE_SQL_TABLES_INVALID');const seen=new Set();let total=0;
 const normalized=tables.map(table=>{sqlIdentifier(table?.name);const name=table.name.toLowerCase();need(!seen.has(name),'ENGINE_SQL_DUPLICATE_TABLE');seen.add(name);
  need(Array.isArray(table.columns)&&table.columns.length>0&&table.columns.length<=SQL_LIMITS.maxColumns&&Array.isArray(table.rows),'ENGINE_SQL_TABLE_INVALID');
  const cols=new Set(),columns=table.columns.map(column=>{const c=typeof column==='string'?{name:column,type:'TEXT'}:column;sqlIdentifier(c?.name);need(!cols.has(c.name.toLowerCase()),'ENGINE_SQL_DUPLICATE_COLUMN');cols.add(c.name.toLowerCase());const type=String(c.type??'TEXT').toUpperCase();need(['TEXT','INTEGER','REAL','NUMERIC','BOOLEAN'].includes(type),'ENGINE_SQL_COLUMN_TYPE_DENIED');return{name:c.name,type};});
  total+=table.rows.length;need(total<=SQL_LIMITS.maxRows,'ENGINE_SQL_INPUT_ROW_LIMIT');
  const rows=table.rows.map(row=>{need(row&&typeof row==='object'&&!Array.isArray(row)&&Object.keys(row).every(k=>columns.some(c=>c.name===k)),'ENGINE_SQL_ROW_INVALID');return Object.fromEntries(columns.map(column=>{let value=row[column.name]??null;if(typeof value==='boolean')value=Number(value);need(value===null||typeof value==='string'&&Buffer.byteLength(value)<=100000||typeof value==='number'&&Number.isFinite(value)&&(!Number.isInteger(value)||Number.isSafeInteger(value)),'ENGINE_SQL_VALUE_INVALID');return[column.name,value];}));});const privateColumns=table.privateColumns??[];need(Array.isArray(privateColumns)&&privateColumns.every(value=>typeof value==='string'&&columns.some(column=>column.name.toLowerCase()===value.toLowerCase())),'ENGINE_SQL_PRIVATE_COLUMNS_INVALID');if(table.provenance)need(verifySqlResultProvenance(table),'ENGINE_SQL_UNTRUSTED_SOURCE_PROVENANCE');const inheritedPrivate=table.provenance?.privateDerived===true||trustedTransport&&table.inheritedPrivate===true;need(trustedTransport||!Object.hasOwn(table,'inheritedPrivate'),'ENGINE_SQL_UNTRUSTED_SOURCE_PROVENANCE');return{name:table.name,columns,rows,privateColumns,inheritedPrivate};
 });need(Buffer.byteLength(JSON.stringify(normalized))<=SQL_LIMITS.maxInputBytes,'ENGINE_SQL_INPUT_SIZE_LIMIT');return normalized;
}
export function installReadOnlyAuthorizer(db,tables){
 need(typeof db.setAuthorizer==='function'&&typeof db.enableDefensive==='function','ENGINE_SQL_AUTHORIZER_UNAVAILABLE');
 const allowed=new Map(tables.map(table=>{const columns=new Set(table.columns.map(column=>column.name.toLowerCase()));return [table.name.toLowerCase(),columns];})),reads=new Map(),usedFunctions=new Set(),privateByTable=new Map(tables.map(table=>[table.name.toLowerCase(),new Set((table.privateColumns??[]).map(value=>value.toLowerCase()))])),derivedPrivate=new Set(tables.filter(table=>table.inheritedPrivate).map(table=>table.name.toLowerCase()));
 db.enableDefensive(true);db.exec('PRAGMA query_only=ON');
 db.setAuthorizer((action,arg1,arg2,database)=>{
  if(action===constants.SQLITE_SELECT)return constants.SQLITE_OK;
  // SQLite reports database=null,column='' for COUNT(*)'s row-count-only
  // read. This exposes no field; actual column reads still require main.
  if(action===constants.SQLITE_READ&&(database==='main'||database===null&&arg2==='')&&allowed.has(String(arg1).toLowerCase())&&(arg2===''||allowed.get(String(arg1).toLowerCase()).has(String(arg2).toLowerCase()))){const table=String(arg1).toLowerCase(),column=String(arg2).toLowerCase();reads.set(table+'.'+column,{table,column,private:derivedPrivate.has(table)||isSensitiveSourceColumn(column)||privateByTable.get(table).has(column)});return constants.SQLITE_OK;}
  if(action===constants.SQLITE_FUNCTION&&functions.has(String(arg2??arg1).toLowerCase())){usedFunctions.add(String(arg2??arg1).toLowerCase());return constants.SQLITE_OK;}
  return constants.SQLITE_DENY;
 });return{policy:'SQLITE_DEFAULT_DENY_SELECT_V1',tables:allowed.size,provenance:()=>({readColumns:[...reads.values()],functions:[...usedFunctions].sort(),privateDerived:[...reads.values()].some(row=>row.private)})};
}
const jsonValue=value=>typeof value==='bigint'?(value<=BigInt(Number.MAX_SAFE_INTEGER)&&value>=BigInt(Number.MIN_SAFE_INTEGER)?Number(value):String(value)):value;
/** Trusted SQL interpreter only: caller-generated SQL never becomes JS/Python. */
export function executeSqlInMemory({sql,tables,maxRows=SQL_LIMITS.maxResultRows,trustedSourceTransport=false}={}){
 const query=validateSelectSql(sql),data=normalizeSqlTables(tables,{trustedTransport:trustedSourceTransport});need(Number.isSafeInteger(maxRows)&&maxRows>0&&maxRows<=SQL_LIMITS.maxResultRows,'ENGINE_SQL_RESULT_ROW_LIMIT_INVALID');
 const db=new DatabaseSync(':memory:',{allowExtension:false,enableForeignKeyConstraints:true});
 try{
  db.exec(`PRAGMA temp_store=MEMORY; PRAGMA hard_heap_limit=${SQL_LIMITS.sqliteHeapBytes}`);
  for(const table of data){db.exec(`CREATE TABLE ${sqlIdentifier(table.name)} (${table.columns.map(c=>sqlIdentifier(c.name)+' '+c.type).join(',')})`);const insert=db.prepare(`INSERT INTO ${sqlIdentifier(table.name)} VALUES (${table.columns.map(()=>'?').join(',')})`);for(const row of table.rows)insert.run(...table.columns.map(c=>row[c.name]));}
  const policy=installReadOnlyAuthorizer(db,data),statement=db.prepare(query);statement.setReadBigInts(true);const columns=statement.columns().map(c=>c.name);need(columns.length>0&&columns.length<=SQL_LIMITS.maxColumns,'ENGINE_SQL_RESULT_COLUMN_LIMIT');need(new Set(columns.map(column=>column.toLowerCase())).size===columns.length,'ENGINE_SQL_RESULT_COLUMN_COLLISION');const rows=[];let bytes=0;
  for(const row of statement.iterate()){need(rows.length<maxRows,'ENGINE_SQL_RESULT_ROW_LIMIT');const output=Object.fromEntries(Object.entries(row).map(([k,v])=>[k,jsonValue(v)]));bytes+=Buffer.byteLength(JSON.stringify(output));need(bytes<=SQL_LIMITS.maxResultBytes,'ENGINE_SQL_RESULT_SIZE_LIMIT');rows.push(output);}
  const sqlHash=createHash('sha256').update(query).digest('hex');return ownResult({status:'ok',columns,rows,rowCount:rows.length,truncated:false,sqlHash,policy:{kind:policy.policy,tables:policy.tables},provenance:{kind:'SQL_AUTHORIZER_PROVENANCE_V1',sqlHash,...policy.provenance(),aggregation:inspectAggregateShape(query)}});
 }catch(error){if(/^ENGINE_[A-Z0-9_]+$/.test(error.code??''))throw error;throw fail('ENGINE_SQL_QUERY_REJECTED');}finally{db.close();}
}
