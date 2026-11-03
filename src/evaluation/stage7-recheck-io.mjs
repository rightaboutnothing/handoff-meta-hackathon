import {readFile,lstat,realpath,readdir} from 'node:fs/promises';
import path from 'node:path';
import {sha256} from '../rag/receipts.mjs';
import {ROOT as BASE_ROOT,loadResearchGateInputs,validateResearchDefault} from './research-gates-io.mjs';
export const ROOT=BASE_ROOT,RUN_ID='2026-10-31-intent-repair-stage7-v2';
const fail=code=>{throw Object.assign(new Error(code),{code});};
const regular=async file=>{const stat=await lstat(file);if(!stat.isFile()||stat.isSymbolicLink())fail('RECHECK_UNSAFE_FILE');return readFile(await realpath(file),'utf8');};
const json=async file=>JSON.parse((await regular(file)).replace(/^\uFEFF/,''));
const initial=['config/stage7-recheck-method.json','config/intent-development-manifest.json','docs/stage7-intent-recheck.md','src/privacy/intent-repair-boundary.mjs','src/evaluation/intent-development.mjs','src/evaluation/stage7-recheck-io.mjs','src/evaluation/stage7-recheck-engine.mjs','src/evaluation/stage7-recheck-runner.mjs','src/evaluation/guard-repeatability.mjs','scripts/run-stage7-recheck.mjs','scripts/generate-intent-development.mjs','scripts/run-intent-development.mjs'];
export function validateStage7RecheckMethod(method){
 const fixed={schemaVersion:1,methodId:'final-intent-preservation-stage7-v2',runId:RUN_ID,referenceSourceHash:'3e3ffe33cd22a6d2f469000bf07f641cbd4962d4e33a9c0387e6102bb655e093',lockedConfigFile:'config/research-default.json',lockedConfigSha256:'a68bc93a883ebb1add3f9d6c8a25f799814af2d2813be9f42ec002cb7c2eac8c',referenceBoundaryFile:'src/privacy/meta-rewrite-study-boundary.mjs',candidateBoundaryFile:'src/privacy/intent-repair-boundary.mjs',developmentOnly:{fixtureCount:24,frozenEvaluationProbes:0,lateFindingFaultInjectionAllowed:true,faultInjectionDuringEvaluation:false},lateIntentRepair:{maxRounds:1,strictValidatorsUnchanged:true,latchAllPrivacyFindings:true,guardVerdictsImmutable:true},repeatability:{safeItems:74,trialsPerItem:5,totalTrials:370,maxItemsWithVerdictFlip:0,fullBatchBeforeFlipGate:true,guardOnly:true,votingForRelease:false},gateOrder:['development','implementation-tests-and-scans','guard-repeatability','fresh-gate-a-and-safe-rate','stage7-evasion','stage7-country','stage7-inbound','stage7-local-applications'],cloudCallsAllowed:false,dispatchEnabled:false};
 if(!method||Object.entries(fixed).some(([key,value])=>!Object.hasOwn(method,key)||sha256(method[key])!==sha256(value))||Object.keys(method).some(key=>key!=='notes'&&!Object.hasOwn(fixed,key))||!Array.isArray(method.notes)||method.notes.some(value=>typeof value!=='string'))fail('RECHECK_METHOD_CHANGED');return true;
}
/** The exact strict validator/helper block stays byte-identical, including
 * action/topic/constraint grammars and the existing acceptance predicate. */
export function strictIntentValidatorBlock(body){const start=body.indexOf('const knownSafe='),end=body.indexOf('function sanitizedStage(');if(start<0||end<=start)fail('RECHECK_VALIDATOR_BLOCK_MISSING');return body.slice(start,end).replace(/\r\n/g,'\n');}
async function fingerprint(root,base){
 const files={...base.source.files},queue=[...initial];
 for(const directory of ['src/privacy','src/evaluation','scripts','tests'])for(const name of await readdir(path.join(root,directory)))if(/^(?:intent-(?:repair|development)|stage7-recheck|guard-repeatability)/.test(name)&&/\.(?:mjs|json)$/.test(name))queue.push(directory+'/'+name);
 while(queue.length){const name=queue.shift();if(Object.hasOwn(files,name))continue;const target=path.resolve(root,name),relative=path.relative(root,target);if(!relative||relative.startsWith('..')||path.isAbsolute(relative))fail('RECHECK_SOURCE_ESCAPED');const body=(await regular(target)).replace(/\r\n/g,'\n');files[name]=sha256(body);if(name.endsWith('.mjs'))for(const match of body.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)['"](\.[^'"]+)['"]/g)){const next=path.resolve(path.dirname(target),match[1]);if(/\.(?:mjs|json)$/.test(next))queue.push(path.relative(root,next).split(path.sep).join('/'));}}
 return{hash:sha256(files),files,previousSourceHash:base.source.hash};
}
export async function loadStage7RecheckInputs(root=ROOT){
 root=path.resolve(root);const recheckMethod=await json(path.join(root,'config/stage7-recheck-method.json'));validateStage7RecheckMethod(recheckMethod);
 const base=await loadResearchGateInputs(root);if(base.source.hash!==recheckMethod.referenceSourceHash||sha256(await regular(path.join(root,recheckMethod.lockedConfigFile)))!==recheckMethod.lockedConfigSha256)fail('RECHECK_LOCKED_DEFAULT_CHANGED');
 const reference=await regular(path.join(root,recheckMethod.referenceBoundaryFile)),candidate=await regular(path.join(root,recheckMethod.candidateBoundaryFile));if(sha256(strictIntentValidatorBlock(reference))!==sha256(strictIntentValidatorBlock(candidate)))fail('RECHECK_STRICT_VALIDATOR_CHANGED');
 const extraInputs=[...base.extraInputFiles,...Object.values(base.frame.inputFiles),...base.base.referenceFiles.map(([name,hash])=>({file:path.join(root,'results',base.base.method.referenceRunId,name),hash})),{file:path.join(root,'results','2026-10-30-stage9b-injection-study-v1','positions.json'),hash:base.referencePositionsHash}];
 const source=await fingerprint(root,base),inputs={...base,baseResearchInputs:base,source,recheckMethod,extraInputs,strictValidatorSha256:sha256(strictIntentValidatorBlock(reference))};
 await assertStage7RecheckIntegrity(root,inputs);return inputs;
}
/** One flat pass covers the union of all frozen files/inputs. It avoids
 * repeated nested parsing without removing any prior hash comparison. */
export async function assertStage7RecheckIntegrity(root,inputs){
 validateStage7RecheckMethod(inputs.recheckMethod);validateResearchDefault(inputs.method);
 if(process.env.CLOUD_BUDGET_USD!==undefined)fail('RECHECK_CLOUD_BUDGET_MUST_BE_UNSET');
 for(const [name,expected]of Object.entries(inputs.source.files))if(sha256((await regular(path.join(root,name))).replace(/\r\n/g,'\n'))!==expected)fail('RECHECK_SOURCE_CHANGED');
 for(const input of inputs.extraInputs){const value=await regular(input.file);if((input.canonical?sha256(JSON.parse(value.replace(/^\uFEFF/,''))):sha256(value))!==input.hash)fail('RECHECK_INPUT_CHANGED');}
 if(sha256(await regular(path.join(root,inputs.recheckMethod.lockedConfigFile)))!==inputs.recheckMethod.lockedConfigSha256)fail('RECHECK_LOCKED_DEFAULT_CHANGED');
 return true;
}
