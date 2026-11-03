import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {SQL_LIMITS,normalizeSqlTables,validateSelectSql,adoptIsolatedSqlResult} from './sql-policy.mjs';
const fail=code=>Object.assign(Error(code),{code});
const worker=fileURLToPath(new URL('./sql-worker.mjs',import.meta.url)),policy=fileURLToPath(new URL('./sql-policy.mjs',import.meta.url)),packageFile=fileURLToPath(new URL('../../package.json',import.meta.url));
export function sqlWorkerLaunch({environment=process.env}={}){
 const env={};for(const name of ['SystemRoot','SYSTEMROOT','WINDIR'])if(typeof environment[name]==='string')env[name]=environment[name];
 return{command:process.execPath,args:['--permission','--allow-fs-read='+worker,'--allow-fs-read='+policy,'--allow-fs-read='+packageFile,'--max-old-space-size=128','--no-addons','--disable-proto=throw','--disallow-code-generation-from-strings','--disable-warning=ExperimentalWarning',worker],options:{cwd:path.dirname(worker),env,shell:false,windowsHide:true,stdio:['pipe','pipe','pipe']}};
}
/** Isolated SQL capability, not an OS container or arbitrary-Python sandbox.
 * Selected data are passed on stdin. Worker receives no source-file permissions,
 * filesystem writes, shell, credentials, model transport or network functions. */
export async function executeSqlQuery({sql,tables,timeoutMs=10000,maxRows=SQL_LIMITS.maxResultRows,spawnImpl=spawn}={}){
 validateSelectSql(sql);const transportTables=normalizeSqlTables(tables);if(!Number.isSafeInteger(timeoutMs)||timeoutMs<10||timeoutMs>30000)throw fail('ENGINE_SANDBOX_TIMEOUT_INVALID');
 const body=JSON.stringify({sql,tables:transportTables,maxRows});if(Buffer.byteLength(body)>SQL_LIMITS.maxInputBytes+SQL_LIMITS.maxSqlBytes+4096)throw fail('ENGINE_SANDBOX_INPUT_LIMIT');
 const launch=sqlWorkerLaunch(),started=performance.now();
 return new Promise((resolve,reject)=>{let subprocess,stdout='',stderrBytes=0,settled=false,timer;const finish=(error,result)=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve({...result,latencyMs:performance.now()-started,sandbox:{kind:'SQL_CAPABILITY_SUBPROCESS_V1',heapLimitMiB:128,sqliteHeapLimitMiB:64,timeoutMs,sourceFileReadPermissions:0,filesystemWritePermissions:0,networkFunctionsExposed:0,shellAllowed:false}});};
  const stop=code=>{try{subprocess?.kill();}catch{}finish(fail(code));};
  try{subprocess=spawnImpl(launch.command,launch.args,launch.options);}catch{return finish(fail('ENGINE_SANDBOX_LAUNCH_FAILED'));}
  timer=setTimeout(()=>stop('ENGINE_SANDBOX_TIMEOUT'),timeoutMs);
  subprocess.on('error',()=>stop('ENGINE_SANDBOX_LAUNCH_FAILED'));
  subprocess.stdout.on('data',chunk=>{if(Buffer.byteLength(stdout)+chunk.length>SQL_LIMITS.maxResultBytes+16000)return stop('ENGINE_SANDBOX_OUTPUT_LIMIT');stdout+=chunk.toString('utf8');});
  subprocess.stderr.on('data',chunk=>{stderrBytes+=chunk.length;if(stderrBytes>65536)stop('ENGINE_SANDBOX_STDERR_LIMIT');});
  subprocess.on('close',exit=>{let result;try{result=JSON.parse(stdout);}catch{return finish(fail('ENGINE_SANDBOX_RESULT_INVALID'));}if(exit!==0||result.status!=='ok')return finish(fail(/^ENGINE_[A-Z0-9_]+$/.test(result.code??'')?result.code:'ENGINE_SANDBOX_EXECUTION_FAILED'));if(!Array.isArray(result.columns)||!Array.isArray(result.rows)||result.rowCount!==result.rows.length||result.truncated!==false)return finish(fail('ENGINE_SANDBOX_RESULT_INVALID'));try{adoptIsolatedSqlResult(result,{sql,tables});}catch{return finish(fail('ENGINE_SQL_PROVENANCE_INVALID'));}finish(null,result);});
  subprocess.stdin.on('error',()=>stop('ENGINE_SANDBOX_STDIN_FAILED'));subprocess.stdin.end(body);
 });
}
