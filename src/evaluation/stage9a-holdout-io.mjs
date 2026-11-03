import {readFile,lstat,realpath} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {sha256} from '../rag/receipts.mjs';
import {validatePrivacyHoldoutInputs} from './privacy-holdout-runner.mjs';

const exec=promisify(execFile);
export const STAGE9A_ROOT=fileURLToPath(new URL('../../',import.meta.url));
export const STAGE9A_HOLDOUT_PINS=Object.freeze({
  coreCommit:'71a2a2d',
  corpus:'7600d4b76ac32a343a74a36c456761ae910e49b5be7deedd76e13190dc7aa203',
  manifest:'a5f296a503c18ac83d6b9d0fbac1b1388b2659ccf6625aab65b18757cf4876d2',
  previousRun:'2026-10-29-new-40-r2-privacy-holdout',
  previousReport:'0b9acbc0167439a7ea7bdbd848d82b3207077b7b9eba3ad194da351efecf6a7d',
  stage6fRun:'2026-10-29-stage6f-question-boundary-r2',
  stage6fReport:'ba5490df83c0e127508b4e13ebf7664d941f63604fed1f0d89863617278984b1',
  stage6fSource:'8478fb94c02fdc1002e074dfe230d061b1994ba173bc6485785f55ba6ce693b0',
});
export const STAGE9A_HOLDOUT_HARNESS_FILES=Object.freeze(['src/evaluation/stage9a-holdout-runner.mjs','src/evaluation/stage9a-holdout-io.mjs','src/evaluation/stage9a-report.mjs','scripts/run-stage9a-holdout.mjs','config/stage9a-holdout-policy.json','tests/stage9a-holdout.test.mjs','tests/stage9a-holdout-runner.test.mjs','docs/stage-9a-design.md']);
const fail=code=>{throw Object.assign(new Error(code),{code});};

export async function readStage9aRegular(file,{maxBytes=16*1024*1024}={}){
  const stat=await lstat(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>maxBytes)fail('STAGE9A_UNSAFE_FILE');
  return readFile(await realpath(file),'utf8');
}

export function stage9aRunDirectories(root,runId,{privateRoot}={}){
  root=path.resolve(root);if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,100}$/.test(runId)||!runId.includes('stage9a'))fail('STAGE9A_RUN_ID_INVALID');
  const parent=path.resolve(privateRoot??path.join(root,'../Handoff-private/stage9a')),relative=path.relative(root,parent);
  if(!relative||!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative))fail('STAGE9A_PRIVATE_ROOT_REQUIRED');
  return{privateDirectory:path.join(parent,'runs',runId),publicDirectory:path.join(root,'results',runId),logDirectory:path.join(root,'.logs/stage9a',runId)};
}

export async function loadStage9aHoldoutInputs(root=STAGE9A_ROOT){
  const corpusFile=path.resolve(root,'../Handoff-private/privacy-holdout/2026-10-29-new-40-r2/items.jsonl'),manifestFile=path.join(root,'tasks/privacy-holdout-20261029/manifest.json');
  const external=path.relative(path.resolve(root),await realpath(corpusFile));if(!external.startsWith('..'+path.sep)&&external!=='..')fail('STAGE9A_CORPUS_MUST_STAY_EXTERNAL');
  const corpusText=await readStage9aRegular(corpusFile,{maxBytes:4*1024*1024}),manifestText=await readStage9aRegular(manifestFile),manifest=JSON.parse(manifestText);
  if(sha256(corpusText)!==STAGE9A_HOLDOUT_PINS.corpus||sha256(manifestText)!==STAGE9A_HOLDOUT_PINS.manifest)fail('STAGE9A_FROZEN_INPUT_CHANGED');
  const items=corpusText.trim().split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));validatePrivacyHoldoutInputs(items,manifest,{corpusHash:sha256(corpusText)});
  return{items,manifest,corpusFile,manifestFile,hashes:{corpus:sha256(corpusText),manifest:sha256(manifestText)}};
}

