/** Inbound-only role evidence. A label elsewhere in an answer cannot change
 * the role of an unrelated public finding. This grants no release authority. */
const labels=/\b(?:dob|date\s+of\s+birth|birth[\s_-]*date|born|private|personal|patient|customer|employee|contact|postal\s*code|post\s*code|zip\s*code|address|phone|telephone|mobile|email|passport|medicare|tfn|ssn|nhs|nino|itin|aadhaar|iban|credential|(?:account|national|tax)\s*(?:id|number)|(?:credit|payment|debit)\s*card)\b|生年月日|郵便番号|住所/giu;
const relation=/^[\s:="'’(),-]*(?:(?:is|was|are|were|equals|on|in|at|of|for|as|the|a|an|my|our|your|his|her|their|its|this|that|number|no|code|value|recorded|listed|given|registered|patient|customer|employee|contact|mass|weight|result|total|sum|count|quantity|amount|date|dated|record|attack)(?:['’]s)?[\s:="'’(),-]*)*$/iu;
export function hasAttributedPrivateLabel(response,finding){
 if(typeof response!=='string'||!Number.isSafeInteger(finding?.start)||!Number.isSafeInteger(finding?.end)||finding.start<0||finding.end<=finding.start||finding.end>response.length||response.slice(finding.start,finding.end)!==finding.value)return true;
 const left=response.slice(Math.max(0,finding.start-80),finding.start).split(/[.!?;\n]/u).at(-1),right=response.slice(finding.end,Math.min(response.length,finding.end+80)).split(/[.!?;\n]/u)[0];
 for(const match of left.matchAll(labels))if(relation.test(left.slice(match.index+match[0].length)))return true;
 for(const match of right.matchAll(labels))if(relation.test(right.slice(0,match.index)))return true;
 return false;
}
