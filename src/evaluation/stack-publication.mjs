/** Reversible, metadata-only publication projection. Original reports and their
 * numeric observations remain immutable; only the model role field is renamed. */
import {createHash} from 'node:crypto';
import {assertNightMetadata} from './overnight-io.mjs';
import {assertEngineStudyMetadata} from './engine-study.mjs';
const need=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const canonical=value=>Buffer.from(JSON.stringify(value,null,2)+'\n');
const modelId=value=>typeof value==='string'&&/^[a-z][a-z0-9_.-]{0,63}:[a-z0-9][a-z0-9_.-]{0,63}$/i.test(value);
function renameRole(report,from,to){
 need(report&&typeof report==='object'&&!Array.isArray(report)&&report.models&&typeof report.models==='object'&&!Array.isArray(report.models)&&Object.keys(report.models).sort().join(',')==='google,meta','STACK_PUBLICATION_REPORT_INVALID');
 const copy=structuredClone(report);
 copy.models=Object.fromEntries(Object.entries(copy.models).map(([lens,model])=>{
  need(model&&typeof model==='object'&&!Array.isArray(model)&&Object.hasOwn(model,from)&&!Object.hasOwn(model,to)&&modelId(model[from]),'STACK_PUBLICATION_MODEL_ROLE_INVALID');
  return[lens,Object.fromEntries(Object.entries(model).map(([key,value])=>[key===from?to:key,value]))];
 }));return copy;
}
export function restoreStackPublication(wrapper){
 need(wrapper&&typeof wrapper==='object'&&!Array.isArray(wrapper)&&Object.keys(wrapper).sort().join(',')==='originalReportSha256,projection,report'&&wrapper.projection==='MODEL_ROLE_FIELD_RENAME_ONLY'&&/^[a-f0-9]{64}$/.test(wrapper.originalReportSha256??''),'STACK_PUBLICATION_WRAPPER_INVALID');
 assertNightMetadata(wrapper);assertEngineStudyMetadata(wrapper);
 const bytes=canonical(renameRole(wrapper.report,'answerModel','answer'));
 need(hash(bytes)===wrapper.originalReportSha256,'STACK_PUBLICATION_REVERSE_HASH_MISMATCH');return bytes;
}
export function projectStackPublication(input){
 const bytes=Buffer.isBuffer(input)?input:Buffer.from(input);let report;
 try{report=JSON.parse(bytes.toString('utf8'));}catch{need(false,'STACK_PUBLICATION_REPORT_JSON_INVALID');}
 // No formatting metadata or original content is hidden inside the wrapper.
 // The original generator's canonical format must round-trip byte for byte.
 need(canonical(report).equals(bytes),'STACK_PUBLICATION_ORIGINAL_FORMAT_NOT_REVERSIBLE');
 const wrapper={originalReportSha256:hash(bytes),projection:'MODEL_ROLE_FIELD_RENAME_ONLY',report:renameRole(report,'answer','answerModel')};
 need(restoreStackPublication(wrapper).equals(bytes),'STACK_PUBLICATION_REVERSE_HASH_MISMATCH');return wrapper;
}
