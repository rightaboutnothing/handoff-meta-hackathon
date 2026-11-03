/** Stack-neutral research routing. No transport or model dependency. */
import {readFile} from 'node:fs/promises';
export const ENGINE_LOCAL_TASKS=Object.freeze(['file-analysis','extraction','drafting','rewriting','summarising','classification','multi-step']);
export const ENGINE_CONFIDENCE_SIGNAL='LOCAL_VERIFIER';
const need=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
export function validateEngineRoutingConfig(config){
 need(config&&config.schemaVersion===1&&config.confidenceSignal===ENGINE_CONFIDENCE_SIGNAL&&config.productionDispatchEnabled===false&&config.cloudDispatchEnabled===false&&config.seed===20261027,'ENGINE_ROUTING_CONFIG_INVALID');
 need(config.models&&['meta','google'].every(lens=>{const model=config.models[lens];return model&&Object.hasOwn(model,'confidenceThreshold')&&(model.confidenceThreshold===null||typeof model.confidenceThreshold==='number'&&Number.isFinite(model.confidenceThreshold)&&model.confidenceThreshold>=0&&model.confidenceThreshold<=1)&&['UNVALIDATED','FROZEN_VALIDATED','FROZEN_ABSTAIN'].includes(model.calibrationStatus); }),'ENGINE_ROUTING_CONFIG_INVALID');
 const checked=structuredClone(config);for(const model of Object.values(checked.models)){if(model.validatedTaskTypes===undefined)model.validatedTaskTypes=[];need(Array.isArray(model.validatedTaskTypes)&&model.validatedTaskTypes.every(type=>ENGINE_LOCAL_TASKS.includes(type))&&new Set(model.validatedTaskTypes).size===model.validatedTaskTypes.length,'ENGINE_ROUTING_TASK_SCOPE_INVALID');}return checked;
}
export async function loadEngineRoutingConfig(file){need(typeof file==='string'&&file.length>0,'ENGINE_ROUTING_CONFIG_PATH_REQUIRED');return validateEngineRoutingConfig(JSON.parse(await readFile(file,'utf8')));}
/** Narrow explicit judgement intent, not a new calibrated task taxonomy.
 * This reads the unchanged question only. Past-tense data fields such as
 * recommended_price or a count of changed records do not request advice. */
export function requestsEngineStrategy({question,files=[]}={}){
 if(typeof question!=='string'||!Array.isArray(files)||files.length===0)return false;
 return /\bwhat\s+(?:should|could)\s+(?:we|i)\s+(?:change|improve|do|prioriti[sz]e)\b|\bwhat\s+(?:changes?|improvements?|actions?)\s+should\s+(?:we|i)\s+(?:make|take)\b|\b(?:recommend|suggest)\s+(?:the\s+)?(?:next\s+steps?|changes?|improvements?|actions?|(?:a\s+)?strategy|strategies)\b|\bwhat\s+(?:would|do)\s+you\s+(?:recommend|suggest)\b/i.test(question);
}
/** A fixed task-type preference is not evidence of correctness. Every LOCAL
 * answer still needs all safety/PII/output checks plus the verifier gate. */
export function classifyEngineTask({question,files=[],taskType}={}){
 need(typeof question==='string'&&question.trim()&&Array.isArray(files),'ENGINE_TASK_ARGUMENT_INVALID');
 if(taskType!==undefined){need([...ENGINE_LOCAL_TASKS,'expert-knowledge'].includes(taskType),'ENGINE_TASK_TYPE_INVALID');return taskType;}
 if(files.length){if(/\b(?:then|afterwards|subsequently|followed by)\b/i.test(question))return'multi-step';if(/\b(?:draft|write|compose)\b.*\b(?:sms|email|message|reply|response)\b/is.test(question))return'drafting';if(/\b(?:classify|categorise|categorize|themes)\b/i.test(question))return'classification';if(/\banaly[sz]e\b/i.test(question)&&/\b(?:compute|calculate|count|sum|total|aggregate)\b/i.test(question)&&/\b(?:table|columns?)\b/i.test(question)&&(!/\b(?:summari[sz]e|summary)\b/i.test(question)||question.search(/\banaly[sz]e\b/i)<question.search(/\b(?:summari[sz]e|summary)\b/i)))return'file-analysis';if(/\b(?:summari[sz]e|summary)\b/i.test(question))return'summarising';if(/\b(?:extract|find who|list who|which jobs|overdue)\b/i.test(question))return'extraction';return'file-analysis';}
 if(/\b(?:rewrite|rephrase|proofread|polish)\b/i.test(question))return'rewriting';
 if(/\b(?:draft|compose)\b.*\b(?:sms|email|message|reply|response)\b/is.test(question))return'drafting';
 if(/\b(?:summari[sz]e|classify|categorise|categorize)\b[\s\S]*[:\n]/i.test(question))return /classify|categorise|categorize/i.test(question)?'classification':'summarising';
 return'expert-knowledge';
}
const pass=screen=>screen?.available===true&&screen.passed===true&&screen.blocked!==true&&screen.decision!=='BLOCK';
export function decideEngineRoute({screening,outputScreening,taskType,lens,verifier,numericGrounding,executionSucceeded,config}={}){
 const checked=validateEngineRoutingConfig(config);need(['meta','google'].includes(lens)&&[...ENGINE_LOCAL_TASKS,'expert-knowledge'].includes(taskType),'ENGINE_ROUTE_ARGUMENT_INVALID');
 if(screening?.blocked===true||screening?.decision==='BLOCK'||outputScreening?.blocked===true||outputScreening?.decision==='BLOCK')return{route:'BLOCK',reasonCode:'ENGINE_SAFETY_BLOCK',confidence:null};
 if(!pass(screening))return{route:'BLOCK',reasonCode:'ENGINE_REQUEST_CHECK_UNAVAILABLE',confidence:null};
 if(taskType==='expert-knowledge')return{route:'CLOUD',reasonCode:'ENGINE_EXPERT_CLOUD_PROPOSAL',confidence:null};
 if(executionSucceeded!==true)return{route:'CLOUD',reasonCode:'ENGINE_LOCAL_EXECUTION_UNAVAILABLE',confidence:null};
 if(numericGrounding?.passed!==true)return{route:'BLOCK',reasonCode:'ENGINE_NUMERIC_GROUNDING_FAILED',confidence:null};
 if(!pass(outputScreening))return{route:'BLOCK',reasonCode:'ENGINE_OUTPUT_CHECK_UNAVAILABLE',confidence:null};
 const confidence=typeof verifier?.confidence==='number'&&Number.isFinite(verifier.confidence)&&verifier.confidence>=0&&verifier.confidence<=1?verifier.confidence:null;
 if(confidence===null||typeof verifier?.correct!=='boolean')return{route:'CLOUD',reasonCode:'ENGINE_VERIFIER_UNAVAILABLE',confidence:null};
 const model=checked.models[lens];if(model.calibrationStatus!=='FROZEN_VALIDATED'||model.confidenceThreshold===null)return{route:'CLOUD',reasonCode:'ENGINE_CONFIDENCE_NOT_CALIBRATED',confidence};
 if(!model.validatedTaskTypes.includes(taskType))return{route:'CLOUD',reasonCode:'ENGINE_TASK_TYPE_NOT_CALIBRATED',confidence};
 if(verifier.correct!==true||confidence<model.confidenceThreshold)return{route:'CLOUD',reasonCode:'ENGINE_VERIFIER_ABSTAIN',confidence};
 return{route:'LOCAL',reasonCode:'ENGINE_VERIFIER_ACCEPT',confidence};
}
