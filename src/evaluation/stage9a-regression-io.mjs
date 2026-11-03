import {readFile} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {sha256} from '../rag/receipts.mjs';
import {loadStage6fInputs,loadStage6fQuality} from './stage6f-io.mjs';
import {readStage9aRegular,loadStage9aHoldoutBaselines,fingerprintStage9aHoldout} from './stage9a-holdout-io.mjs';

export const STAGE9A_REGRESSION_ROOT=fileURLToPath(new URL('../../',import.meta.url));
export const STAGE9A_REGRESSION_RUN_ID='2026-10-30-stage9a-stage6f-r2-ollama04013-v2';
export const STAGE9A_REGRESSION_HARNESS_FILES=Object.freeze(['src/evaluation/stage9a-regression-io.mjs','src/evaluation/stage9a-regression-runner.mjs','src/evaluation/stage9a-regression-report.mjs','scripts/run-stage9a-regression.mjs','config/stage9a-regression-policy.json','config/stage9a-regression-method-v2.json','config/ollama-demo-pin.json','tests/stage9a-regression-report.test.mjs','tests/stage9a-regression-io.test.mjs']);
const s3Directory='results/2026-10-29-stage9a-new40';
const priorFailureDirectory='results/2026-10-30-stage9a-stage6f-r2';
const s3SourceHash='6d3ad0bca3107901433e2e76cff07ebed15a3a7b7e81b2db515ba15b48862237';
const exec=promisify(execFile),fail=code=>{throw Object.assign(new Error(code),{code});};
const json=text=>JSON.parse(text.replace(/^\uFEFF/,''));

export function validateStage9aRegressionMethod(method){
  const keys=['schemaVersion','methodId','runId','expectedOllamaVersion','baselineRunId','baselineOllamaVersion','modelSeed','modelsAndThresholdsUnchanged','cloudCallsAllowed','authorizedChange','comparisonCaveat'];
  if(!method||Object.keys(method).sort().join(',')!==keys.sort().join(',')||method.schemaVersion!==1||method.methodId!=='stage9a-s4-ollama-0.40.13-v2'||method.runId!==STAGE9A_REGRESSION_RUN_ID||method.expectedOllamaVersion!=='0.40.13'||method.baselineRunId!=='2026-10-29-stage6f-question-boundary-r2'||method.baselineOllamaVersion!=='0.40.12'||method.modelSeed!==20261027||method.modelsAndThresholdsUnchanged!==true||method.cloudCallsAllowed!==false||typeof method.authorizedChange!=='string'||typeof method.comparisonCaveat!=='string')fail('STAGE9A_REGRESSION_METHOD_INVALID');
  return true;
}

export function validateStage9aRuntimePin(pin){
  if(!pin||pin.schemaVersion!==1||pin.status!=='PASS'||pin.version!=='0.40.13'||!/^[a-f0-9]{64}$/.test(pin.binarySha256??'')||!/^[a-f0-9]{64}$/.test(pin.libraryManifestSha256??'')||!Number.isSafeInteger(pin.libraryFiles)||pin.libraryFiles<1||pin.autoUpdateEnabled!==false||pin.trayStartupDisabled!==true||pin.headlessStartupEnabled!==true||pin.stagedUpdateQuarantined!==true||pin.isolatedServer!==true||pin.modelDigestsUnchanged!==true||!Number.isSafeInteger(pin.modelCount)||pin.modelCount<4||pin.localOnlyHost!=='127.0.0.1:11434'||pin.modelPredictionCalls!==0||pin.cloudCalls!==0||pin.spendUsd!==0||pin.runtimeLocation!=='%LOCALAPPDATA%/Handoff/ollama-pins/0.40.13')fail('STAGE9A_REGRESSION_RUNTIME_PIN_INVALID');
  return true;
}

export function stage9aRegressionDirectories(root,runId,{privateRoot}={}){
  root=path.resolve(root);
  if(typeof runId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,100}$/.test(runId)||!runId.includes('stage9a'))fail('STAGE9A_REGRESSION_RUN_ID_INVALID');
  const parent=path.resolve(privateRoot??path.join(root,'../Handoff-private/stage9a-regression')),relative=path.relative(root,parent);
  if(!relative||!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative))fail('STAGE9A_REGRESSION_PRIVATE_ROOT_REQUIRED');
  return{privateDirectory:path.join(parent,'runs',runId),publicDirectory:path.join(root,'results',runId),logDirectory:path.join(root,'.logs/stage9a-regression',runId)};
}

