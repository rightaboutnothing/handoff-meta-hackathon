import {createHash} from 'node:crypto';

// This module does no detection, inference, I/O, normalization or dispatch.
// Callers must establish that each supplied span is genuinely personal data.
// Generic numbers, dates, proper nouns and business/scientific entities are
// deliberately absent. Country-specific checks remain in the detector layer.
const records=new WeakMap();
const digest=value=>createHash('sha256').update(value).digest('hex');
const fail=code=>Object.assign(new Error(code),{code});
const roles=new Map();
const add=(role,types)=>types.forEach(type=>roles.set(type,role));
add('PERSON',['PERSON','PERSON_NAME','FULL_NAME','FIRST_NAME','LAST_NAME']);
add('EMAIL',['EMAIL','EMAIL_ADDRESS']);
add('PHONE',['PHONE','PHONE_NUMBER']);
add('ADDRESS',['ADDRESS','STREET_ADDRESS','LABELED_ADDRESS','POSTAL_ADDRESS','JP_ADDRESS']);
add('DOB',['DOB','DATE_OF_BIRTH','BIRTH_DATE']);
add('POSTCODE',['POSTCODE','POSTAL_CODE','ZIP_CODE','AU_POSTCODE','US_ZIP','GB_POSTCODE','JP_POSTAL','DE_POSTCODE','FR_POSTCODE','ES_POSTCODE','IT_POSTCODE','CA_POSTCODE','IN_POSTCODE']);
add('IP',['IP_ADDRESS']);
add('PAYMENT_CARD',['PAYMENT_CARD','CREDIT_CARD','CREDIT_CARD_NUMBER']);
add('IBAN',['IBAN']);
add('IDENTIFIER',['SOURCE_CONTACT_LABEL','PASSPORT_NUMBER','DRIVER_LICENCE','DRIVER_LICENSE','AU_TFN','AU_TFN_LEGACY_8','AU_MEDICARE','AU_ABN','US_SSN','US_ITIN','GB_NINO','GB_NHS','JP_MY_NUMBER','DE_TAX_ID','DE_VAT','DE_ID_CARD','FR_NIR','FR_VAT','FR_CNI','ES_DNI','ES_NIE','ES_VAT','IT_FISCAL_CODE','IT_VAT','CA_SIN','IN_AADHAAR','IN_PAN']);

export const PII_SPAN_PRESERVATION_VERSION='pii-spans-exact-v1';
export const PII_SPAN_ALLOWED_TYPES=Object.freeze([...roles.keys()].sort());

export function piiSpanRole(type){
 if(typeof type!=='string'||type!==type.trim())throw fail('PII_SPAN_TYPE_INVALID');
 const base=type.toUpperCase().replace(/_LABELED_INVALID$/,'');
 const role=roles.get(base);if(!role)throw fail('PII_SPAN_TYPE_NOT_PERSONAL');return role;
}

function wellFormed(text){
 for(let index=0;index<text.length;index++){
  const unit=text.charCodeAt(index);
  if(unit>=0xd800&&unit<=0xdbff){const next=text.charCodeAt(++index);if(!(next>=0xdc00&&next<=0xdfff))return false;}
  else if(unit>=0xdc00&&unit<=0xdfff)return false;
 }
 return true;
}
function boundary(text,offset){return offset===0||offset===text.length||!(text.charCodeAt(offset-1)>=0xd800&&text.charCodeAt(offset-1)<=0xdbff&&text.charCodeAt(offset)>=0xdc00&&text.charCodeAt(offset)<=0xdfff);}
const word=char=>typeof char==='string'&&/^[\p{L}\p{N}\p{M}_]$/u.test(char);
function partialToken(text,start,end){
 const before=Array.from(text.slice(0,start)).at(-1),first=Array.from(text.slice(start,end))[0],last=Array.from(text.slice(start,end)).at(-1),after=Array.from(text.slice(end))[0];
 return word(before)&&word(first)||word(last)&&word(after);
}
function recordFor(plan){const value=records.get(plan);if(!value)throw fail('PII_SPAN_PLAN_REQUIRED');return value;}
function publicSpan(span){return{start:span.start,end:span.end};}
function copyMapping(record){return record.mapping.map(item=>({token:item.token,value:item.value,type:item.type,start:item.start,end:item.end,occurrences:item.occurrences.map(publicSpan)}));}

