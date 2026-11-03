/** Optional role-profile plumbing. Unused by the frozen host until its
 * separately reviewed post-comparison patch imports these pure helpers. */
import {INSPECTION_PROFILE_LEGACY,INSPECTION_PROFILE_STRONG} from '../engine/inspection-profile.mjs';
const need=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
const valid=value=>need([INSPECTION_PROFILE_LEGACY,INSPECTION_PROFILE_STRONG].includes(value),'BUSINESS_INSPECTION_PROFILE_INVALID');
export function businessHostRoleOptions(roleProfile=INSPECTION_PROFILE_LEGACY){valid(roleProfile);return roleProfile===INSPECTION_PROFILE_LEGACY?{}:{roleProfile};}
export function businessHostOpenProfile(roleProfile=INSPECTION_PROFILE_LEGACY,engine){
 valid(roleProfile);if(roleProfile===INSPECTION_PROFILE_LEGACY)return{};
 const profile=engine?.status?.().environment?.inspectionProfile;
 need(profile?.profileId===roleProfile&&/^[a-f0-9]{64}$/.test(profile.profileHash??'')&&profile.privacyMode==='pii-spans-v1'&&profile.overriddenOperations?.length===1&&profile.overriddenOperations[0]==='inspection'&&profile.deterministicSpanRewriteUnchanged===true&&profile.deterministicSpanRestoreUnchanged===true&&profile.cloudPermissionGranted===false,'BUSINESS_INSPECTION_PROFILE_NOT_APPLIED');
 return{inspectionProfile:structuredClone(profile)};
}