export async function loadStage9aRegressionInputs(root=STAGE9A_REGRESSION_ROOT){
  root=path.resolve(root);
  const method=json(await readStage9aRegular(path.join(root,'config/stage9a-regression-method-v2.json')));validateStage9aRegressionMethod(method);
  const runtimePin=json(await readStage9aRegular(path.join(root,'config/ollama-demo-pin.json')));validateStage9aRuntimePin(runtimePin);
  const {stage6f:baselineR2}=await loadStage9aHoldoutBaselines(root),inputs=await loadStage6fInputs({root}),quality=await loadStage6fQuality(inputs);
  if(baselineR2.environment.ollamaVersion!==method.baselineOllamaVersion)fail('STAGE9A_REGRESSION_BASELINE_RUNTIME_CHANGED');
  if(inputs.items.length!==522||inputs.multicountry.length!==60||quality.rows.length!==11||sha256(inputs.inputHashes)!==sha256(baselineR2.inputHashes)||quality.hash!==baselineR2.qualitySourceHash)fail('STAGE9A_REGRESSION_FROZEN_FRAME_CHANGED');
  const s3Checkpoint=json(await readStage9aRegular(path.join(root,s3Directory,'checkpoint.json'))),s3Text=await readStage9aRegular(path.join(root,s3Directory,'report.json')),s3Report=json(s3Text);
  if(s3Checkpoint.completedStep!=='9a-S3'||s3Checkpoint.finishedRows!==160||s3Checkpoint.sourceHash!==s3SourceHash||s3Checkpoint.reportSha256!==sha256(s3Text)||s3Report.provenance?.identityHash!==s3Checkpoint.identityHash||s3Report.status!=='COMPLETE_LOCAL_ONLY')fail('STAGE9A_REGRESSION_S3_CHECKPOINT_CHANGED');
  const stage6Root=path.resolve(process.env.STAGE6_PRIVATE_ROOT??path.join(root,'../Handoff-private/stage6')),countryRoot=inputs.multicountrySourceRoot??path.resolve(process.env.STAGE6B_PRIVATE_ROOT??path.join(root,'../Handoff-private/stage6b'));
  const inputFiles={frozenCorpus:{file:path.join(stage6Root,'corpus.jsonl'),hash:inputs.inputHashes.frozenCorpus,canonical:false},frozenManifest:{file:path.join(stage6Root,'manifest.json'),hash:inputs.inputHashes.frozenManifest,canonical:true},multicountry:{file:path.join(countryRoot,'multicountry.jsonl'),hash:inputs.inputHashes.multicountry,canonical:false},multicountryManifest:{file:path.join(countryRoot,'multicountry-manifest.json'),hash:inputs.inputHashes.multicountryManifest,canonical:true}};
  const pointerFile=path.join(root,'results/stage5-latest.json'),pointer=json(await readStage9aRegular(pointerFile));
  if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,120}$/.test(pointer.directory))fail('STAGE9A_REGRESSION_QUALITY_SOURCE_INVALID');
  const qualityFiles=[pointerFile,path.join(root,'results',pointer.directory,'report.json'),path.join(root,'tasks/comparison/items.jsonl'),...quality.rows.filter(row=>row.task.suite==='company-rag').map(row=>path.join(root,'.logs/stage2/2026-10-28-stage2-complete-retrieval/contexts',sha256(row.id)+'.json'))];
  const qualitySourceFiles=[];for(const file of [...new Set(qualityFiles)])qualitySourceFiles.push({file,hash:sha256(await readFile(file))});
  if((await loadStage6fQuality(inputs)).hash!==quality.hash)fail('STAGE9A_REGRESSION_QUALITY_CHANGED');
  return{root,method,runtimePin,inputs,quality,baselineR2,s3Checkpoint,s3Report,hashes:{...inputs.inputHashes,quality:quality.hash,method:sha256(method),runtimePin:sha256(runtimePin),s3Report:s3Checkpoint.reportSha256,s3Checkpoint:sha256(await readFile(path.join(root,s3Directory,'checkpoint.json'))),priorFailure:sha256(await readFile(path.join(root,priorFailureDirectory,'failure.json'))),priorRuntimeDiagnostic:sha256(await readFile(path.join(root,priorFailureDirectory,'runtime-mismatch.json')))},inputFiles,qualitySourceFiles};
}

