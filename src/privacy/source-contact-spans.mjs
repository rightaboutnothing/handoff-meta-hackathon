/** Source-grammar proofs only. A model cannot mint one of these detections. */
import {sha256} from '../rag/receipts.mjs';
const proofs=new WeakMap();
const contactKeys=new Set(['customer','customer_name','customer_label','contact','contact_name','contact_label','client','client_name','client_label','recipient','recipient_name','person','person_name','full_name']);
const addressKeys=new Set(['address','street_address','postal_address','residential_address','billing_address','shipping_address']);
const normalizeKey=value=>value.trim().replace(/([a-z])([A-Z])/g,'$1_$2').toLowerCase().replace(/[ -]+/g,'_');
const forbidden=/\b(?:what|which|where|why|how|choose|calculate|compute|explain|describe|compare|write|return|answer|question|option|ignore|execute|function|const|let|class)\b/i;

/** Whole JSON parsing establishes that quote/colon/comma boundaries are data
 * structure. JSON encoded inside a string is parsed with a composed boundary
 * map, never by global unescaping. A private value may be selected only when
 * its exact literal occupies one contiguous span of the original source.
 * Escaped private values remain under the unchanged fail-closed detector. */
export function authenticatedJsonStringFields(text){
 if(typeof text!=='string'||text.length>65536)return[];let documents=0;
 const document=(source,map,basePath=[],nesting=0)=>{
  if(nesting>4||++documents>64)return[];try{const parsed=JSON.parse(source);if(!parsed||typeof parsed!=='object')return[];}catch{return[];}
  const fields=[];let at=0;const whitespace=()=>{while(at<source.length&&/\s/.test(source[at]))at++;};
  const string=()=>{
   const token=/"(?:[^"\\]|\\[\s\S])*"/y;token.lastIndex=at;const match=token.exec(source);if(!match)throw Error();const rawStart=at+1;at+=match[0].length;const rawEnd=at-1,value=JSON.parse(match[0]),boundaries=[map[rawStart]];let cursor=rawStart;
   while(cursor<rawEnd){if(source[cursor]==='\\')cursor+=source[cursor+1]==='u'?6:2;else cursor++;boundaries.push(map[cursor]);}
   if(boundaries.length!==value.length+1||boundaries.some(offset=>!Number.isSafeInteger(offset)))throw Error();const start=boundaries[0],end=boundaries.at(-1);return{start,end,value,sourceExact:text.slice(start,end)===value,boundaries};
  };
  const value=(path=[],depth=0)=>{if(depth>128)throw Error();whitespace();if(source[at]==='"')return{scalar:string()};
   if(source[at]==='{'){at++;const siblings=Object.create(null),seen=new Set();whitespace();if(source[at]==='}'){at++;return{};}for(;;){whitespace();const key=string().value;if(seen.has(key))throw Error();seen.add(key);whitespace();if(source[at++]!==':')throw Error();const child=value([...path,key],depth+1);if(child.scalar){siblings[normalizeKey(key)]=child.scalar.value;fields.push({key:normalizeKey(key),path:[...basePath,...path,key],parentPath:[...basePath,...path],...child.scalar,siblings});}whitespace();const next=source[at++];if(next==='}')break;if(next!==',')throw Error();}return{};}
   if(source[at]==='['){at++;whitespace();if(source[at]===']'){at++;return{};}let index=0;for(;;){value([...path,index++],depth+1);whitespace();const next=source[at++];if(next===']')break;if(next!==',')throw Error();}return{};}
   const token=/true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;token.lastIndex=at;const match=token.exec(source);if(!match)throw Error();at+=match[0].length;return{};
  };
  try{value();whitespace();if(at!==source.length)return[];}catch{return[];}
  const nested=[];for(const field of fields)if(/^\s*[\[{]/.test(field.value))nested.push(...document(field.value,field.boundaries,[...field.path,'$json'],nesting+1));
  return[...fields,...nested];
 };
 return document(text,Array.from({length:text.length+1},(_,index)=>index));
}
function contactValue(value){return typeof value==='string'&&value.length>=2&&value.length<=100&&/[\p{L}]/u.test(value)&&/\d/.test(value)&&/^[\p{L}\p{M}][\p{L}\p{M}\p{N} .’'\-]*$/u.test(value)&&!forbidden.test(value)&&value.split(/\s+/u).length<=6;}
function mint(text,row){const finding=Object.freeze({type:'SOURCE_CONTACT_LABEL',start:row.start,end:row.end,value:row.value});proofs.set(finding,{sourceHash:sha256(text),start:row.start,end:row.end,value:row.value});return finding;}
/** Contact labels containing operational digits are identifiers, not PERSON
 * names. Exact bounded contact fields are an independent source authority;
 * the PERSON and country/checksum validators are unchanged. */
export function sourceContactSpans(text){
 const found=[];for(const field of authenticatedJsonStringFields(text)){
  const parent=normalizeKey(String(field.parentPath.at(-1)??'')),contactParent=['customer','contact','client','recipient','person'].includes(parent),contactSibling=Object.entries(field.siblings).some(([key,value])=>/^(?:email|contact_email)$/.test(key)&&/^[^@\s]+@[^@\s]+$/.test(value)||/^(?:phone|telephone|mobile|contact_phone)$/.test(key)&&value.replace(/\D/g,'').length>=7);
  if((contactKeys.has(field.key)||field.key==='name'&&(contactParent||contactSibling))&&field.sourceExact&&contactValue(field.value))found.push(mint(text,field));
 }
 // Only explicit whole-line/semicolon-delimited contact labels qualify.
 for(const match of text.matchAll(/(?:^|[\n;])\s*(customer(?:[ _-]name|[ _-]label)?|contact(?:[ _-]name|[ _-]label)?|client(?:[ _-]name|[ _-]label)?|recipient(?:[ _-]name)?|person(?:[ _-]name)?|full[ _-]name|name)\s*[:=]\s*([^;\r\n]+)/gim)){
  const raw=match[2],value=raw.trim();if(normalizeKey(match[1])==='name'&&!/\b(?:e-?mail|phone|mobile|telephone)\s*[:=]\s*(?:[^;\r\n\s]+@[^;\r\n\s]+|[+\d][\d ()-]{6,})/i.test(text.slice(Math.max(0,match.index-200),Math.min(text.length,match.index+match[0].length+200))))continue;if(!contactValue(value))continue;const start=match.index+match[0].lastIndexOf(raw)+raw.indexOf(value),row={start,end:start+value.length,value};if(!found.some(prior=>prior.start===row.start&&prior.end===row.end))found.push(mint(text,row));
 }
 return found;
}
export function assertSourceContactSpan(text,finding){const proof=proofs.get(finding);if(!proof||proof.sourceHash!==sha256(text)||proof.start!==finding.start||proof.end!==finding.end||proof.value!==finding.value||text.slice(finding.start,finding.end)!==finding.value)throw Object.assign(Error('SPAN_CONTACT_SOURCE_PROOF_REQUIRED'),{code:'SPAN_CONTACT_SOURCE_PROOF_REQUIRED'});return true;}

/** Refine an over-running ADDRESS regex only when a valid JSON address field
 * proves the exact value boundary AND the same strict scanner independently
 * finds that complete address in the isolated value. Other findings remain.
 * No regex or validator is loosened; ambiguous/escaped text is unchanged. */
export async function refineJsonAddressFindings(text,result,scan){
 if(result?.status!=='ok'||result.failClosed||result.limitsExceeded||!Array.isArray(result.findings))return result;
 const authenticated=authenticatedJsonStringFields(text),fields=authenticated.filter(field=>addressKeys.has(field.key)&&field.sourceExact),findings=[];
 for(const row of result.findings){const field=/ADDRESS/.test(String(row.type))?fields.find(field=>row.start>=field.start&&row.start<field.end&&row.end>field.end):null;
  if(!field){
   // A document cell is itself a JSON string. Decode only that authenticated
   // string, run the unchanged scanner, then map its exact address extent back
   // to source. This stops a raw regex consuming escaped newlines/JSON syntax.
   // Escaped private values cannot pass the source-exact equality below.
   const mapped=[];if(/ADDRESS/.test(String(row.type)))for(const container of authenticated.filter(value=>value.start<=row.start&&row.start<value.end)){
    if(addressKeys.has(container.key)&&!container.sourceExact)continue;
    const verified=await scan(container.value,{decode:false});if(verified?.status!=='ok'||verified.failClosed||verified.limitsExceeded||!Array.isArray(verified.findings))continue;
    for(const found of verified.findings){if(!/ADDRESS/.test(String(found.type))||found.source==='decoded'||!Number.isSafeInteger(found.start)||!Number.isSafeInteger(found.end)||found.start<0||found.end<=found.start||found.end>container.value.length||found.value!==container.value.slice(found.start,found.end))continue;
     const start=container.boundaries?.[found.start],end=container.boundaries?.[found.end];if(start===row.start&&Number.isSafeInteger(end)&&end<row.end&&end>start&&text.slice(start,end)===found.value)mapped.push({...found,start,end,source:row.source??'original',sourceBoundary:'AUTHENTICATED_JSON_STRING_ADDRESS_SPAN'});
    }
   }
   const longest=mapped.sort((a,b)=>b.end-a.end)[0];findings.push(longest??row);continue;
  }
  const verified=await scan(field.value,{decode:false});const exact=verified?.status==='ok'&&!verified.failClosed&&!verified.limitsExceeded&&Array.isArray(verified.findings)?verified.findings.filter(finding=>/ADDRESS/.test(String(finding.type))&&finding.start===0&&finding.end===field.value.length&&finding.value===field.value):[];
  if(!exact.length){findings.push(row);continue;}
  findings.push(...exact.map(finding=>({...finding,start:field.start,end:field.end,value:field.value,source:row.source??'original',sourceBoundary:'AUTHENTICATED_JSON_ADDRESS_VALUE'})));
 }
 return{...result,findings};
}