/** Offsets are half-open. UTF-16 is the explicit JavaScript default; Python
 * code-point offsets must opt in. Values, when supplied, must match exactly.
 * Ambiguous overlaps fail closed; identical same-role detections deduplicate.
 * The opaque plan exposes counts/hashes, never private values or source text. */
export function createPiiSpanPlan(original,findings,{offsetUnit='utf16'}={}){
 if(typeof original!=='string'||!wellFormed(original))throw fail('PII_SPAN_SOURCE_INVALID');
 if(!Array.isArray(findings)||!['utf16','codepoint'].includes(offsetUnit))throw fail('PII_SPAN_INPUT_INVALID');
 const points=[0];if(offsetUnit==='codepoint')for(const char of original)points.push(points.at(-1)+char.length);
 const spans=findings.map(finding=>{
  if(!finding||typeof finding!=='object'||Array.isArray(finding)||!Number.isSafeInteger(finding.start)||!Number.isSafeInteger(finding.end)||finding.start<0||finding.start>=finding.end)throw fail('PII_SPAN_OFFSETS_INVALID');
  if(finding.source==='decoded')throw fail('PII_SPAN_DECODED_OFFSETS_UNSUPPORTED');
  const role=piiSpanRole(finding.type),start=offsetUnit==='codepoint'?points[finding.start]:finding.start,end=offsetUnit==='codepoint'?points[finding.end]:finding.end;
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||end>original.length||!boundary(original,start)||!boundary(original,end))throw fail('PII_SPAN_OFFSETS_INVALID');
  const value=original.slice(start,end);if(!value.trim()||Object.hasOwn(finding,'value')&&finding.value!==value)throw fail('PII_SPAN_VALUE_MISMATCH');
  if(partialToken(original,start,end))throw fail('PII_SPAN_PARTIAL_TOKEN');
  return{start,end,role,type:finding.type.toUpperCase(),value};
 }).sort((a,b)=>a.start-b.start||a.end-b.end||a.role.localeCompare(b.role));
 const unique=[];
 for(const span of spans){const previous=unique.at(-1);if(previous&&previous.start===span.start&&previous.end===span.end&&previous.role===span.role)continue;if(previous&&span.start<previous.end)throw fail('PII_SPAN_OVERLAP');unique.push(span);}
 const mapping=[],byValue=new Map(),next=new Map();
 for(const span of unique){
  const key=JSON.stringify([span.role,span.value]);let item=byValue.get(key);
  if(!item){let ordinal=next.get(span.role)??1,token;do{token=`[${span.role}_${ordinal++}]`;}while(original.includes(token)||mapping.some(entry=>entry.token===token));next.set(span.role,ordinal);item={token,value:span.value,type:span.type,start:span.start,end:span.end,occurrences:[]};byValue.set(key,item);mapping.push(item);}
  item.occurrences.push(publicSpan(span));span.token=item.token;
 }
 const segments=[],expectedTokens=[];let previous=0,text='';
 for(const span of unique){const segment=original.slice(previous,span.start);segments.push(segment);expectedTokens.push(span.token);text+=segment+span.token;previous=span.end;}
 segments.push(original.slice(previous));text+=segments.at(-1);
 const plan=Object.freeze({version:PII_SPAN_PRESERVATION_VERSION,sourceHash:digest(original),spanCount:unique.length,placeholderCount:mapping.length,duplicateDetections:spans.length-unique.length,nonPiiHash:digest(JSON.stringify(segments))});
 records.set(plan,{original,spans:unique,mapping,segments,expectedTokens,text});return plan;
}

