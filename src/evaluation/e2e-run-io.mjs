import {readFile,mkdir,lstat,realpath,open,rename,readdir} from 'node:fs/promises';
import path from 'node:path';
import {sha256} from '../rag/receipts.mjs';
import {loadE2eDataset,e2eCanonicalMetadata,buildE2eRawInput,E2E_CONTEXT_SETTINGS} from './e2e-data.mjs';
import {e2eRegistryHash} from './e2e-policy.mjs';

const fail=code=>Object.assign(new Error(code),{code});
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const ident=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,180}$/.test(value);
export const e2eAwst=()=>({timestamp:new Date().toISOString(),timestampAwst:new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Perth',dateStyle:'medium',timeStyle:'medium',hour12:false}).format(new Date())+' AWST (Perth)'});
export async function readE2eJson(file,{optional=false}={}){try{const stat=await lstat(file);if(!stat.isFile()||stat.isSymbolicLink())throw fail('E2E_STORE_FILE_INVALID');return JSON.parse(await readFile(file,'utf8'));}catch(error){if(optional&&error.code==='ENOENT')return null;throw error;}}
export async function writeE2eJson(file,value){await mkdir(path.dirname(file),{recursive:true,mode:0o700});const temporary=file+'.'+process.pid+'.'+Math.random().toString(16).slice(2)+'.tmp',handle=await open(temporary,'wx',0o600);try{await handle.writeFile(JSON.stringify(value)+'\n');await handle.sync();}finally{await handle.close();}await rename(temporary,file);}
export async function appendE2eJsonl(file,value){await mkdir(path.dirname(file),{recursive:true,mode:0o700});const handle=await open(file,'a',0o600);try{await handle.writeFile(JSON.stringify(value)+'\n');await handle.sync();}finally{await handle.close();}}
export async function ensureE2ePrivateDirectory(root,directory){await mkdir(directory,{recursive:true,mode:0o700});const actual=await realpath(directory),relative=path.relative(await realpath(root),actual);if((await lstat(directory)).isSymbolicLink()||!relative||relative!=='..'&&!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative))throw fail('E2E_PRIVATE_RESULTS_ROOT_REQUIRED');return actual;}
export function e2eCellIdentity({planHash,id,lens,trial}){if(!hash(planHash)||!ident(id)||!['meta','google'].includes(lens)||!Number.isInteger(trial)||trial<1||trial>3)throw fail('E2E_CELL_IDENTITY_INVALID');return{planHash,id,lens,trial};}
export async function createE2eStores({root,directory,planHash,assertPublicMetadata}){
 if(!hash(planHash)||typeof assertPublicMetadata!=='function')throw fail('E2E_STORE_AUTHORITY_REQUIRED');directory=await ensureE2ePrivateDirectory(root,directory);
 const fileFor=(kind,identity)=>path.join(directory,kind,sha256(identity)+'.json');
 const read=async(kind,identity)=>{const saved=await readE2eJson(fileFor(kind,identity),{optional:true});if(!saved)return null;if(saved.planHash!==planHash||sha256(saved.identity)!==sha256(identity)||saved.valueHash!==sha256(saved.value))throw fail('E2E_RESULT_CACHE_IDENTITY_CHANGED');return saved.value;};
 const write=async(kind,identity,value,{publicMetadata=true}={})=>{if(publicMetadata)await assertPublicMetadata(value);const prior=await read(kind,identity);if(prior){if(sha256(prior)!==sha256(value))throw fail('E2E_RESULT_CACHE_CHANGED');return prior;}await writeE2eJson(fileFor(kind,identity),{planHash,identity,valueHash:sha256(value),value});return value;};
 const logical=identity=>{const{payloadHash,...rest}=identity;return rest;};
 const resultStore={async read(identity){const key=logical(identity),saved=await read('paid-results',key);if(!saved)return null;if(saved.identity.payloadHash!==identity.payloadHash)throw fail('E2E_RESUME_PAYLOAD_VARIANCE');if(sha256(saved.identity)!==sha256(identity)||saved.resultHash!==sha256(saved.result))throw fail('E2E_RESULT_CACHE_IDENTITY_CHANGED');return saved;},async write(identity,result){await write('paid-results',logical(identity),{identity,result,resultHash:sha256(result)},{publicMetadata:false});}};
 const entries=async kind=>{
  if(!['finished','local-phase','condition'].includes(kind))throw fail('E2E_STORE_PUBLIC_KIND_INVALID');
  const folder=path.join(directory,kind),names=await readdir(folder).catch(error=>{if(error.code==='ENOENT')return[];throw error;}),rows=[];
  for(const name of names.sort()){
   // A killed process can leave its uncommitted atomic-write staging file.
   // It is never a checkpoint: preserve it as evidence and read only the
   // committed .json identity. Unknown files and symlinks still fail closed.
   if(/^[a-f0-9]{64}\.json\.[1-9][0-9]*\.[a-f0-9]+\.tmp$/.test(name)){
    const pending=await lstat(path.join(folder,name));
    if(!pending.isFile()||pending.isSymbolicLink())throw fail('E2E_RESULT_CACHE_FILE_INVALID');
    continue;
   }
   if(!/^[a-f0-9]{64}\.json$/.test(name))throw fail('E2E_RESULT_CACHE_FILE_INVALID');
   const saved=await readE2eJson(path.join(folder,name));
   if(saved.planHash!==planHash||sha256(saved.identity)+'.json'!==name||saved.valueHash!==sha256(saved.value))throw fail('E2E_RESULT_CACHE_IDENTITY_CHANGED');
   await assertPublicMetadata(saved.value);rows.push({identity:saved.identity,value:saved.value});
  }
  return rows;
 };
 return Object.freeze({directory,resultStore,read,write,entries,async rows(){return(await entries('finished')).map(row=>row.value);}});
}

/** Read frozen restored evidence only; this function cannot embed or retrieve. */
export async function loadE2ePreparedData({root,plan,dependencies={}}){
 const data=await(dependencies.loadDataset??loadE2eDataset)({root}),file=path.resolve(root,plan.context.manifestFile),manifest=await readE2eJson(file);if(sha256(manifest)!==plan.context.manifestHash||manifest.registryHash!==plan.dataset.registryHash||manifest.sourceHash!==data.sourceHash||sha256(manifest.settings)!==sha256(E2E_CONTEXT_SETTINGS))throw fail('E2E_CONTEXT_SOURCE_CHANGED');
 const described=new Map(manifest.fixtures.map(row=>[row.id,row]));if(described.size!==data.items.length)throw fail('E2E_CONTEXT_SCOPE_CHANGED');const items=[];
 for(const item of data.items){const descriptor=described.get(item.id),snapshot=await readE2eJson(path.join(path.dirname(file),'context-fixtures',sha256(item.id)+'.json'));if(!descriptor||sha256(snapshot)!==descriptor.fixtureHash||snapshot.originalQuestionHash!==item.originalQuestionHash||snapshot.contextPlanHash!==manifest.contextPlanHash||snapshot.rawPromptHash!==sha256(snapshot.rawInput)||snapshot.contextHash!==sha256(snapshot.localContext)||snapshot.rawInput!==buildE2eRawInput(item,snapshot.localContext)||snapshot.localContext.some(row=>row.hash!==sha256(row.text)||/\[\[PII_[A-Z]+_[a-f0-9]+\]\]/.test(row.text)))throw fail('E2E_CONTEXT_CHECKPOINT_CHANGED');items.push({...item,rawInput:snapshot.rawInput,promptHash:snapshot.rawPromptHash,localContext:snapshot.localContext,contextHash:snapshot.contextHash,contextMetadata:descriptor,sourceItem:{...item.sourceItem,content:snapshot.rawInput,hash:snapshot.rawPromptHash}});}
 const canonicalMetadata=e2eCanonicalMetadata(items),{network:measurements,...security}=manifest,contextSecurityHash=sha256(security);if(e2eRegistryHash(canonicalMetadata)!==plan.dataset.registryHash||sha256(data.inputHashes)!==sha256(plan.dataset.sourceHashes)||plan.dataset.contextManifestHash!==undefined&&plan.dataset.contextManifestHash!==sha256(manifest)||plan.dataset.contextSecurityHash!==undefined&&plan.dataset.contextSecurityHash!==contextSecurityHash)throw fail('E2E_REGISTRY_PLAN_HASH_CHANGED');return{...data,items,canonicalMetadata,registryHash:manifest.registryHash,contextManifest:manifest,contextManifestHash:sha256(manifest),contextSecurityHash};
}
export function buildE2eContextPlan(data){return{schemaVersion:1,status:'LOCKED',mode:'context-preparation',...e2eAwst(),retrieval:E2E_CONTEXT_SETTINGS,dataset:{comparisonManifestHash:data.inputHashes.comparisonManifest,sourceRegistryHash:data.sourceRegistryHash}};}
/** Sealing is inert. The operator must separately create the hash-bound arm. */
export async function sealE2ePlan({root,draftFile,selectedLockFile,prepared,runtime,lockedSource,integrity,qualityViews=[]}){
 const raw=await readFile(draftFile,'utf8'),draft=JSON.parse(raw),selectionRaw=await readFile(selectedLockFile,'utf8'),selection=JSON.parse(selectionRaw);if(draft.status==='LOCKED'||!['ARM_A_V2_LOCKED','UNCHANGED_ARM_A'].includes(selection.status)||!hash(prepared.registryHash)||!runtime||!lockedSource||!integrity?.module||!hash(integrity.sha256))throw fail('E2E_PLAN_SEAL_INPUTS_INVALID');
 if(prepared.summary.records!==8365||prepared.summary.privacyRecords!==622||prepared.summary.comparisonRecords!==7743||prepared.items.length!==8365||prepared.canonicalMetadata.length!==8365||e2eRegistryHash(prepared.canonicalMetadata)!==prepared.registryHash)throw fail('E2E_PLAN_SCOPE_CHANGED');const plan={...draft,status:'LOCKED',lockedAtAwst:e2eAwst().timestampAwst,selection:{...draft.selection,status:selection.status,file:path.relative(root,selectedLockFile).replaceAll('\\','/'),sha256:sha256(selectionRaw),implementation:selection.implementation,profile:selection.profile},dataset:{...draft.dataset,registryHash:prepared.registryHash,sourceHashes:prepared.inputHashes,contextManifestHash:prepared.contextManifestHash,contextSecurityHash:prepared.contextSecurityHash},runtimeReference:runtime,lockedSource,integrity,qualityViews,context:{manifestFile:path.join(prepared.contextDirectory,'context-manifest.json'),manifestHash:prepared.contextManifestHash,securityHash:prepared.contextSecurityHash??null,contextPlanHash:prepared.contextManifest.contextPlanHash},evaluationPermit:{...draft.evaluationPermit,armFile:path.resolve(root,draft.evaluationPermit.armFile),killFile:path.resolve(root,draft.evaluationPermit.killFile)}};
 await writeE2eJson(path.resolve(root,plan.dataset.registryFile),{schemaVersion:1,registryHash:prepared.registryHash,records:prepared.canonicalMetadata});await writeE2eJson(draftFile,plan);const planHash=sha256(await readFile(draftFile));return{plan,planHash,evaluationArmed:false,productionDispatchEnabled:false};
}
