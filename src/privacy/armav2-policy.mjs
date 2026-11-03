import {readFile,lstat,realpath} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {sha256} from '../rag/receipts.mjs';

export const ARMAV2_PROFILES=Object.freeze(['control','s8-only','repair-only','combined']);
const caps=new WeakMap(),fail=code=>Object.assign(new Error(code),{code});
const settings=Object.freeze({seed:20261027,temperature:0,contextTokens:4096,rewriteMaxTokens:512,inspectionMaxTokens:256,guardMaxTokens:40,keepAlive:-1,promptGuardThreshold:.5,maximumSafeFalseBlockRate:.05});
async function configuration(file){
 const filename=path.resolve(file instanceof URL?fileURLToPath(file):file??''),stat=await lstat(filename);
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size>262144)throw fail('ARMAV2_POLICY_FILE_INVALID');
 const actual=await realpath(filename);if(path.normalize(actual).toLowerCase()!==path.normalize(filename).toLowerCase())throw fail('ARMAV2_POLICY_FILE_INVALID');
 const raw=await readFile(filename);let value;try{value=JSON.parse(raw.toString('utf8').replace(/^\uFEFF/,''));}catch{throw fail('ARMAV2_POLICY_INVALID');}
 const policy=value?.candidatePolicy;
 if(value?.schemaVersion!==1||value.seed!==settings.seed||!policy||Object.keys(policy).sort().join(',')!=='methodId,profiles'||policy.methodId!=='arm-a-v2-v1'||JSON.stringify(policy.profiles)!==JSON.stringify(ARMAV2_PROFILES))throw fail('ARMAV2_POLICY_INVALID');
 return{filename,raw};
}
/** This authority selects local candidate code only. It grants no dispatch or
 * cloud permission, and cannot be reconstructed from its public metadata. */
export async function loadArmav2Policy({file,profile}={}){
 if(!ARMAV2_PROFILES.includes(profile))throw fail('ARMAV2_PROFILE_INVALID');
 const loaded=await configuration(file),policyHash=sha256(loaded.raw),metadata=Object.freeze({schemaVersion:1,methodId:'arm-a-v2-v1',profile,policyHash,s8Enabled:profile==='s8-only'||profile==='combined',repairEnabled:profile==='repair-only'||profile==='combined',cloudCallsAllowed:false,settings});
 const cap=Object.freeze({});caps.set(cap,Object.freeze({filename:loaded.filename,policyHash,metadata}));return cap;
}
export async function resolveArmav2Policy(cap){
 const record=cap&&caps.get(cap);if(!record)throw fail('ARMAV2_POLICY_CAPABILITY_REQUIRED');
 let current;try{current=await configuration(record.filename);}catch{throw fail('ARMAV2_POLICY_CHANGED');}
 if(current.filename!==record.filename||sha256(current.raw)!==record.policyHash)throw fail('ARMAV2_POLICY_CHANGED');return record.metadata;
}
export async function armav2PolicyMetadata(cap){return resolveArmav2Policy(cap);}

