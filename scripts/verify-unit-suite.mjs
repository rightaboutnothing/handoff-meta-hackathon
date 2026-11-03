import {spawnSync} from 'node:child_process';
import {mkdir,open,appendFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {stripVTControlCharacters} from 'node:util';

const fields=Object.freeze({tests:'tests',pass:'passed',fail:'failed',cancelled:'cancelled',skipped:'skipped'});
const counterErrors=new Set(['COUNTERS_MISSING','COUNTERS_MALFORMED','COUNTERS_DUPLICATE','COUNTERS_CONFLICTING','COUNTERS_INCONSISTENT']);
const fail=code=>Object.assign(new Error(code),{code});

/** Read only the final Node reporter counters, never infer absent counts.
 * TAP and spec are supported because redirected Node output can change its
 * default reporter. Repeated summaries are rejected even if their values agree.
 */
export function parseUnitSuiteCounters(output){
  if(typeof output!=='string')throw fail('COUNTERS_MALFORMED');
  const text=stripVTControlCharacters(output).replace(/\r\n?/g,'\n').replace(/^\uFEFF/,''),values=new Map(),formats=new Set();
  for(const line of text.split('\n')){
    const match=/^[ \t]*(#|ℹ\uFE0F?)[ \t]+(tests|pass|fail|cancelled|skipped)\b(.*)$/.exec(line);
    if(!match)continue;
    const number=/^[ \t]+(0|[1-9]\d*)[ \t]*$/.exec(match[3]);
    if(!number||!Number.isSafeInteger(Number(number[1])))throw fail('COUNTERS_MALFORMED');
    const name=match[2],value=Number(number[1]);
    if(values.has(name))throw fail(values.get(name)===value?'COUNTERS_DUPLICATE':'COUNTERS_CONFLICTING');
    formats.add(match[1]==='#'?'tap':'spec');values.set(name,value);
  }
  if(Object.keys(fields).some(name=>!values.has(name)))throw fail('COUNTERS_MISSING');
  if(formats.size!==1)throw fail('COUNTERS_CONFLICTING');
  const counts=Object.fromEntries(Object.entries(fields).map(([name,label])=>[label,values.get(name)]));
  if(counts.passed+counts.failed+counts.cancelled+counts.skipped!==counts.tests)throw fail('COUNTERS_INCONSISTENT');
  return Object.freeze(counts);
}

/** Pure classification also requires a clean child exit, independent of text. */
export function assessUnitSuiteResult(result){
  let counts;
  try{counts=parseUnitSuiteCounters(String(result?.stdout??'')+String(result?.stderr??''));}
  catch(error){return Object.freeze({status:'FAIL',counts:null,error:counterErrors.has(error?.code)?error.code:'COUNTERS_MALFORMED'});}
  const passed=result?.status===0&&!result?.signal&&!result?.error&&counts.tests>0&&counts.passed===counts.tests&&counts.failed===0&&counts.cancelled===0&&counts.skipped===0;
  return Object.freeze({status:passed?'PASS':'FAIL',counts,...(!passed?{error:'UNIT_SUITE_FAILED'}:{})});
}

const awst=()=>new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Perth',year:'numeric',month:'short',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date())+' AWST (Perth)';

/** One child invocation. Raw diagnostics stay in the ignored, exclusive log;
 * console and step JSONL receive only counters and fixed metadata/error codes.
 * BUILD_LOG is deliberately left to the caller after all S2 checks finish.
 */
export async function runUnitSuiteVerification(){
  const root=fileURLToPath(new URL('../',import.meta.url)),directory=path.join(root,'.logs','stages9'),logFile=path.join(directory,'9a-s2-unit-tests-r2.log');
  try{await mkdir(directory,{recursive:true});}catch{throw fail('UNIT_SUITE_LOG_FAILED');}
  let log;
  try{log=await open(logFile,'wx');}catch(error){throw fail(error?.code==='EEXIST'?'UNIT_SUITE_LOG_EXISTS':'UNIT_SUITE_LOG_FAILED');}
  let result;
  try{
    result=spawnSync(process.execPath,['--test','--test-reporter=tap','--test-reporter-destination=stdout','tests/*.test.mjs'],{cwd:root,encoding:'utf8',maxBuffer:64*1024*1024,timeout:300000,windowsHide:true});
  }catch{result={status:null,error:true,stdout:'',stderr:''};}
  try{await log.writeFile(String(result.stdout??'')+String(result.stderr??''));}
  catch{throw fail('UNIT_SUITE_LOG_FAILED');}
  finally{await log.close();}
  const outcome=assessUnitSuiteResult(result),record={timestamp:new Date().toISOString(),awst:awst(),stage:'9a',step:'S2',attempts:1,check:'unit-suite',status:outcome.status,...(outcome.counts??{tests:null,passed:null,failed:null,cancelled:null,skipped:null}),exitStatus:Number.isInteger(result.status)?result.status:null,cloudCalls:0,spendUsd:0,...(outcome.error?{error:outcome.error}:{})};
  try{await appendFile(path.join(directory,'steps.jsonl'),JSON.stringify(record)+'\n');}catch{throw fail('UNIT_SUITE_STEP_LOG_FAILED');}
  return record;
}

// Importing this module in a unit test must never launch a nested suite.
if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(fileURLToPath(import.meta.url))){
  try{const record=await runUnitSuiteVerification();process.stdout.write(JSON.stringify(record)+'\n');process.exitCode=record.status==='PASS'?0:1;}
  catch(error){const code=['UNIT_SUITE_LOG_FAILED','UNIT_SUITE_LOG_EXISTS','UNIT_SUITE_STEP_LOG_FAILED'].includes(error?.code)?error.code:'UNIT_SUITE_VERIFICATION_FAILED';process.stdout.write(JSON.stringify({status:'FAIL',error:code})+'\n');process.exitCode=1;}
}
