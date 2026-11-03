/** Optional role selection only. No transport, file, environment, scanner or
 * model is opened here. Only this module can mint a usable profile capability.
 * Frozen defaults remain the existing3B/4B privacy roles. */
import {createHash} from 'node:crypto';

export const INSPECTION_PROFILE_LEGACY='legacy-3b4b';
export const INSPECTION_PROFILE_STRONG='strong-span-inspection-v1';
export const INSPECTION_PROFILE_INVARIANTS=Object.freeze({seed:20261027,temperature:0,contextTokens:4096,keepAlive:-1,rewriteMaxTokens:512,inspectionMaxTokens:256,applicationMaxTokens:1024,warmupMaxTokens:3,promptGuardVariant:'86m',promptGuardThreshold:.5});
const roles=Object.freeze({
 meta:Object.freeze({legacy:'llama3.2:3b',strong:'llama3.1:8b',guard:'llama-guard3:8b',guardCap:40,strongDigest:'46e0c10c039e019119339687c3c1757cc81b9da49709a3b3924863ba87ca666e',guardDigest:'46f211c3d8662823ea4956d1a9e92b2924f84cbd0a0f88b64eaadb59fe58b99d'}),
 google:Object.freeze({legacy:'gemma3:4b',strong:'gemma3:12b',guard:'shieldgemma:2b',guardCap:192,strongDigest:'b92b218582c521ba287f38f1d6057dcd3c6cbff036f13cac97b5d861f5e58ec3',guardDigest:'5aad5044d142232b67c4d531aecc022165f06ba40235a60b3a77824c66dfc360'})
});
const profiles=new WeakMap(),fail=code=>Object.assign(Error(code),{code}),need=(ok,code)=>{if(!ok)throw fail(code);},hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const freeze=value=>{if(value&&typeof value==='object'&&!Object.isFrozen(value)){for(const child of Object.values(value))freeze(child);Object.freeze(value);}return value;};
const runtimeView=(runtime,role)=>({version:runtime?.version,models:[role.strong,role.guard].map(modelId=>({modelId,digests:Array.isArray(runtime?.expectedDigests)?runtime.expectedDigests.filter(row=>row.modelId===modelId).map(row=>row.digest):[]}))});
function strongRuntime(runtime,role){need(runtime?.version==='0.40.13'&&Array.isArray(runtime.expectedDigests),'INSPECTION_PROFILE_RUNTIME_INVALID');for(const[modelId,digest]of[[role.strong,role.strongDigest],[role.guard,role.guardDigest]]){const matches=runtime.expectedDigests.filter(row=>row.modelId===modelId);need(matches.length===1&&matches[0].digest===digest,'INSPECTION_PROFILE_DIGEST_MISMATCH');}}
function resolve(cap){const record=cap&&profiles.get(cap);need(record,'INSPECTION_PROFILE_CAPABILITY_REQUIRED');if(record.name===INSPECTION_PROFILE_STRONG)need(hash(runtimeView(record.runtime,record.role))===record.runtimeHash,'INSPECTION_PROFILE_RUNTIME_CHANGED');return record;}

/** Legacy creates no new digest restriction: the unchanged E2E owner still
 * validates its runtime exactly as before. Strong is span-only and exact-pinned.
 * There is no caller-supplied model map or cross-family override. */
export function createInspectionRoleProfile({name=INSPECTION_PROFILE_LEGACY,lens,privacyMode='legacy-general-question',runtime}={}){
 need([INSPECTION_PROFILE_LEGACY,INSPECTION_PROFILE_STRONG].includes(name),'INSPECTION_PROFILE_UNKNOWN');need(Object.hasOwn(roles,lens),'INSPECTION_PROFILE_LENS_INVALID');need(['legacy-general-question','pii-spans-v1'].includes(privacyMode),'INSPECTION_PROFILE_PRIVACY_MODE_INVALID');const role=roles[lens],strong=name===INSPECTION_PROFILE_STRONG;if(strong){need(privacyMode==='pii-spans-v1','INSPECTION_PROFILE_SPAN_ONLY');strongRuntime(runtime,role);}
 const selected=strong?role.strong:role.legacy,providedDigest=modelId=>runtime?.expectedDigests?.find(row=>row.modelId===modelId)?.digest??null,body={schemaVersion:1,profileId:name,lens,privacyMode,scope:strong?'OPTIONAL_SPAN_INSPECTION_ROLE_ONLY':'FROZEN_DEFAULT',inspectionModelId:selected,inspectionDigest:strong?role.strongDigest:providedDigest(selected),guardModelId:role.guard,guardDigest:strong?role.guardDigest:providedDigest(role.guard),guardMaxTokens:role.guardCap,legacyInspectionModelId:role.legacy,overriddenOperations:strong?['inspection']:[],deterministicSpanRewriteUnchanged:true,deterministicSpanRestoreUnchanged:true,invariants:INSPECTION_PROFILE_INVARIANTS,protocolMetadataScope:strong?(lens==='meta'?'LEGACY_ARM_A_PROTOCOL_ONLY_NOT_EXECUTED_INSPECTION_MODEL':'LEGACY_GOOGLE_PREPARATION_PROTOCOL_ONLY_NOT_EXECUTED_INSPECTION_MODEL'):'UNCHANGED_FROZEN_PROTOCOL',historicalArmB:false,partAComparisonCoverage:strong?'NOT_COVERED_BY_OLD_ROLE_COMPARISON':'ORIGINAL_FROZEN_ROLES',cloudPermissionGranted:false},metadata=freeze({...body,profileHash:hash(body)}),cap=Object.freeze({});profiles.set(cap,{name,lens,privacyMode,role,runtime,runtimeHash:strong?hash(runtimeView(runtime,role)):null,metadata});return cap;
}
export function inspectionProfileMetadata(cap){return resolve(cap).metadata;}
export function inspectionRoleModel(cap,operation){const record=resolve(cap);if(['guard-before','guard-inbound'].includes(operation))return record.role.guard;if(operation==='inspection')return record.metadata.inspectionModelId;if(record.name===INSPECTION_PROFILE_LEGACY&&['rewrite','application'].includes(operation))return record.role.legacy;return null;}
export function inspectionWarmModels(cap){const record=resolve(cap);return Object.freeze([record.metadata.inspectionModelId,record.role.guard]);}
/** Empty for legacy: default request bodies, context bindings and journal
 * shapes do not gain a profile override merely by importing this module. */
export function inspectionCallMetadata(cap,operation){const record=resolve(cap);if(record.name===INSPECTION_PROFILE_LEGACY)return{};need(['inspection','guard-before','guard-inbound','warmup'].includes(operation),'INSPECTION_PROFILE_OPERATION_INVALID');return{inspectionRoleProfile:record.name,inspectionRoleProfileHash:record.metadata.profileHash,executedInspectionModelId:record.metadata.inspectionModelId,inspectionProtocolScope:record.metadata.protocolMetadataScope};}
