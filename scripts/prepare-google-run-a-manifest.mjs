/** Read only two source-proven, hash-pinned metadata manifests. Never reads
 * the item store, questions, answers, privacy corpora, environment or keys. */
import {readFile,open} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {buildGoogleRunAManifest,manifestDigest} from '../src/evaluation/google-run-a-manifest.mjs';
const root=path.resolve(fileURLToPath(new URL('../',import.meta.url)));
const expected={split:'2489ae535ca0b8fba7c146316fd09d8bcd08715d522638934a5586d5abde8a0f',registry:'86abc9f428108b4129b6c5cc9ebaa21ebecb650dce6d764911ea4101c4c8af40'};
const fail=code=>Object.assign(Error(code),{code});
export async function prepareGoogleRunAManifest(){
 const splitRaw=await readFile(path.join(root,'tasks/comparison/manifest.json')),registryRaw=await readFile(path.join(root,'results/2026-11-01-full-e2e-arm-a-v1/registry.json'));
 if(manifestDigest(splitRaw)!==expected.split||manifestDigest(registryRaw)!==expected.registry)throw fail('RUN_A_METADATA_SOURCE_CHANGED');
 const value=buildGoogleRunAManifest({splitManifest:JSON.parse(splitRaw),registry:JSON.parse(registryRaw),splitFileHash:expected.split,registryFileHash:expected.registry}),body=JSON.stringify(value,null,2)+'\n',file=path.join(root,'config/google-run-a-manifest.json');
 let existing;try{existing=await readFile(file);}catch(error){if(error.code!=='ENOENT')throw error;}
 if(existing){if(manifestDigest(existing)!==manifestDigest(body))throw fail('RUN_A_EXISTING_MANIFEST_CHANGED');}else{const handle=await open(file,'wx');try{await handle.writeFile(body);await handle.sync();}finally{await handle.close();}}
 return{status:existing?'VERIFIED_EXISTING_ID_MANIFEST':'PREPARED_ID_MANIFEST',file:'config/google-run-a-manifest.json',sha256:manifestDigest(body),items:value.sampleCount,armCells:value.armCells,strata:value.selection.strata,devIdOverlap:0,devSourceOrPromptHashOverlap:0,modelCalls:0,cloudCalls:0,productionDispatchEnabled:false,evaluationPermitIssued:false};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))prepareGoogleRunAManifest().then(value=>console.log(JSON.stringify(value))).catch(error=>{console.log(JSON.stringify({status:'BLOCKED',code:/^[A-Z_0-9]+$/.test(error?.code??'')?error.code:'RUN_A_MANIFEST_PREPARATION_FAILED',modelCalls:0,cloudCalls:0}));process.exitCode=1;});
