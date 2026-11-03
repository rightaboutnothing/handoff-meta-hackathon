/** Private, source-bound detector view only. Never an outgoing replacement. */
import {authenticatedJsonStringFields} from './source-contact-spans.mjs';
import {sha256} from '../rag/receipts.mjs';
const fail=code=>Object.assign(Error(code),{code});
const prefix=(path,base)=>path.length>base.length&&base.every((part,index)=>path[index]===part)&&path[base.length]==='$json';
export function finalPreparedScalarView(source){
 if(typeof source!=='string')throw fail('SPAN_FINAL_VIEW_INVALID');
 const fields=authenticatedJsonStringFields(source),leaves=fields.filter(field=>!fields.some(other=>prefix(other.path,field.path)));
 if(!leaves.length)return null;if(leaves.length>256)throw fail('SPAN_FINAL_VIEW_LIMIT');
 let text='';const bindings=[];
 for(const field of leaves){
  const label=JSON.stringify(field.path)+': ',start=text.length+label.length;text+=label+field.value+'\n';
  bindings.push({viewStart:start,viewEnd:start+field.value.length,sourceStart:field.start,sourceEnd:field.end,boundaries:[...field.boundaries]});
 }
 if(Buffer.byteLength(text)>65536)throw fail('SPAN_FINAL_VIEW_LIMIT');
 return Object.freeze({sourceHash:sha256(source),text,textHash:sha256(text),fieldCount:leaves.length,bindings});
}
/** Every detector finding must still identify exact original source bytes.
 * A non-mappable positive is a BLOCK, never an ignored false positive. */
export function finalPreparedViewFinding(source,view,finding){
 if(view?.sourceHash!==sha256(source)||view.textHash!==sha256(view.text)||!Number.isSafeInteger(finding?.start)||!Number.isSafeInteger(finding?.end)||finding.start<0||finding.end<=finding.start||view.text.slice(finding.start,finding.end)!==finding.value)throw fail('SPAN_FINAL_VIEW_BINDING_INVALID');
 const field=view.bindings.find(row=>row.viewStart<=finding.start&&row.viewEnd>=finding.end);if(!field)throw fail('SPAN_FINAL_VIEW_SOURCE_AMBIGUOUS');
 const start=field.boundaries[finding.start-field.viewStart],end=field.boundaries[finding.end-field.viewStart];
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||source.slice(start,end)!==finding.value)throw fail('SPAN_FINAL_VIEW_SOURCE_AMBIGUOUS');
 return{start,end,value:finding.value,type:finding.type};
}