/** PRIVATE return value. Local token vaults may encrypt localMapping; never
 * put this object in public logs, receipts, cloud requests or UI telemetry. */
export function renderPiiSpanPlan(plan){const record=recordFor(plan);return{text:record.text,localMapping:copyMapping(record)};}

/** A candidate may replace exactly the detected spans and nothing else.
 * Comparing arrays of exact non-PII segments avoids sentinel collisions and
 * preserves newlines, Unicode composition, whitespace, code and MC labels. */
export function checkPiiSpanPreservation(plan,candidate){
 const record=recordFor(plan),base={valid:false,nonPiiExact:false,placeholdersExact:false,expectedSpans:record.spans.length};
 if(typeof candidate!=='string'||!wellFormed(candidate))return{...base,code:'PII_SPAN_CANDIDATE_INVALID'};
 if(!record.mapping.length){const exact=candidate===record.original;return{...base,valid:exact,nonPiiExact:exact,placeholdersExact:true,code:exact?null:'PII_SPAN_NON_PII_CHANGED'};}
 const tokens=[],segments=[];let position=0;
 while(position<candidate.length){let bestIndex=-1,bestToken=null;for(const item of record.mapping){const index=candidate.indexOf(item.token,position);if(index!==-1&&(bestIndex===-1||index<bestIndex)){bestIndex=index;bestToken=item.token;}}if(bestIndex===-1)break;segments.push(candidate.slice(position,bestIndex));tokens.push(bestToken);position=bestIndex+bestToken.length;}
 segments.push(candidate.slice(position));
 const placeholdersExact=tokens.length===record.expectedTokens.length&&tokens.every((token,index)=>token===record.expectedTokens[index]),nonPiiExact=placeholdersExact&&segments.length===record.segments.length&&segments.every((segment,index)=>segment===record.segments[index]),valid=placeholdersExact&&nonPiiExact;
 return{...base,valid,nonPiiExact,placeholdersExact,code:valid?null:placeholdersExact?'PII_SPAN_NON_PII_CHANGED':'PII_SPAN_PLACEHOLDERS_CHANGED'};
}

/** Optional LLM candidates are suggestions only. Any added, removed or altered
 * non-PII byte uses the deterministic original-with-placeholders fallback.
 * This returns no release authority: an exact-text residual check is required. */
export function choosePiiSpanRewrite(plan,candidate){
 const record=recordFor(plan),candidateCheck=candidate===undefined?null:checkPiiSpanPreservation(plan,candidate),accepted=candidateCheck?.valid===true,text=accepted?candidate:record.text,finalCheck=checkPiiSpanPreservation(plan,text);
 if(!finalCheck.valid)throw fail('PII_SPAN_DETERMINISTIC_INTEGRITY_FAILURE');
 return{text,localMapping:copyMapping(record),method:candidate===undefined?'deterministic':accepted?'candidate':'deterministic_fallback',candidateCheck,finalCheck,textHash:digest(text)};
}

/** The detector adapter must bind this verdict to the exact selected text.
 * Unknown, inconsistent, stale, unsafe or failed checks never pass. */
export function checkPiiSpanResidual(plan,text,verdict){
 const preservation=checkPiiSpanPreservation(plan,text);if(!preservation.valid)return{valid:false,code:preservation.code};
 if(!verdict||typeof verdict!=='object'||Array.isArray(verdict)||verdict.textHash!==digest(text))return{valid:false,code:'PII_SPAN_RESIDUAL_BINDING_INVALID'};
 if(verdict.available!==true||verdict.passed!==true||verdict.decoded!==true||verdict.failClosed===true||verdict.limitsExceeded===true||verdict.status!==undefined&&verdict.status!=='ok'||verdict.findingsCount!==0||verdict.knownValueLeaks!==0||Array.isArray(verdict.findings)&&verdict.findings.length>0)return{valid:false,code:'PII_SPAN_RESIDUAL_BLOCKED'};
 return{valid:true,code:null};
}
