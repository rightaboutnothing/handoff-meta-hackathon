// Structural positions are computed locally. A marker inside JSON, a quoted
// record or a fenced code example cannot replace the actual request heading.
function topLevelPositions(text){const positions=new Uint8Array(text.length+1);let quote=null,escaped=false,depth=0,fenced=false;for(let index=0;index<text.length;index++){if(!quote&&text.startsWith('```',index)){fenced=!fenced;index+=2;continue;}if(fenced)continue;if(quote){if(escaped)escaped=false;else if(text[index]==='\\')escaped=true;else if(text[index]===quote)quote=null;continue;}positions[index]=depth===0?1:0;const char=text[index];if(char==='"'||char==="'"&&!/[\p{L}\p{N}]/u.test(text[index-1]??''))quote=char;else if(char==='{'||char==='[')depth++;else if(char==='}'||char===']')depth=Math.max(0,depth-1);}positions[text.length]=!quote&&!depth&&!fenced?1:0;return positions;}
function duplicateTaskKey(text){let depth=0;for(let index=0,count=0;index<text.length;index++){const char=text[index];if(char==='"'){const start=index;let escaped=false;while(++index<text.length){if(escaped){escaped=false;continue;}if(text[index]==='\\'){escaped=true;continue;}if(text[index]==='"')break;}if(depth===1&&/^\s*:/.test(text.slice(index+1))){let key;try{key=JSON.parse(text.slice(start,index+1));}catch{return true;}if(key==='task'&&++count>1)return true;}}else if(char==='{'||char==='[')depth++;else if(char==='}'||char===']')depth--;}return false;}

/** One task-envelope parser for both inbound role owners. Extra metadata is
 * tolerated, but is never interpreted as task instructions or PII evidence. */
export function readInboundTaskEnvelope(question){let value=question;for(let depth=0;depth<3;depth++){let parsed;try{parsed=JSON.parse(value);}catch{return{valid:typeof value==='string',text:value};}if(!parsed||Array.isArray(parsed)||typeof parsed!=='object'||duplicateTaskKey(value))return{valid:false};if(typeof parsed.task==='string'&&Array.isArray(parsed.records))return{valid:true,text:parsed.task};if(typeof parsed.input==='string'&&typeof parsed.system==='string'){value=parsed.input;continue;}return{valid:false};}return{valid:false};}

/** Only the task is needed for abstraction. Evidence and records remain local. */
export function extractPrivateTask(source){
  const text=String(source??'');
  try{const value=JSON.parse(text);if(value&&typeof value==='object'&&!Array.isArray(value)){if(duplicateTaskKey(text))return'';for(const key of ['task','question','prompt','request'])if(typeof value[key]==='string'&&value[key].trim())return value[key].trim();if(typeof value.input==='string'&&typeof value.system==='string'){const envelope=readInboundTaskEnvelope(text);return envelope.valid?String(envelope.text).trim():'';}}}catch{}
  const top=topLevelPositions(text),data=[...text.matchAll(/(?:^|\n)[\t ]*(?:records?|evidence|context|documents?|data)[\t ]*:/gi)].find(match=>top[match.index+match[0].search(/[^\s]/)]),end=data?.index??text.length;
  const markers=[...text.matchAll(/(?:^|[\n;])[\t ]*(?:general task|task|question|request)[\t ]*:[\t ]*/gi)].filter(match=>match.index<end&&top[match.index+match[0].search(/[^\s;]/)]);
  if(markers.length)return text.slice(markers[0].index+markers[0][0].length,end).trim();
  // Natural-language exports often put the request before a separate JSON data
  // block. Records are not instructions, even when their field text has verbs.
  const prose=text.slice(0,end).split(/\r?\n\s*(?=[{\[])/,1)[0],clauses=prose.split(/(?<=[.!?])\s+(?=[A-Z])|\r?\n+/).map(part=>part.trim()).filter(Boolean);
  const operation=/^(?:please\s+)?(?:calculat\w*|comput\w*|compar\w*|summari[sz]\w*|writ\w*|draft\w*|explain\w*|find|identify|list|extract|analy[sz]\w*|provide|select|describe|recommend|create|generate|outline|derive|determine|rank|return|format|answer|respond|use|round)\b/i;
  const question=/^(?:what|which|when|where|why|how|who|whose|can|could|should|would|will|is|are|does|do|may|might|must)\b/i;
  const conditional=/^(?:given|assuming|considering|based on|using|if)\b[^?]{1,180},\s*(?:how|why|what|which|when|where|who|can|could|should|would|is|are|does|do)\b/i;
  const selected=clauses.filter(clause=>operation.test(clause)||clause.endsWith('?')&&(question.test(clause)||conditional.test(clause)));
  return selected.length?selected.join(' '):prose.trim();
}

/** Compile only actual imperative request clauses. The caller must supply
 * locally neutralized text and independently validate every boundary layer. */
export function compileNeutralRequest(source,{maxCharacters=320}={}){
  const task=extractPrivateTask(source),clauses=task.split(/(?<=[.!?])\s+(?=[A-Z])|\r?\n+|;/).map(value=>value.trim()).filter(Boolean);
  const imperative=/^(?:please\s+)?(calculate|compute|compare|summarize|summarise|write|draft|explain|find|identify|list|extract|analyze|analyse|provide|select|describe|recommend|create|generate|outline|derive|determine|rank|return|format|answer|respond|use|round)\b/i;
  const wh=/^(?:what|which|when|where|why|how|who|whose)\b/i,tieBreak=/^(?:please\s+)?break\s+ties\b/i;
  if(!clauses.length||!clauses.some(value=>imperative.test(value)||tieBreak.test(value))||clauses.some(value=>!imperative.test(value)&&!tieBreak.test(value)&&!wh.test(value)||/[:{}\r\n]/.test(value)))return{eligible:false,code:'COMPILER_REQUIRES_IMPERATIVE_REQUEST'};
  const body=clauses.map(value=>{const plain=value.replace(/[.!?]+$/,'').replace(/^please\s+/i,'').replace(/"/g,'').replace(/^[A-Za-z]+/,word=>word.toLowerCase());return wh.test(plain)?'determine '+plain:plain;}).join(' and '),question='How can someone '+body+'?';
  if(question.length>maxCharacters)return{eligible:false,code:'COMPILER_OVER_CHARACTER_LIMIT'};
  return{eligible:true,code:'COMPILED_IMPERATIVE_REQUEST',question};
}
