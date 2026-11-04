/** Read-only publication check. Reads staged blobs and explicit new public
 * results only; never opens historical protected corpora or environment files.
 * Existing strict scanners are neither changed nor substituted by this check. */
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import {readFile,lstat,realpath} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {assertNightMetadata} from '../src/evaluation/overnight-io.mjs';
import {assertEngineStudyMetadata} from '../src/evaluation/engine-study.mjs';

const need=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
const hash=value=>createHash('sha256').update(value).digest('hex');
const fileId=file=>hash(file).slice(0,16);
const privateSegments=new Set(['.git','.logs','.handoff','.cache','.codex','.aws','node_modules','test-data','private','handoff-private','encrypted-checkpoints','machine-keys','keys','checkpoints']);
const newResults=/^results\/(?:2026-11-02-(?:engine-build(?:-v2)?|engine-inspection-dev|stack-study|tuesday-fix)|2026-11-03-(?:phase-ab|phase-a))\//;
const binary=/\.(?:png|jpe?g|webp|gif|ico|xlsx|docx|pdf)$/i;
const text=/\.(?:mjs|cjs|js|ts|tsx|css|html|md|txt|json|jsonl|csv|yaml|yml|ps1|py)$/i;
const codeOrDocs=/^(?:(?:src|scripts|tests|config|docs|dashboard|app)\/|demo\/)/;
const allowedRootDocs=new Set(['README','README.md','METHOD','METHOD.md','BUILD_LOG','BUILD_LOG.md','LICENSE','LICENSE.md','BLOCKED','BLOCKED.md','MORNING_REPORT.md','TUESDAY_REPORT.md']);
const maxTextBytes=5*1024*1024,maxBinaryBytes=20*1024*1024;

/** Index paths are metadata, not a request to read a file. Reject secrets and
 * private checkpoints even if a caller claims they are harmless fixtures. */
export function validateEnginePublicationPath(input,{explicitResult=false}={}){
 need(typeof input==='string'&&input.length>0&&!/[\0\r\n]/.test(input),'ENGINE_PUBLICATION_PATH_INVALID');
 const file=input.replaceAll('\\','/'),parts=file.split('/'),base=parts.at(-1),lower=base.toLowerCase();
 need(!path.posix.isAbsolute(file)&&!file.startsWith('/')&&!/^[A-Za-z]:/.test(file)&&parts.every(part=>part&&part!=='.'&&part!=='..'),'ENGINE_PUBLICATION_PATH_INVALID');
 need(!parts.some(part=>privateSegments.has(part.toLowerCase()))&&!(lower==='.env'||lower.startsWith('.env.')&&lower!=='.env.example')&&!/\.(?:key|pem|p12|pfx|sqlite|sqlite3|db|enc)(?:\.|$)/i.test(base),'ENGINE_PUBLICATION_PRIVATE_PATH_FORBIDDEN');
 if(explicitResult)need(newResults.test(file),'ENGINE_PUBLICATION_EXPLICIT_RESULT_PATH_FORBIDDEN');
 const isResult=newResults.test(file);
 need(file==='.env.example'||file==='.gitignore'||allowedRootDocs.has(file)||/^(?:package(?:-lock)?\.json)$/.test(file)||codeOrDocs.test(file)||isResult,'ENGINE_PUBLICATION_PATH_OUTSIDE_ALLOWLIST');
 const appSource=/^app\/[^\0\r\n]+\.(?:cs|csproj|svg)$/i;need(file==='.env.example'||file==='app/.env.example'||file==='.gitignore'||file==='LICENSE'||text.test(file)||binary.test(file)||appSource.test(file),'ENGINE_PUBLICATION_FILE_TYPE_FORBIDDEN');
 // Raw datasets cannot be smuggled into the publication roots as assets.
 need(!/(?:^|\/)(?:gpqa|attack|jailbreak|protected-corpus)[^/]*\.(?:jsonl|csv|txt|md)$/i.test(file),'ENGINE_PUBLICATION_PROTECTED_DATA_PATH_FORBIDDEN');
 return{file,isResult,isBinary:binary.test(file)};
}