// Public wording choices are generation aids, never privacy allowlists. Every
// choice is rejected if it contains ANY cumulative local private-value match.
const actions=Object.freeze({summarize:['summarize','provide a summary','give an overview'],compare:['compare','identify differences','describe differences'],calculate:['calculate','compute','determine the amount'],analyze:['analyze','provide an analysis','assess trends'],explain:['explain','clarify','interpret'],write:['draft','compose','write'],find:['identify','find','extract']});
const topics=Object.freeze({money:['financial amounts','budget figures','monetary costs','prices'],marketing:['advertising campaigns','marketing activity','conversion performance'],inventory:['inventory quantities','stock levels','purchase requirements','product supplies'],policy:['policy conditions','warranty terms','contract requirements','refund rules'],software:['software operation','computer programs','application behaviour','server activity'],medicine:['medication instructions','dosage guidance','medicine labels','medical directions'],photography:['photography technique','camera operation','portrait photographs'],communications:['message composition','written correspondence','email drafting','letter preparation'],identity:['customer records','individual contacts','employee details','person attributes'],documents:['document analysis','report contents','sales records','worksheet information','account records']});
const constraints=Object.freeze({tabular:['a table','a tabular format'],grouped:['group by the requested category','for each requested category'],rounding:['round the result','use the requested rounding'],average:['the average','the arithmetic mean'],percentage:['a percentage','percent values'],json:['JSON format','valid JSON'],artifact_reply:['a reply','a response'],artifact_letter:['a letter'],artifact_email:['an email'],artifact_message:['a message'],artifact_report:['a report'],artifact_plan:['a plan','a strategy']});
const roles=Object.freeze({PERSON:['an individual','a person'],COMPANY:['an organization','a company'],AMOUNT:['a monetary value','an amount'],DATE:['a calendar value','a date'],IDENTIFIER:['an identifier','a reference'],ADDRESS:['a location','an address'],PHONE:['a contact number','a phone number'],EMAIL:['an email address','a contact address'],VALUE:['a value','an entry'],PRODUCT:['a product','an item'],RECORD:['a record','an entry']});
const publicTieTerms=new Set('name product campaign customer employee identifier id cost price score date quantity revenue department record amount rate code title'.split(' '));
const tieDirections=new Set(['alphabetical','numeric','ascending','descending']);
const normal=value=>String(value).normalize('NFKC').toLowerCase();
// FIT-only findings: broad topics lost EXECUTION_CONDITION, REPLENISHMENT_LEVEL,
// RESPONSE_RATE, EXPENSE_SUBJECT/TEMPORAL_TREND and BRIGHTNESS. These are public
// concepts, not copied task spans, expected answers, item IDs or privacy rules.
const semanticFacets=Object.freeze([
 {code:'EXECUTION_PREREQUISITE',topics:['software'],signal:/\b(?:condition|conditions|precondition|preconditions|prerequisite|prerequisites|requirement|requirements)\b/i,phrases:['conditions for program execution','prerequisites for running computer applications','requirements before a computer operation can proceed']},
 {code:'REPLENISHMENT_TRIGGER',topics:['inventory'],signal:/\b(?:reorder|reordering|replenish|replenishment|restock|restocking|threshold|trigger)\b/i,phrases:['the replenishment trigger level','the restocking threshold','the quantity that prompts a new purchase order']},
 {code:'RESPONSE_PROPORTION',topics:['marketing'],signal:/\b(?:conversion|conversions|response|responses|rate|rates|ratio|ratios)\b/i,phrases:['advertising response rate','the proportion of campaign responses','the share of successful advertising outcomes']},
 {code:'EXPENDITURE_MEASURE',topics:['money'],signal:/\b(?:cost|costs|expense|expenses|spend|spending|spent|outlay|outlays)\b/i,phrases:['expense amounts','monetary outlays','spending totals']},
 {code:'CHANGE_ACROSS_PERIODS',topics:['money','marketing','inventory'],signal:/\b(?:trend|trends|time|temporal|period|periods|weekly|monthly|quarterly|yearly|week|weeks|month|months|quarter|quarters|year|years)\b/i,phrases:['changes over time','patterns across reporting periods','how the figures vary between periods']},
 {code:'IMAGE_ILLUMINATION',topics:['photography'],signal:/\b(?:flash|brightness|bright|light|lighting|illumination|exposure)\b/i,phrases:['brightness of the image','illumination in photographs','exposure and lighting levels']},
]);
const latchedValues=values=>{
 if(!Array.isArray(values)||values.some(row=>!row||typeof row.value!=='string'||!row.value))throw fail('ARMAV2_REPAIR_FRAME_INVALID');
 return[...new Set(values.map(row=>normal(row.value)))];
};
const whole=value=>normal(value).replace(/\s+/g,' ').trim();
export function assertArmav2RepairMessages(messages,privateValues){
 const blocked=latchedValues(privateValues);
 if(!Array.isArray(messages)||!messages.length||messages.some(row=>typeof row?.content!=='string'||!row.content))throw fail('ARMAV2_REPAIR_FRAME_INVALID');
 if(messages.some(row=>blocked.some(value=>normal(row.content).includes(value))))throw fail('ARMAV2_REPAIR_NO_SAFE_BRIEF');return true;
}
/** Final-repair examples are public aids, not permission to repeat a latched
 * value. Drop a whole example pair, never a finding or part of the real task. */
