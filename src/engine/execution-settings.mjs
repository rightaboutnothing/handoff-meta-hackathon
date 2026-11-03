/** Pure execution-protocol binding. Derived routing decisions are the only
 * fields the calibration controller may overlay; every other base field stays
 * in the sealed snapshot. No file, environment, model or transport access. */
import {createHash} from 'node:crypto';
import {validateEngineRoutingConfig} from './routing.mjs';
import {INSPECTION_PROFILE_LEGACY,INSPECTION_PROFILE_STRONG} from './inspection-profile.mjs';
const need=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const derived=new Set(['confidenceThreshold','calibrationStatus','validatedTaskTypes']);
const defaults=Object.freeze({meta:{answerModel:'llama3.1:8b',preparationModel:'llama3.2:3b',guardModel:'llama-guard3:8b',injectionModel:'Prompt-Guard-2-86M',injectionThreshold:.5},google:{answerModel:'gemma3:12b',preparationModel:'gemma3:4b',guardModel:'shieldgemma:2b',injectionModel:null,injectionThreshold:null}});
const fixed=Object.freeze({seed:20261027,temperature:0,contextTokens:4096,keepAlive:-1,answerMaxTokens:768,rewriteMaxTokens:512,inspectionMaxTokens:256,applicationMaxTokens:1024,cloudMaxOutputTokens:4096,cloudReasoningEffort:'low'});
function staticValue(value,trail=[]){
 if(value===null||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value))return value;
 if(typeof value==='string'){need(value.length<=260&&/^[A-Za-z0-9_.:/-]*$/.test(value)&&!/(?:\bsk-[A-Za-z0-9_-]{12}|\bhf_[A-Za-z0-9]{12}|\bAIza[A-Za-z0-9_-]{20})/.test(value),'ENGINE_EXECUTION_SETTINGS_TEXT_INVALID');return value;}
 need(value&&typeof value==='object','ENGINE_EXECUTION_SETTINGS_INVALID');if(Array.isArray(value))return value.map(child=>staticValue(child,trail));
 const result={};for(const key of Object.keys(value).sort()){
  need(/^[A-Za-z][A-Za-z0-9_]{0,79}$/.test(key)&&!/^(?:apiKey|key|secret|token|accessToken|MODEL_API_KEY|GEMINI_API_KEY|HF_TOKEN|prompt|question|answer|content|text|payload|privateValues|privateSeeds)$/i.test(key),'ENGINE_EXECUTION_SETTINGS_FIELD_INVALID');
  const modelPath=trail.at(-2)==='models'&&['meta','google'].includes(trail.at(-1));if(modelPath&&derived.has(key))continue;
  result[key]=staticValue(value[key],[...trail,key]);
 }return result;
}
export function engineExecutionSettings(config){
 need(config&&typeof config==='object'&&!Array.isArray(config),'ENGINE_EXECUTION_SETTINGS_INVALID');const routing=config.routing??config;validateEngineRoutingConfig(routing);const profile=config.inspectionRoleProfile??routing.inspectionRoleProfile??INSPECTION_PROFILE_LEGACY,factRendering=config.factRendering??routing.factRendering??null,defaultLens=config.defaultLens??routing.defaultLens??null;need(config.paidFeatureAllowed===undefined||typeof config.paidFeatureAllowed==='boolean','ENGINE_EXECUTION_SETTINGS_PAID_FLAG_INVALID');const paidFeatureAllowed=config.paidFeatureAllowed===true;
 need([INSPECTION_PROFILE_LEGACY,INSPECTION_PROFILE_STRONG].includes(profile)&&[null,'computed-facts-v1'].includes(factRendering)&&[null,'meta','google'].includes(defaultLens),'ENGINE_EXECUTION_SETTINGS_PROFILE_INVALID');
 for(const[key,wanted]of Object.entries(fixed)){const actual=config[key]??routing[key]??wanted;need(actual===wanted,'ENGINE_EXECUTION_SETTINGS_FIXED_VALUE_CHANGED');}
 need(config.metaApiEnabled!==true&&config.productionDispatchEnabled!==true&&config.cloudDispatchEnabled!==true,'ENGINE_EXECUTION_SETTINGS_DISPATCH_FORBIDDEN');
 const models={};for(const lens of['meta','google']){models[lens]={};const current=routing.models[lens];for(const[key,fallback]of Object.entries(defaults[lens])){const actual=current[key]===undefined?fallback:current[key];need(actual===fallback,'ENGINE_EXECUTION_SETTINGS_MODEL_CHANGED');models[lens][key]=actual;}models[lens].inspectionModel=profile===INSPECTION_PROFILE_STRONG?models[lens].answerModel:models[lens].preparationModel;}
 return{schemaVersion:1,factRendering,inspectionRoleProfile:profile,defaultLens,paidFeatureAllowed,runtime:{...fixed},models,staticConfig:staticValue(config)};
}
export function engineExecutionSettingsHash(config){return hash(engineExecutionSettings(config));}
export function assertEngineExecutionSettings(config,expected){need(expected&&hash(engineExecutionSettings(config))===hash(expected),'ENGINE_EXECUTION_SETTINGS_CHANGED');return true;}
export function mergeEngineExecutionConfig(base,thresholds){
 const expected=engineExecutionSettings(base),next=structuredClone(base),source=validateEngineRoutingConfig(thresholds.routing??thresholds),target=next.routing??next;
 for(const lens of['meta','google'])for(const field of derived)target.models[lens][field]=structuredClone(source.models[lens][field]);
 validateEngineRoutingConfig(target);assertEngineExecutionSettings(next,expected);return next;
}