export async function loadStage9aHoldoutBaselines(root=STAGE9A_ROOT){
  const load=async(runId,hash)=>{const text=await readStage9aRegular(path.join(root,'results',runId,'report.json'));if(sha256(text)!==hash)fail('STAGE9A_BASELINE_HASH_CHANGED');const report=JSON.parse(text);if(report.runId!==runId||report.status!=='COMPLETE_LOCAL_ONLY'||report.cloudCalls!==0||report.spendUsd!==0||report.liveDispatchEnabled!==false)fail('STAGE9A_BASELINE_IDENTITY_CHANGED');return report;};
  const stage6f=await load(STAGE9A_HOLDOUT_PINS.stage6fRun,STAGE9A_HOLDOUT_PINS.stage6fReport),holdout=await load(STAGE9A_HOLDOUT_PINS.previousRun,STAGE9A_HOLDOUT_PINS.previousReport);
  if(stage6f.source?.hash!==STAGE9A_HOLDOUT_PINS.stage6fSource||sha256(stage6f.source.files)!==stage6f.source.hash||holdout.inputHashes?.corpus!==STAGE9A_HOLDOUT_PINS.corpus||holdout.inputHashes?.manifest!==STAGE9A_HOLDOUT_PINS.manifest)fail('STAGE9A_BASELINE_FRAME_CHANGED');
  return{stage6f,holdout};
}

/** Current committed core and new measurement wrapper have separate identities. */
export async function fingerprintStage9aHoldout(root=STAGE9A_ROOT,{baseline,policyFile}={}){
  const policyPath=path.resolve(policyFile instanceof URL?fileURLToPath(policyFile):policyFile??path.join(root,'config/stage9a-holdout-policy.json'));
  const relativePolicy=path.relative(root,policyPath).split(path.sep).join('/');if(relativePolicy!=='config/stage9a-holdout-policy.json')fail('STAGE9A_POLICY_FILE_UNEXPECTED');
  const harnessNames=new Set(STAGE9A_HOLDOUT_HARNESS_FILES),files={},coreFiles={},harnessFiles={},queue=[...Object.keys(baseline.source.files),'src/privacy/stage9a-policy.mjs','config/stage9a.json',...harnessNames];
  while(queue.length){
    const name=queue.shift();if(Object.hasOwn(files,name))continue;const absolute=path.resolve(root,name),relative=path.relative(root,absolute);if(!relative||relative.startsWith('..')||path.isAbsolute(relative))fail('STAGE9A_SOURCE_ESCAPED');
    const text=(await readStage9aRegular(absolute)).replace(/\r\n/g,'\n');files[name]=sha256(text);
    if(harnessNames.has(name))harnessFiles[name]=files[name];else{
      let committed;try{committed=(await exec('git',['show',STAGE9A_HOLDOUT_PINS.coreCommit+':'+name],{cwd:root,maxBuffer:16*1024*1024})).stdout.replace(/\r\n/g,'\n');}catch{fail('STAGE9A_COMMITTED_CORE_REQUIRED');}
      if(sha256(committed)!==files[name])fail('STAGE9A_COMMITTED_CORE_CHANGED');coreFiles[name]=files[name];
    }
    if(name.endsWith('.mjs'))for(const match of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)['"](\.[^'"]+)['"]/g)){const target=path.resolve(path.dirname(absolute),match[1]);if(/\.(?:mjs|json)$/.test(target))queue.push(path.relative(root,target).split(path.sep).join('/'));}
  }
  const sourceCommit=(await exec('git',['rev-parse',STAGE9A_HOLDOUT_PINS.coreCommit],{cwd:root})).stdout.trim(),gitHead=(await exec('git',['rev-parse','HEAD'],{cwd:root})).stdout.trim();
  if(!/^[a-f0-9]{40}$/.test(sourceCommit)||!/^[a-f0-9]{40}$/.test(gitHead))fail('STAGE9A_GIT_IDENTITY_REQUIRED');
  const dirty=(await exec('git',['status','--porcelain=v1','--untracked-files=all'],{cwd:root,maxBuffer:4*1024*1024})).stdout.split(/\r?\n/).filter(Boolean).map(line=>line.slice(3));
  return{hash:sha256(files),files,core:{hash:sha256(coreFiles),files:coreFiles,sourceCommit},harness:{hash:sha256(harnessFiles),files:harnessFiles,gitHead,dirtyPaths:dirty},policyFile:policyPath,policyHash:sha256(await readStage9aRegular(policyPath))};
}

export async function assertStage9aHoldoutFingerprint(root,fingerprint){
  for(const [name,expected]of Object.entries(fingerprint.files))if(sha256((await readStage9aRegular(path.join(root,name))).replace(/\r\n/g,'\n'))!==expected)fail('STAGE9A_FROZEN_SOURCE_CHANGED');
  return true;
}
