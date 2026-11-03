/** Inert sealing only. The sole historical plan read is programmatically
 * projected to its budget locator/identity; no request/system text is used. */
import {readFile,open,mkdir,lstat,realpath} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildGoogleRunASealedPlans} from '../src/evaluation/google-run-a-seal.mjs';
const root=path.resolve(fileURLToPath(new URL('../',import.meta.url))),digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const rootPlanHash='c55ea26b9b34d39ca94e222917643a76591ed204a53e21c319678cef21bacad7',manifestHash='f32e648e1392b00af340457bad433341d7b870a78ca41a32104180aa73fb99bd';
const fail=code=>Object.assign(Error(code),{code});
async function absent(file){try{await lstat(file);throw fail('RUN_A_ACTIVE_ARM_MUST_BE_ABSENT');}catch(error){if(error.code!=='ENOENT')throw error;}}
async function regularSource(file){const stat=await lstat(file),canonicalRoot=await realpath(root),expected=path.resolve(canonicalRoot,path.relative(root,file));if(!stat.isFile()||stat.isSymbolicLink()||stat.size>10*1024*1024||(await realpath(file)).toLowerCase()!==expected.toLowerCase())throw fail('RUN_A_SEAL_SOURCE_FILE_INVALID');return readFile(file);}
async function fixed(file,bytes){await mkdir(path.dirname(file),{recursive:true});if((await lstat(path.dirname(file))).isSymbolicLink())throw fail('RUN_A_SEAL_OUTPUT_SYMLINK');let old;try{old=await regularSource(file);}catch(error){if(error.code!=='ENOENT')throw error;}if(old){if(digest(old)!==digest(bytes))throw fail('RUN_A_SEAL_ALREADY_EXISTS_CHANGED');return;}const h=await open(file,'wx',0o600);try{await h.writeFile(bytes);await h.sync();}finally{await h.close();}}
export async function sealGoogleRunAPreparation(){
 const raw=await regularSource(path.join(root,'config/e2e-plan.json'));if(digest(raw)!==rootPlanHash)throw fail('RUN_A_SHARED_PARENT_IDENTITY_CHANGED');
 // Do not access or emit any parent payload/system prompt or private item.
 const parent=JSON.parse(raw),budgetIdentity={directory:path.resolve(root,parent.persistence.privateDirectory,'budget'),runId:parent.runId,planHash:rootPlanHash,maxCalls:parent.dataset.maximumPaidRequestsBeforeLocalChecksAndRetries*3,capUsd:parent.evaluationPermit.capUsd};
 const bytes=await regularSource(path.join(root,'config/google-run-a-manifest.json'));if(digest(bytes)!==manifestHash)throw fail('RUN_A_ID_MANIFEST_CHANGED');
 const sourceFiles={};for(const name of ['src/evaluation/google-run-a-seal.mjs','src/evaluation/google-run-a-execution.mjs','src/evaluation/google-run-a-bindings.mjs','src/evaluation/local-first-router.mjs','src/evaluation/local-first-service.mjs','src/evaluation/local-first-evaluation-adapter.mjs','src/evaluation/local-first-ledger.mjs','src/evaluation/e2e-policy.mjs','src/evaluation/e2e-budget.mjs','src/evaluation/e2e-cloud.mjs','src/privacy/span-preserving-boundary.mjs','config/local-first-router.json','scripts/seal-google-run-a.mjs'])sourceFiles[name]=digest(await regularSource(path.join(root,name)));
 const sealed=buildGoogleRunASealedPlans({root,manifest:JSON.parse(bytes),manifestFileHash:manifestHash,budgetIdentity,sourceFiles});
 for(const child of sealed.children)await absent(child.plan.evaluationPermit.armFile);
 for(const child of sealed.children)await fixed(path.join(root,child.file),child.bytes);
 const bundleFile='config/google-run-a-plans/bundle.json';await fixed(path.join(root,bundleFile),sealed.bundleBytes);
 return{status:sealed.bundle.status,bundleFile,bundleHash:digest(sealed.bundleBytes),children:sealed.bundle.children,items:50,armCells:150,maximumPhysicalAttempts:450,armFilesCreated:0,authoritiesInstantiated:0,budgetReservationsCreated:0,baselinePhase:sealed.bundle.baselinePhase,liveLaunchAllowed:false,productionDispatchEnabled:false,cloudCalls:0,modelCalls:0};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))sealGoogleRunAPreparation().then(value=>console.log(JSON.stringify(value))).catch(error=>{console.log(JSON.stringify({status:'BLOCKED',code:/^[A-Z][A-Z_0-9]+$/.test(error?.code??'')?error.code:'RUN_A_SEAL_FAILED',cloudCalls:0,modelCalls:0,activePermitsCreated:0}));process.exitCode=2;});