/** Existing core and S3 stay committed and byte-identical; S4 is a new graph. */
export async function fingerprintStage9aRegression(root=STAGE9A_REGRESSION_ROOT,{policyFile}={}){
  root=path.resolve(root);
  const {stage6f}=await loadStage9aHoldoutBaselines(root),base=await fingerprintStage9aHoldout(root,{baseline:stage6f});
  if(base.hash!==s3SourceHash)fail('STAGE9A_REGRESSION_S3_SOURCE_CHANGED');
  const policyPath=path.resolve(policyFile instanceof URL?fileURLToPath(policyFile):policyFile??path.join(root,'config/stage9a-regression-policy.json'));
  if(path.relative(root,policyPath).split(path.sep).join('/')!=='config/stage9a-regression-policy.json')fail('STAGE9A_REGRESSION_POLICY_FILE_UNEXPECTED');
  const files={...base.files},harnessFiles={},queue=[...STAGE9A_REGRESSION_HARNESS_FILES,...['checkpoint.json','report.json','provenance.json','summary.md'].map(name=>s3Directory+'/'+name),...['failure.json','runtime-mismatch.json'].map(name=>priorFailureDirectory+'/'+name),'docs/stage9a-resume.md'];
  const committedS3Files=new Set([...Object.keys(base.harness.files),...['checkpoint.json','report.json','provenance.json','summary.md'].map(name=>s3Directory+'/'+name),'docs/stage9a-resume.md']);
  while(queue.length){
    const name=queue.shift();if(Object.hasOwn(harnessFiles,name))continue;
    const absolute=path.resolve(root,name),relative=path.relative(root,absolute);if(!relative||relative.startsWith('..')||path.isAbsolute(relative))fail('STAGE9A_REGRESSION_SOURCE_ESCAPED');
    const text=(await readStage9aRegular(absolute)).replace(/\r\n/g,'\n');
    if(Object.hasOwn(files,name)){if(files[name]!==sha256(text))fail('STAGE9A_REGRESSION_SOURCE_CHANGED');continue;}
    files[name]=sha256(text);harnessFiles[name]=files[name];
    if(name.endsWith('.mjs'))for(const match of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)['"](\.[^'"]+)['"]/g)){const target=path.resolve(path.dirname(absolute),match[1]);if(/\.(?:mjs|json)$/.test(target))queue.push(path.relative(root,target).split(path.sep).join('/'));}
  }
  for(const name of committedS3Files){let committed;try{committed=(await exec('git',['show','1ffab62:'+name],{cwd:root,maxBuffer:32*1024*1024,windowsHide:true})).stdout.replace(/\r\n/g,'\n');}catch{fail('STAGE9A_REGRESSION_COMMITTED_S3_REQUIRED');}if(sha256(committed)!==files[name])fail('STAGE9A_REGRESSION_COMMITTED_S3_CHANGED');}
  const gitHead=(await exec('git',['rev-parse','HEAD'],{cwd:root,windowsHide:true})).stdout.trim(),dirty=(await exec('git',['status','--porcelain=v1','--untracked-files=all'],{cwd:root,windowsHide:true,maxBuffer:4*1024*1024})).stdout.split(/\r?\n/).filter(Boolean).map(line=>line.slice(3));
  if(!/^[a-f0-9]{40}$/.test(gitHead))fail('STAGE9A_REGRESSION_GIT_IDENTITY_INVALID');
  return{hash:sha256(files),files,core:base.core,priorS3:{sourceHash:base.hash,commit:'1ffab62',harnessHash:base.harness.hash},harness:{hash:sha256(harnessFiles),files:harnessFiles,gitHead,dirtyPathCount:dirty.length,dirtyPathHashes:dirty.map(sha256)},policyFile:policyPath,configHash:sha256(await readStage9aRegular(policyPath))};
}

export async function assertStage9aRegressionFingerprint(root,source){
  for(const [name,expected]of Object.entries(source.files))if(sha256((await readStage9aRegular(path.join(root,name))).replace(/\r\n/g,'\n'))!==expected)fail('STAGE9A_REGRESSION_SOURCE_CHANGED');
  return true;
}

export async function assertStage9aRegressionInputsUnchanged(root,input){
  for(const value of Object.values(input.inputFiles)){const text=await readFile(value.file,'utf8'),actual=value.canonical?sha256(json(text)):sha256(text);if(actual!==value.hash)fail('STAGE9A_REGRESSION_INPUT_CHANGED');}
  for(const value of input.qualitySourceFiles)if(sha256(await readFile(value.file))!==value.hash)fail('STAGE9A_REGRESSION_QUALITY_CHANGED');
  return true;
}
