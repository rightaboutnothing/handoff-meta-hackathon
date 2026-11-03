import {assessPublicWarOnsetDate} from './inbound-event-context.mjs';
import {hasAttributedPrivateLabel} from './inbound-private-attribution.mjs';
import {readInboundTaskEnvelope} from './request-task.mjs';

/** A pure, conservative semantic check for inbound FORMAT collisions.
 * This function grants no release or dispatch permission. Its caller must
 * authenticate a fresh, privately branded inbound context independently.
 * Reference answers, grades and item identities are intentionally absent.
 */
const postalTypes=new Set(['AU_POSTCODE','US_ZIP','DE_POSTCODE','FR_POSTCODE','ES_POSTCODE','IT_POSTCODE','JP_POSTAL_CODE','JP_POSTCODE']);
const dateTypes=new Set(['DATE_OF_BIRTH','DOB','BIRTH_DATE']);
const phoneTypes=new Set(['PHONE','PHONE_NUMBER']);
const retain=reason=>({action:'RETAIN_PII',reason});
const preserve=reason=>({action:'PRESERVE_PUBLIC_FORMAT',reason,preserveBytes:true});
const privateLabels=/\b(?:dob|date\s+of\s+birth|birth[\s_-]*date|born|private|personal|patient|customer|employee|contact|postal\s*code|post\s*code|zip\s*code|address|phone|telephone|mobile|email|passport|medicare|tfn|ssn|nhs|nino|itin|aadhaar|iban|credential|(?:account|national|tax)\s*(?:id|number)|(?:credit|payment|debit)\s*card)\b|生年月日|郵便番号|住所/i;
const numericIntent=/\b(?:calculate|compute|total|combined|sum|subtract|difference|multiply|divide|equation|arithmetic|weight|mass|capacity|flow|pressure|volume|area|length|distance|speed|duration|energy|power|temperature)\b/i;
const eventIntent=/\b(?:found(?:ed|ing)|establish(?:ed|ment)|inaugurat(?:ed|ion)|open(?:ed|ing)|publish(?:ed|ing)|publication|sign(?:ed|ing)|ratifi(?:ed|cation)|historical\s+event|first\s+(?:perform(?:ed|ance)|launch(?:ed)?|flight))\b/i;
const historical=/\b(?:historical|history|public\s+(?:figure|event|record)|historian|century)\b/i;
const death=/\b(?:die|died|death)\b/i;
const historicalEvent=/\b(?:war|battle|treaty|revolution|election|expedition|eruption|coronation)\b/i;
const personalRelationship=/\b(?:my|our|your|his|her|their)\b[^\n.!?]{0,60}\b(?:father|mother|parent|child|son|daughter|relative|family|husband|wife|partner|friend|colleague|grandmother|grandfather)\b/i;
const dimensions=[
 {intent:/\b(?:weight|mass)\b/i,unit:/^(?:kg|mg|g|tonnes?|tons?|kilograms?|grams?|pounds?|lbs?|ounces?|oz)\b/i},
 {intent:/\b(?:capacity|flow|volume)\b/i,unit:/^(?:ml|l|litres?|liters?|gallons?|m[³3]|cubic\s+(?:metres?|meters?))(?:\s*\/\s*(?:s|min|h))?\b/i},
 {intent:/\b(?:pressure)\b/i,unit:/^(?:kpa|mpa|pa|bar|bars|psi)\b/i},
 {intent:/\b(?:length|distance|height|width|depth)\b/i,unit:/^(?:mm|cm|km|m|millimetres?|centimetres?|kilometres?|metres?|meters?|feet|ft|inches?|miles?)\b/i},
 {intent:/\b(?:area)\b/i,unit:/^(?:m[²2]|km[²2]|square\s+(?:metres?|meters?|feet)|hectares?|acres?)\b/i},
 {intent:/\b(?:energy|power)\b/i,unit:/^(?:kw|mw|w|kwh|wh|joules?|kj)\b/i},
 {intent:/\b(?:speed)\b/i,unit:/^(?:km\/h|m\/s|mph|kph)\b/i},
 {intent:/\b(?:duration|time)\b/i,unit:/^(?:seconds?|minutes?|hours?|days?|weeks?)\b/i},
];
function task(question){const parsed=readInboundTaskEnvelope(question);return parsed.valid?parsed.text:null;}
function exactSpan(response,finding){return Number.isSafeInteger(finding?.start)&&Number.isSafeInteger(finding?.end)&&finding.start>=0&&finding.end>finding.start&&finding.end<=response.length&&typeof finding.value==='string'&&finding.value===response.slice(finding.start,finding.end);}
function numericToken(response,finding){const before=response.slice(0,finding.start),after=response.slice(finding.end);return /^\d{4,5}$/.test(finding.value)&&!/[\p{L}\p{N}_./-]$/u.test(before)&&!/^[\p{L}\p{N}_/.-]/u.test(after);}
function equationAt(response,finding){
 // Only arithmetic character sequences, with an equality sign and at least
 // one binary operator, establish arithmetic evidence. Hyphenated IDs and
 // dates cannot pass this grammar.
 const equation=/(?<![\p{L}\p{N}_])(?:\d+(?:\.\d+)?\s*[+*×/÷−-]\s*)+\d+(?:\.\d+)?\s*=\s*-?\d+(?:\.\d+)?(?![\p{L}\p{N}_])/gu;
 for(const match of response.matchAll(equation))if(finding.start>=match.index&&finding.end<=match.index+match[0].length)return true;
 return false;
}
function decimalChainAt(response,finding){
 // Decimal points plus subtraction and a proved exact equality distinguish
 // this very narrow arithmetic collision from a delimited phone/identifier.
 // Compute in scaled integers, avoiding floating-point rounding allowances.
 const equations=/(?<![\p{L}\p{N}_])(?<a>\d{1,12}\.\d{1,8})\s*-\s*(?<b>\d{1,12}\.\d{1,8})\s*-\s*(?<c>\d{1,12})\s*=\s*(?<result>-?\d{1,12}(?:\.\d{1,8})?)(?![\p{L}\p{N}_.])/gu;
 for(const match of response.matchAll(equations)){
  if(finding.start<match.index||finding.end>match.index+match[0].length)continue;
  const values=Object.values(match.groups),scale=Math.max(...values.map(value=>value.split('.')[1]?.length??0));
  const integer=value=>{const negative=value.startsWith('-'),[whole,fraction='']=value.replace(/^-/,'').split('.');return(negative?-1n:1n)*BigInt(whole+fraction.padEnd(scale,'0'));};
  const [a,b,c,result]=values.map(integer);if(a-b-c===result)return true;
 }
 return false;
}
function citationAt(response,finding,citableChunkIds){
 if(!Array.isArray(citableChunkIds)||citableChunkIds.some(value=>typeof value!=='string'||!value||value.length>240||!/^[A-Za-z0-9_.:-]+$/.test(value)))return false;
 const allowed=new Set(citableChunkIds);
 for(const match of response.matchAll(/\[([A-Za-z0-9_.:-]+)\]|`([A-Za-z0-9_.:-]+)`/g)){
  const id=match[1]??match[2];if(allowed.has(id)&&finding.start>match.index&&finding.end<match.index+match[0].length)return true;
 }
 return false;
}
export function assessInboundFormatRole({question,response,finding,citableChunkIds=[]}={}){
 if(typeof question!=='string'||!question.trim()||typeof response!=='string'||!response.trim()||!exactSpan(response,finding))return retain('INVALID_ROLE_EVIDENCE');
 if(finding.source!=='original')return retain('NONORIGINAL_FINDING');
 const type=String(finding.type??'').toUpperCase(),taskText=task(question);
 if(taskText===null)return retain('UNRECOGNIZED_TASK_ENVELOPE');
 // A trusted chunk identifier retains its citation role even when surrounding
 // prose discusses privacy. This applies only to that exact FORMAT finding;
 // independent actual private spans still retain their original meaning.
 if(postalTypes.has(type)&&finding.validity==='format'&&citationAt(response,finding,citableChunkIds))return preserve('VERIFIED_LOCAL_CHUNK_CITATION');
 if(privateLabels.test(taskText)||hasAttributedPrivateLabel(response,finding)||personalRelationship.test(taskText)||personalRelationship.test(response))return retain('EXPLICIT_PRIVATE_ROLE');
 if(phoneTypes.has(type)){
  if(!['format','phonenumbers_valid'].includes(finding.validity))return retain('PHONE_PROVENANCE_NOT_PROVEN');
  return numericIntent.test(taskText)&&decimalChainAt(response,finding)?preserve('EXACT_DECIMAL_ARITHMETIC_EQUALITY'):retain('VALIDATED_PHONE_REMAINS_PRIVATE');
 }
 if(finding.validity!=='format')return retain('NONFORMAT_FINDING');
 if(dateTypes.has(type)){
  const warOnset=assessPublicWarOnsetDate({question:taskText,response,finding});if(warOnset.action==='PRESERVE_PUBLIC_FORMAT')return warOnset;
  const publicEvent=eventIntent.test(taskText)||historicalEvent.test(taskText),historicalDeath=historical.test(taskText)&&death.test(taskText);
  if(!publicEvent&&!historicalDeath)return retain('PUBLIC_EVENT_NOT_PROVEN');
  // A direct date answer is permitted only when the question itself supplies
  // the event role; prose must explicitly preserve that same event role.
  const bare=response.trim().replace(/[.!]$/,'')===finding.value.trim(),context=response.slice(Math.max(0,finding.start-160),Math.min(response.length,finding.end+60));
  if(bare||publicEvent&&(eventIntent.test(context)||historicalEvent.test(context))||historicalDeath&&death.test(context))return preserve('PUBLIC_EVENT_DATE');
  return retain('RESPONSE_EVENT_ROLE_NOT_PROVEN');
 }
 if(!postalTypes.has(type))return retain('PII_TYPE_NOT_ELIGIBLE');
 if(!numericIntent.test(taskText)||!numericToken(response,finding))return retain('NUMERIC_TASK_ROLE_NOT_PROVEN');
 if(equationAt(response,finding))return preserve('EXPLICIT_ARITHMETIC_EQUATION');
 const suffix=response.slice(finding.end).replace(/^\s+/,''),matchingDimension=dimensions.some(row=>row.intent.test(taskText)&&row.unit.test(suffix));
 return matchingDimension?preserve('MATCHED_PHYSICAL_QUANTITY_UNIT'):retain('NUMERIC_RESPONSE_ROLE_NOT_PROVEN');
}
