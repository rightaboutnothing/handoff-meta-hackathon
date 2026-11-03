import {lstat,readFile,realpath} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {parse} from 'csv-parse/sync';
import ExcelJS from 'exceljs';
import {extractDocument} from '../rag/documents.mjs';
import {sqlIdentifier,normalizeSqlTables} from './sql-policy.mjs';
const fail=code=>Object.assign(Error(code),{code});
const need=(value,code)=>{if(!value)throw fail(code);};
const supported=new Set(['.csv','.xlsx','.pdf','.txt','.md','.docx']);
const safeName=(value,prefix)=>{let name=value.normalize('NFKC').replace(/[^A-Za-z0-9_]/g,'_').replace(/_+/g,'_').slice(0,58);if(!/^[A-Za-z_]/.test(name))name=prefix+'_'+name;if(/^sqlite_/i.test(name))name='data_'+name;return name||prefix;};
/** Lexical denial precedes lstat/open, so protected corpus and credential
 * paths cannot be made readable merely by selecting them in the app. */
export function validateSelectedPath(file){
 need(typeof file==='string'&&file.length>0&&file.length<4096&&!file.includes('\0'),'ENGINE_FILE_ARGUMENT_INVALID');const absolute=path.resolve(file),parts=absolute.replaceAll('\\','/').toLowerCase().split('/'),base=path.basename(absolute);
 need(!/^\.env(?:\.|$)/i.test(base)&&!/[.](?:key|pem|p12|pfx)$/i.test(base),'ENGINE_FILE_CREDENTIAL_PATH_DENIED');
 need(!parts.some(part=>['.git','.codex','.aws','.cache','.logs','test-data','handoff-private'].includes(part)),'ENGINE_FILE_PROTECTED_PATH_DENIED');
 need(!/(?:^|[-_.])(?:gpqa|strongreject|jailbreak|attacks?|attackset|corpus|pii-suite|privacy-suite)(?:[-_.]|$)/i.test(base),'ENGINE_FILE_PROTECTED_DATASET_DENIED');return absolute;
}
export async function canonicalSelectedFile(file){
 const absolute=validateSelectedPath(file);let cursor=absolute;
 for(;;){const stat=await lstat(cursor);need(!stat.isSymbolicLink(),'ENGINE_FILE_SYMLINK_DENIED');const parent=path.dirname(cursor);if(parent===cursor)break;cursor=parent;}
 const actual=await realpath(absolute),stat=await lstat(actual);need(stat.isFile(),'ENGINE_FILE_REGULAR_REQUIRED');need(supported.has(path.extname(actual).toLowerCase()),'ENGINE_FILE_FORMAT_UNSUPPORTED');need(stat.size<=20*1024*1024,'ENGINE_FILE_SIZE_LIMIT');return{absolutePath:actual,file:path.basename(actual),sizeBytes:stat.size};
}
function tableFromRows(name,rows,source){
 need(Array.isArray(rows)&&rows.length<=50000,'ENGINE_FILE_ROW_LIMIT');const headers=[...new Set(rows.flatMap(row=>Object.keys(row)))];need(headers.length>0&&headers.length<=100,'ENGINE_FILE_COLUMNS_INVALID');const columns=[],used=new Set(),mapping=new Map();
 for(const header of headers){const column=safeName(header,'column');need(!used.has(column.toLowerCase()),'ENGINE_FILE_COLUMN_COLLISION');used.add(column.toLowerCase());mapping.set(header,column);const values=rows.map(r=>r[header]).filter(v=>v!==null&&v!==undefined&&v!=='');const numeric=values.length>0&&values.every(v=>typeof v==='number'&&Number.isFinite(v)||typeof v==='string'&&/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(v)&&Number.isFinite(Number(v))&&(!Number.isInteger(Number(v))||Number.isSafeInteger(Number(v))));columns.push({name:column,type:numeric?(values.every(v=>Number.isSafeInteger(Number(v)))?'INTEGER':'REAL'):'TEXT'});}
 const normalized=rows.map(row=>Object.fromEntries(headers.map(header=>{const column=mapping.get(header),type=columns.find(c=>c.name===column).type,value=row[header];need(value===null||value===undefined||typeof value==='string'||typeof value==='number'||typeof value==='boolean','ENGINE_FILE_COMPLEX_CELL_DENIED');return[column,value===undefined||value===''?null:type==='TEXT'&&value!==null?String(value):value===null?null:Number(value)];})));
 return{name,columns,rows:normalized,source};
}
/** Paths are selected by the user/trusted host, never invented by model SQL. */
export async function loadSelectedFiles(paths,{maxFiles=20,maxTotalBytes=50*1024*1024,tableNames={}}={}){
 need(Array.isArray(paths)&&paths.length>0&&paths.length<=maxFiles&&maxFiles<=20,'ENGINE_FILE_COUNT_INVALID');const tables=[],documents=[],sources=[],seen=new Set(),names=new Set();let bytes=0;
 for(const requested of paths){const selected=await canonicalSelectedFile(requested);need(!seen.has(selected.absolutePath.toLowerCase()),'ENGINE_FILE_DUPLICATE');seen.add(selected.absolutePath.toLowerCase());bytes+=selected.sizeBytes;need(bytes<=maxTotalBytes,'ENGINE_FILE_TOTAL_SIZE_LIMIT');const buffer=await readFile(selected.absolutePath);need(buffer.length===selected.sizeBytes,'ENGINE_FILE_CHANGED_DURING_READ');const hash=createHash('sha256').update(buffer).digest('hex'),source={file:selected.file,hash},extension=path.extname(selected.file).toLowerCase();
  const name=tableNames[selected.absolutePath]??tableNames[requested]??safeName(path.basename(selected.file,extension),'table');sqlIdentifier(name);need(!names.has(name.toLowerCase()),'ENGINE_FILE_TABLE_COLLISION');names.add(name.toLowerCase());
  if(extension==='.csv'){const rows=parse(buffer,{columns:true,bom:true,skip_empty_lines:true,relax_column_count:false});tables.push(tableFromRows(name,rows,source));}
  else if(extension==='.xlsx'){const book=new ExcelJS.Workbook();await book.xlsx.load(buffer);need(book.worksheets.length===1,'ENGINE_FILE_XLSX_SINGLE_SHEET_REQUIRED');const sheet=book.worksheets[0];need(sheet.rowCount<=50001&&sheet.columnCount<=100,'ENGINE_FILE_ROW_LIMIT');const headers=sheet.getRow(1).values.slice(1);need(headers.every(h=>typeof h==='string'&&h.trim())&&new Set(headers).size===headers.length,'ENGINE_FILE_XLSX_HEADERS_INVALID');const rows=[];sheet.eachRow((row,index)=>{if(index===1)return;const out={};for(let c=0;c<headers.length;c++){const value=row.getCell(c+1).value;need(value===null||['string','number','boolean'].includes(typeof value),'ENGINE_FILE_XLSX_FORMULA_OR_COMPLEX_CELL_DENIED');out[headers[c]]=value;}rows.push(out);});tables.push(tableFromRows(name,rows,source));}
  else{const units=await extractDocument(selected.absolutePath);need(createHash('sha256').update(await readFile(selected.absolutePath)).digest('hex')===hash,'ENGINE_FILE_CHANGED_DURING_PARSE');const rows=units.map(unit=>({file:selected.file,location:unit.location,text:unit.text}));documents.push(...units.map(unit=>({...unit,source})));tables.push(tableFromRows(name,rows,source));}
  sources.push({...source,absolutePath:selected.absolutePath,sizeBytes:selected.sizeBytes,tableName:name});
 }
 normalizeSqlTables(tables);return{tables,documents,sources,schema:tables.map(table=>({name:table.name,columns:table.columns,rowCount:table.rows.length,sourceHash:table.source.hash}))};
}