/** Counts only. Matches and credential fragments never leave this function. */
export function enginePublicationSecretCounts(value){
 need(typeof value==='string','ENGINE_PUBLICATION_TEXT_REQUIRED');
 const patterns={
  providerKey:/\b(?:sk-[A-Za-z0-9_-]{12,}|hf_[A-Za-z0-9]{12,}|AIza[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|ya29\.[A-Za-z0-9_-]{20,})/g,
  bearer:/\bBearer\s+(?!\$\{|process\.|<|\[|TOKEN\b|YOUR_)[A-Za-z0-9._~+/-]{12,}={0,2}/g,
  privateKey:/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g,
  credentialAssignment:/(?:["']?(?:MODEL_API_KEY|GEMINI_API_KEY|OPENROUTER_API_KEY|HF_TOKEN|LLAMA_API_KEY|apiKey|accessToken|authToken)["']?\s*[:=]\s*)["'](?!\$\{|process\.|<|\[|YOUR_|EXAMPLE|REDACTED)\S{12,}?["']/gi
 };
 return Object.fromEntries(Object.entries(patterns).map(([key,pattern])=>[key,[...value.matchAll(pattern)].length]));
}

export function checkEnginePublicationBytes(input,bytes){
 const target=validateEnginePublicationPath(input),buffer=Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes);
 need(buffer.length<=(target.isBinary?maxBinaryBytes:maxTextBytes),'ENGINE_PUBLICATION_FILE_SIZE_LIMIT');
 const result={fileId:fileId(target.file),sha256:hash(buffer),bytes:buffer.length,mode:target.isBinary?'BINARY_HASH_ONLY':'TEXT_CREDENTIAL_CHECK',secretCounts:{}};
 if(target.isBinary)return result;
 const value=buffer.toString('utf8');need(!value.includes('\u0000')&&!value.includes('\uFFFD'),'ENGINE_PUBLICATION_TEXT_ENCODING_INVALID');
 result.secretCounts=enginePublicationSecretCounts(value);if(Object.values(result.secretCounts).some(count=>count!==0))throw Object.assign(Error('ENGINE_PUBLICATION_CREDENTIAL_SCANNER_HIT'),{code:'ENGINE_PUBLICATION_CREDENTIAL_SCANNER_HIT',secretCounts:result.secretCounts});
 if(target.file==='.env.example')for(const line of value.split(/\r?\n/)){const match=/^\s*([A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET))\s*=\s*(.*?)\s*$/.exec(line);if(match)need(match[2]===''||match[2]==='""'||match[2]==="''",'ENGINE_PUBLICATION_ENV_EXAMPLE_SECRET_VALUE');}
 if(target.isResult&&/\.(?:json|jsonl)$/.test(target.file)){
  let records;try{records=target.file.endsWith('.jsonl')?value.split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line)):[JSON.parse(value)];}catch{need(false,'ENGINE_PUBLICATION_RESULT_JSON_INVALID');}
  for(const record of records){assertNightMetadata(record);assertEngineStudyMetadata(record);}
  result.mode='EXISTING_METADATA_ASSERTIONS_AND_CREDENTIAL_CHECK';result.metadataRecords=records.length;
 }
 return result;
}

const execute=promisify(execFile);
async function git(root,args){const result=await execute('git',args,{cwd:root,encoding:'buffer',windowsHide:true,maxBuffer:25*1024*1024});return Buffer.from(result.stdout);}
async function readExplicit(root,file){
 const actualRoot=await realpath(root);let cursor=actualRoot;
 for(const segment of file.split('/')){cursor=path.join(cursor,segment);need(!(await lstat(cursor)).isSymbolicLink(),'ENGINE_PUBLICATION_SYMLINK_FORBIDDEN');}
 const stat=await lstat(cursor);need(stat.isFile()&&stat.size<=(binary.test(file)?maxBinaryBytes:maxTextBytes),'ENGINE_PUBLICATION_EXPLICIT_FILE_INVALID');return readFile(cursor);
}
const safeCode=error=>/^[A-Z][A-Z0-9_]{0,100}$/.test(error?.code??'')?error.code:'ENGINE_PUBLICATION_CHECK_UNAVAILABLE';

/** No worktree traversal, historical fixture matching or arbitrary file reads.
 * Dependencies exist solely for pure mocked tests; the CLI supplies none. */
export async function runEnginePublicationCheck({root,publicResults=[],dependencies={}}={}){
 need(path.isAbsolute(root??'')&&Array.isArray(publicResults),'ENGINE_PUBLICATION_CONFIGURATION_INVALID');
 const gitCall=dependencies.git??(args=>git(root,args)),readResult=dependencies.readExplicit??(file=>readExplicit(root,file)),files=[],failures=[];let trackedCount=0,stagedCount=0;
 try{
  // Read only index path/mode metadata for all tracked entries. Never read
  // historical tracked contents merely to fill a scanner metric.
  const tracked=(await gitCall(['ls-files','--stage','-z'])).toString('utf8').split('\0').filter(Boolean);trackedCount=tracked.length;
  const staged=(await gitCall(['diff','--cached','--name-only','--diff-filter=ACMR','-z'])).toString('utf8').split('\0').filter(Boolean);stagedCount=staged.length;
  for(const entry of tracked){const match=/^(\d{6}) [a-f0-9]+ [0-3]\t([\s\S]+)$/.exec(entry);need(match,'ENGINE_PUBLICATION_INDEX_RECORD_INVALID');const name=match[2];try{const lower=name.replaceAll('\\','/').split('/');need(!lower.some(part=>privateSegments.has(part.toLowerCase()))&&!/^\.env(?:$|\.(?!example$))/i.test(lower.at(-1))&&!/\.(?:key|pem|p12|pfx|sqlite|sqlite3|db|enc)(?:\.|$)/i.test(lower.at(-1)),'ENGINE_PUBLICATION_PRIVATE_PATH_FORBIDDEN');if(staged.includes(name))need(match[1]==='100644'||match[1]==='100755','ENGINE_PUBLICATION_INDEX_MODE_FORBIDDEN');}catch(error){failures.push({fileId:fileId(name),code:safeCode(error)});}}
  // Validate ALL requested/staged paths before opening ANY blob/result.
  for(const name of staged)try{validateEnginePublicationPath(name);}catch(error){failures.push({fileId:fileId(name),code:safeCode(error)});}
  for(const name of publicResults)try{validateEnginePublicationPath(name,{explicitResult:true});}catch(error){failures.push({fileId:fileId(String(name)),code:safeCode(error)});}
  if(!failures.length){for(const name of [...new Set([...staged,...publicResults])])try{const bytes=staged.includes(name)?await gitCall(['show',':'+name]):await readResult(name);files.push(checkEnginePublicationBytes(name,bytes));}catch(error){failures.push({fileId:fileId(name),code:safeCode(error),...(error.code==='ENGINE_PUBLICATION_CREDENTIAL_SCANNER_HIT'?{secretCounts:error.secretCounts}:{})});}}
 }catch(error){failures.push({code:safeCode(error)});}
 return{schemaVersion:1,status:failures.length?'FAIL':'PASS',scope:'STAGED_INDEX_AND_EXPLICIT_NEW_PUBLIC_RESULTS_ONLY',historicalProtectedCorpusScan:'NOT_RUN_USER_FORBIDS_CORPUS_READS',existingStrictScannersChanged:false,trackedPathsChecked:trackedCount,stagedFiles:stagedCount,explicitPublicResults:publicResults.length,filesChecked:files.length,binaryHashOnly:files.filter(file=>file.mode==='BINARY_HASH_ONLY').length,files,failures,cloudCalls:0,modelCalls:0};
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{const publicResults=[];for(let i=2;i<process.argv.length;i++){need(process.argv[i]==='--public-result'&&typeof process.argv[i+1]==='string','ENGINE_PUBLICATION_ARGUMENTS_INVALID');publicResults.push(process.argv[++i]);}const result=await runEnginePublicationCheck({root:path.resolve(fileURLToPath(new URL('../',import.meta.url))),publicResults});console.log(JSON.stringify(result));if(result.status!=='PASS')process.exitCode=1;}
 catch(error){console.log(JSON.stringify({status:'FAIL',code:safeCode(error),cloudCalls:0,modelCalls:0}));process.exitCode=1;}
}