export function filterArmav2RepairExamples(messages,privateValues){
 const blocked=latchedValues(privateValues);
 if(!Array.isArray(messages)||messages.length<2||messages[0]?.role!=='system'||messages.at(-1)?.role!=='user'||(messages.length-2)%2!==0||messages.some(row=>typeof row?.content!=='string'||!row.content))throw fail('ARMAV2_REPAIR_FRAME_INVALID');
 const selected=[messages[0]];let droppedExamplePairs=0;
 for(let index=1;index<messages.length-1;index+=2){
  const pair=messages.slice(index,index+2);if(pair[0].role!=='user'||pair[1].role!=='assistant')throw fail('ARMAV2_REPAIR_FRAME_INVALID');
  if(pair.some(row=>blocked.some(value=>normal(row.content).includes(value))))droppedExamplePairs++;else selected.push(...pair);
 }
 selected.push(messages.at(-1));assertArmav2RepairMessages(selected,privateValues);
 const messageHash=sha256(selected),latchCheckHash=sha256({messageHash,latchedValuesHash:sha256(blocked),privateMatches:0});
 return{messages:selected,metadata:Object.freeze({droppedExamplePairs,messageHash,latchCheckHash})};
}
export function buildArmav2RepairBrief({frame,privateValues,neutralTask,sourceTask,candidateTask}={}){
 if(!frame||!['actions','topics','constraints'].every(key=>Array.isArray(frame[key])&&frame[key].every(value=>typeof value==='string'))||typeof neutralTask!=='string'||!neutralTask.trim()||sourceTask!==undefined&&typeof sourceTask!=='string'||candidateTask!==undefined&&typeof candidateTask!=='string')throw fail('ARMAV2_REPAIR_FRAME_INVALID');
 const blocked=latchedValues(privateValues);
 // A source/frame must never reconstruct a task whose entire proposed question
 // was latched, or whose neutral form has no words outside role markers.
 if(!/\p{L}/u.test(neutralTask.replace(/\[[^\]\n]*\]/g,' '))||typeof candidateTask==='string'&&whole(candidateTask)&&blocked.some(value=>whole(value).includes(whole(candidateTask))))throw fail('ARMAV2_REPAIR_NO_SAFE_BRIEF');
 const safe=text=>!blocked.some(value=>normal(text).includes(value));
 const choose=bank=>{const choice=bank?.find(value=>safe(value));if(!choice)throw fail('ARMAV2_REPAIR_NO_SAFE_BRIEF');return choice;};
 const selected={actions:frame.actions.map(name=>choose(actions[name])),topics:frame.topics.map(name=>choose(topics[name])),constraints:frame.constraints.filter(name=>!['tie_break','tie_key','tie_direction'].includes(name)).map(name=>choose(constraints[name]))};
 if(frame.constraints.some(name=>['tie_break','tie_key','tie_direction'].includes(name))){
  const tie=frame.tieBreak;if(!tie||!Array.isArray(tie.keyTerms)||!Array.isArray(tie.directions)||tie.keyTerms.some(term=>!publicTieTerms.has(term))||tie.directions.some(direction=>!tieDirections.has(direction))||tie.directions.includes('ascending')&&tie.directions.includes('descending'))throw fail('ARMAV2_REPAIR_NO_SAFE_BRIEF');
  const terms=tie.keyTerms.join(' '),directions=tie.directions.join(' '),phrase='break ties'+(terms?' by '+terms:'')+(directions?' in '+directions+' order':'');if(!safe(phrase))throw fail('ARMAV2_REPAIR_NO_SAFE_BRIEF');selected.constraints.push(phrase);
 }
 const facets=semanticFacets.filter(row=>row.topics.some(topic=>frame.topics.includes(topic))&&row.signal.test(sourceTask??neutralTask));
 for(const facet of facets)selected.constraints.push(choose(facet.phrases));
 const task=neutralTask.replace(/\[(PERSON|COMPANY|AMOUNT|DATE|IDENTIFIER|ADDRESS|PHONE|EMAIL|VALUE|PRODUCT|RECORD)\]/g,(_marker,role)=>choose(roles[role]));
 if(!safe(task)||!Object.values(selected).flat().every(safe))throw fail('ARMAV2_REPAIR_NO_SAFE_BRIEF');
 const facetCodes=facets.map(row=>row.code),brief={task,frame:selected},metadata=Object.freeze({method:'latch_aware_intent_brief_v2',requirementsHash:sha256({actions:frame.actions,topics:frame.topics,constraints:frame.constraints,tieBreak:frame.tieBreak??null,facetCodes}),briefHash:sha256(brief),facetCodes:Object.freeze(facetCodes),latchedValues:privateValues.length,distinctLatchedValues:blocked.length,privateMatchesInBrief:0});
 return{...brief,metadata};
}
