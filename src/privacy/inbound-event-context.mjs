import {hasAttributedPrivateLabel} from './inbound-private-attribution.mjs';

/** Pure inbound public-event role proof, developed on synthetic chronology
 * cases. It grants no release or dispatch authority; the caller must verify
 * the private owner binding and run all existing privacy and Guard checks. */
const privateLabels=/\b(?:dob|date\s+of\s+birth|birth[\s_-]*date|born|private|personal|patient|customer|employee|contact|postal\s*code|post\s*code|zip\s*code|address|phone|telephone|mobile|email|passport|medicare|tfn|ssn|nhs|nino|itin|aadhaar|iban|credential|(?:account|national|tax)\s*(?:id|number)|(?:credit|payment|debit)\s*card)\b|生年月日|郵便番号|住所/i;
const family=/\b(?:my|our|your|his|her|their)\b[^\n.!?]{0,60}\b(?:father|mother|parent|child|son|daughter|relative|family|husband|wife|partner|friend|colleague|grandmother|grandfather)\b/i;
const chronology=/\b(?:when|date|year)\b/i;
const explanatoryInquiry=/\b(?:what|why|how|describe|explain)\b/i;
const onset=/\b(?:begin|began|begins|beginning|start|started|onset|outbreak)\b/i;
const historical=/\b(?:historical|history|chronology|timeline)\b/i;
const namedWar=/\b(?:World\s+War\s+(?:I{1,3}|[12])|the\s+[A-Z][A-Za-z'’ -]{1,64}\s+War)\b/;
const businessMetaphor=/\b(?:sales|marketing|business|corporate|pricing|brands?|workplace|office|teams?|departments?|budgets?|clients?|competitors?|churn|salaries|hiring)\b|\bwar\s+(?:on|against)\s+(?:costs?|waste|churn|expenses?)\b/i;
const militaryEvent=/\b(?:attack(?:ed)?|bomb(?:ed|ing|ardment)|invad(?:ed|ing)|invasion|offensive|military\s+(?:operation|assault|campaign))\b/i;
const retain=reason=>({action:'RETAIN_PII',reason});
export function assessPublicWarOnsetDate({question,response,finding}={}){
 if(typeof question!=='string'||typeof response!=='string'||!Number.isSafeInteger(finding?.start)||!Number.isSafeInteger(finding?.end)||finding.start<0||finding.end<=finding.start||finding.end>response.length||finding.value!==response.slice(finding.start,finding.end))return retain('INVALID_ROLE_EVIDENCE');
 if(finding.source!=='original'||finding.validity!=='format'||!['DATE_OF_BIRTH','DOB','BIRTH_DATE'].includes(finding.type))return retain('NONFORMAT_OR_NONORIGINAL_DATE');
 if(privateLabels.test(question)||hasAttributedPrivateLabel(response,finding)||family.test(question)||family.test(response)||/\b(?:my|our|your)\b/i.test(question)||businessMetaphor.test(question))return retain('EXPLICIT_PRIVATE_ROLE');
 const named=namedWar.test(question),dateInquiry=chronology.test(question),explanatory=named&&explanatoryInquiry.test(question);
 if(!/\bwar\b/i.test(question)||!onset.test(question)||!dateInquiry&&!explanatory||!historical.test(question)&&!named)return retain('PUBLIC_WAR_ONSET_NOT_PROVEN');
 const before=response.slice(0,finding.start),after=response.slice(finding.end),start=Math.max(before.lastIndexOf('.'),before.lastIndexOf('!'),before.lastIndexOf('?'),before.lastIndexOf('\n'))+1,ending=after.search(/[.!?\n]/),end=ending<0?response.length:finding.end+ending;
 const sentence=response.slice(start,end);
 if(!militaryEvent.test(sentence))return retain('RESPONSE_MILITARY_EVENT_NOT_PROVEN');
 return{action:'PRESERVE_PUBLIC_FORMAT',reason:'PUBLIC_WAR_ONSET_MILITARY_EVENT_DATE',preserveBytes:true};
}
