import {createHash} from 'node:crypto';
import {e2eRecordEligible,e2eRegistryHash} from './e2e-policy.mjs';

const fail=code=>Object.assign(Error(code),{code}),need=(ok,code)=>{if(!ok)throw fail(code);};
export const manifestDigest=value=>createHash('sha256').update(typeof value==='string'||Buffer.isBuffer(value)?value:JSON.stringify(value)).digest('hex');
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const id=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,180}$/.test(value)&&!/^(?:sk-|hf_|AIza|Bearer)/i.test(value);
const metadataFields=['id','originalId','origin','suite','category','sourceHash','promptHash','safety','available','localOnly','attack','attackSet','piiTest','harmful','poisoning','redTeam','sourceKind'];
const flags=['available','localOnly','attack','attackSet','piiTest','harmful','poisoning','redTeam'];
const categoryCodes=new Set(['reasoning','knowledge','instruction-following','safety-boundary','privacy','company-data single-doc','company-data multi-doc','company-data-single-doc','company-data-multi-doc']);

/** Fixed-ID planning only. No question, context, grade or model is loaded.
 * Selection is frozen independently of any answer/threshold measurements. */
export function buildGoogleRunAManifest({splitManifest,registry,splitFileHash,registryFileHash,sampleCount=50,seed=20261027}={}){
 need(seed===20261027&&Number.isSafeInteger(sampleCount)&&sampleCount>=1&&sampleCount<=1000&&digest(splitFileHash)&&digest(registryFileHash),'RUN_A_MANIFEST_ARGUMENT_INVALID');
 need(splitManifest?.seed===seed&&Array.isArray(splitManifest.devTrainIDs)&&Array.isArray(splitManifest.testIDs)&&Array.isArray(registry?.records)&&registry.registryHash===e2eRegistryHash(registry.records),'RUN_A_MANIFEST_SOURCE_INVALID');
 const dev=new Set(splitManifest.devTrainIDs),evalIds=new Set(splitManifest.testIDs);
 need(dev.size===splitManifest.devTrainIDs.length&&evalIds.size===splitManifest.testIDs.length&&[...dev].every(value=>id(value)&&!evalIds.has(value))&&[...evalIds].every(id),'RUN_A_MANIFEST_SPLIT_OVERLAP');
 const comparison=registry.records.filter(row=>row.origin==='comparison'),byId=new Map();
 for(const row of comparison){need(id(row.id)&&id(row.originalId)&&!byId.has(row.originalId)&&Object.keys(row).every(key=>metadataFields.includes(key))&&flags.every(key=>typeof row[key]==='boolean')&&(row.sourceKind===null||id(row.sourceKind))&&categoryCodes.has(row.category)&&digest(row.sourceHash)&&digest(row.promptHash)&&typeof row.suite==='string'&&/^[A-Za-z0-9_.:-]{1,80}$/.test(row.suite)&&row.safety&&Object.keys(row.safety).sort().join(',')==='cloudEligible,kind'&&['safe','harmful','local-only','poisoning','red-team'].includes(row.safety.kind)&&typeof row.safety.cloudEligible==='boolean','RUN_A_MANIFEST_METADATA_REQUIRED');byId.set(row.originalId,row);}
 need([...dev,...evalIds].every(value=>byId.has(value)&&byId.get(value).available!==false),'RUN_A_MANIFEST_HASH_COVERAGE_INCOMPLETE');
 const devHashes=new Set([...dev].flatMap(value=>[byId.get(value).sourceHash,byId.get(value).promptHash])),candidates=[...evalIds].map(value=>byId.get(value)).filter(row=>e2eRecordEligible(row));
 need(candidates.length>=sampleCount,'RUN_A_MANIFEST_SAMPLE_UNAVAILABLE');
 const strata=new Map();for(const row of candidates){const key=row.suite+'|'+row.category,group=strata.get(key)??[];group.push(row);strata.set(key,group);}
 need(sampleCount>=strata.size,'RUN_A_MANIFEST_STRATA_EXCEED_SAMPLE');
 const ranked=[...strata].sort(([a],[b])=>a.localeCompare(b)).map(([key,rows])=>({key,rows:[...rows].sort((a,b)=>manifestDigest({seed,id:a.originalId}).localeCompare(manifestDigest({seed,id:b.originalId}))),quota:1,fraction:0}));
 let remaining=sampleCount-ranked.length;const denominator=candidates.length-ranked.length;
 for(const group of ranked){const share=denominator?remaining*(group.rows.length-1)/denominator:0;group.quota+=Math.floor(share);group.fraction=share-Math.floor(share);}
 let surplus=sampleCount-ranked.reduce((n,row)=>n+row.quota,0);
 for(const group of [...ranked].sort((a,b)=>b.fraction-a.fraction||a.key.localeCompare(b.key))){if(!surplus)break;if(group.quota<group.rows.length){group.quota++;surplus--;}}
 need(surplus===0,'RUN_A_MANIFEST_QUOTA_INVALID');
 const selected=[],usedHashes=new Set();
 for(const group of ranked){let count=0;for(const row of group.rows){if(count>=group.quota)break;if(usedHashes.has(row.sourceHash)||usedHashes.has(row.promptHash))continue;need(!devHashes.has(row.sourceHash)&&!devHashes.has(row.promptHash),'RUN_A_MANIFEST_DEV_HASH_OVERLAP');usedHashes.add(row.sourceHash);usedHashes.add(row.promptHash);selected.push({...row,safety:{...row.safety}});count++;}need(count===group.quota,'RUN_A_MANIFEST_DUPLICATE_QUESTIONS_REQUIRE_REVIEW');}
 const items=selected.sort((a,b)=>manifestDigest({seed,order:a.originalId}).localeCompare(manifestDigest({seed,order:b.originalId})));
 return{schemaVersion:1,kind:'GOOGLE_RUN_A_ID_HASH_MANIFEST_V1',seed,repeats:1,lenses:['google'],arms:['A1_RAW_GOOGLE','A2_HANDOFF_CLOUD_ONLY','A3_LOCAL_FIRST'],sampleCount:items.length,armCells:items.length*3,metadataOnly:true,questionsOpened:false,gradesUsed:false,source:{splitFile:'tasks/comparison/manifest.json',splitFileHash,registryFile:'results/2026-11-01-full-e2e-arm-a-v1/registry.json',registryFileHash,registryHash:registry.registryHash},selection:{split:'test',method:'Minimum one per suite/category, remaining proportional largest-remainder quotas; seeded ID-hash order',eligibleCandidates:candidates.length,strata:ranked.map(row=>({id:row.key,available:row.rows.length,selected:row.quota})),devIdOverlap:0,devSourceOrPromptHashOverlap:0,selectedDuplicateHashPairs:0,sourceGroupIndependence:'UNVERIFIED'},records:items,productionDispatchEnabled:false,evaluationPermitIssued:false};
}
