/** Early, fail-closed unit-test sandbox. Synthetic temp fixtures are allowed;
 * credentials, saved questions, private corpora and real transports are not. */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {syncBuiltinESMExports,createRequire,registerHooks} from 'node:module';
import child from 'node:child_process';
import net from 'node:net';
import tls from 'node:tls';
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import {createHash} from 'node:crypto';

const root=process.env.HANDOFF_UNIT_SOURCE_ROOT,sandbox=process.env.HANDOFF_UNIT_SANDBOX,log=process.env.HANDOFF_UNIT_GUARD_LOG;
if(!root||!sandbox||!log)throw Error('LOCAL_FIRST_GUARD_CONFIGURATION_INVALID');
const originals={appendFileSync:fs.appendFileSync,readFileSync:fs.readFileSync,realpathSync:fs.realpathSync,spawn:child.spawn,spawnSync:child.spawnSync,execFile:child.execFile,execFileSync:child.execFileSync};
const normalize=value=>path.resolve(value).toLowerCase(),inside=(base,file)=>file===base||file.startsWith(base+path.sep),safeRoot=normalize(root),safeSandbox=normalize(sandbox),guardFile=import.meta.url;
const isolatedSource=process.env.HANDOFF_UNIT_ISOLATED_SOURCE==='true',originalRoot=process.env.HANDOFF_UNIT_ORIGINAL_ROOT??root,dependencyPath=path.resolve(process.env.HANDOFF_UNIT_DEPENDENCIES??path.join(root,'node_modules')),dependencyDirectory=normalize(dependencyPath),nativeAudit=process.env.HANDOFF_UNIT_NATIVE_SQLITE_AUDIT==='retrieval-v1',nativeProofFile=process.env.HANDOFF_UNIT_NATIVE_PROOF;
const nativePermissionEnabled=Boolean(process.permission&&!process.permission.has('fs.read'));
if(isolatedSource&&(!inside(safeSandbox,safeRoot)||safeRoot===safeSandbox)||!isolatedSource&&process.permission?.has('fs.read',root)||!nativePermissionEnabled&&!nativeAudit||nativeAudit&&(!isolatedSource||normalize(process.argv[1]??'')!==normalize(path.join(root,'tests/retrieval.test.mjs'))||createHash('sha256').update(originals.readFileSync(path.join(root,'tests/retrieval.test.mjs'),'utf8').replace(/\r\n/g,'\n')).digest('hex')!=='f65e219e7256577631258da359e0eb6f0280b273ad638d19ef605d1741e45e18'))throw Error('LOCAL_FIRST_GUARD_CONFIGURATION_INVALID');
const dashboardSourceFiles=['stage5-results','privacy-results','stage4-results','stage6-results','comparison-results','company-data','local-live'].map(name=>'dashboard/server/'+name+'.mjs');
const sourceDirectoryPaths=[...['src','scripts','tests','config','node_modules'].map(name=>path.join(root,name)),dependencyPath],sourceFilePaths=[...['package.json','package-lock.json','.gitignore',...dashboardSourceFiles].map(name=>path.join(root,name)),...(isolatedSource?[path.join(originalRoot,'package.json')]:[])],sourceDirectories=sourceDirectoryPaths.map(normalize),sourceFiles=sourceFilePaths.map(normalize);
// Windows' native permission resolver rejects the junction directory before
// opening a package. Redirect source-only bare imports to the identical
// installed package tree, preserving normal dependency-to-dependency lookup.
if(isolatedSource)registerHooks({resolve(specifier,context,nextResolve){let parent;try{parent=context.parentURL?.startsWith('file:')?normalize(fileURLToPath(context.parentURL)):null;}catch{}if(parent&&inside(safeRoot,parent)&&!specifier.startsWith('.')&&!specifier.startsWith('/')&&!specifier.startsWith('#')&&!/^[A-Za-z][A-Za-z0-9+.-]*:/.test(specifier))return nextResolve(specifier,{...context,parentURL:pathToFileURL(path.join(originalRoot,'package.json')).href});return nextResolve(specifier,context);}});
const directoryMetadataRaw=process.env.HANDOFF_UNIT_DIRECTORY_METADATA??'[]',directoryMetadata=JSON.parse(directoryMetadataRaw),directoryRealpaths=new Map();
if(!Array.isArray(directoryMetadata))throw Error('LOCAL_FIRST_DIRECTORY_METADATA_INVALID');
for(const entry of directoryMetadata){if(!entry||typeof entry.requested!=='string'||typeof entry.canonical!=='string'||![safeRoot,normalize(path.join(root,'results'))].includes(normalize(entry.requested))||directoryRealpaths.has(normalize(entry.requested))||!entry.identity||!Number.isFinite(entry.identity.dev)||!Number.isFinite(entry.identity.ino))throw Error('LOCAL_FIRST_DIRECTORY_METADATA_INVALID');directoryRealpaths.set(normalize(entry.requested),entry.canonical);}
function brokeredRealpath(value,options){let name;try{name=normalize(value instanceof URL?fileURLToPath(value):Buffer.isBuffer(value)?value.toString():value);}catch{return null;}if(!directoryRealpaths.has(name))return null;const encoding=typeof options==='string'?options:options?.encoding;return{value:encoding==='buffer'?Buffer.from(directoryRealpaths.get(name)):directoryRealpaths.get(name)};}
const testFile=/^tests\/[A-Za-z0-9_./-]+\.test\.(?:mjs|cjs|js)$/.test(process.env.HANDOFF_UNIT_TEST_FILE??'')?process.env.HANDOFF_UNIT_TEST_FILE:null;
function resourceMetadata(value){if(typeof value!=='string')return{};const relative=path.relative(safeRoot,value).replaceAll('\\','/'),hint=inside(safeRoot,value)&&/^[A-Za-z0-9_./:-]{1,220}$/.test(relative)?relative:null;return{resourceHash:createHash('sha256').update(value).digest('hex'),...(hint?{repositoryRelativePath:hint}:{})};}
const deny=(category,operation,resource)=>{try{originals.appendFileSync(log,JSON.stringify({category,operation,pid:process.pid,testFile,...resourceMetadata(resource)})+'\n');}catch{}const error=Object.assign(Error('LOCAL_FIRST_GUARD_DENIED'),{code:'EACCES',guardCode:'LOCAL_FIRST_'+category});throw error;};
function checked(value,operation,{write=false}={}){
 if(typeof value==='number')return value;
 let file;try{file=normalize(value instanceof URL?fileURLToPath(value):Buffer.isBuffer(value)?value.toString():value);}catch{return deny('FILE_ARGUMENT',operation);}
 // This directory was created empty for this run. Keys and .env files here
 // can only be synthetic test fixtures; an existing symlink may not turn
 // that exception into access to a real machine credential or dataset.
 if(inside(safeSandbox,file)){
  let actual=file,ancestor=file,suffix=[];
  for(;;){try{actual=normalize(path.join(originals.realpathSync(ancestor),...suffix));break;}catch(error){if(!['ENOENT','ENOTDIR'].includes(error.code))throw error;const parent=path.dirname(ancestor);if(parent===ancestor)throw error;suffix.unshift(path.basename(ancestor));ancestor=parent;}}
  if(!inside(safeSandbox,actual)){if(write)return deny('SYMLINK_WRITE_ESCAPE',operation,actual);if(!inside(dependencyDirectory,actual))return deny('SYMLINK_ESCAPE',operation,actual);if(/^\.env(?:\.|$)/i.test(path.basename(actual))||/\.(?:key|pem|p12|pfx)$/i.test(actual))return deny('CREDENTIAL_FILE',operation,actual);}
  return file;
 }
 if(/^\.env(?:\.|$)/i.test(path.basename(file))||/\.(?:key|pem|p12|pfx)$/i.test(file))return deny('CREDENTIAL_FILE',operation,file);
 const permitted=write?inside(safeSandbox,file):inside(safeSandbox,file)||sourceFiles.includes(file)||sourceDirectories.some(base=>inside(base,file));
 if(!permitted)return deny('PROTECTED_DATA',operation,file);
 if(!write){let actual;try{actual=normalize(originals.realpathSync(file));}catch(error){if(['ENOENT','ENOTDIR'].includes(error.code))return file;throw error;}const allowed=inside(safeSandbox,actual)||sourceFiles.includes(actual)||sourceDirectories.some(base=>inside(base,actual));if(!allowed)return deny('SYMLINK_ESCAPE',operation);}
 return file;
}
const reads=['readFileSync','readFile','createReadStream','readdirSync','readdir','statSync','stat','lstatSync','lstat','realpathSync','realpath','accessSync','access','existsSync'];
for(const name of reads)if(typeof fs[name]==='function'){const original=fs[name];fs[name]=function(file,...rest){const broker=name==='realpathSync'||name==='realpath'?brokeredRealpath(file,rest[0]):null;if(broker){if(name==='realpath'){const callback=rest.findLast(value=>typeof value==='function');if(!callback)throw Object.assign(Error('Callback required'),{code:'ERR_INVALID_ARG_TYPE'});queueMicrotask(()=>callback(null,broker.value));return;}return broker.value;}checked(file,name);return original.call(this,file,...rest);};if(typeof original.native==='function')fs[name].native=function(file,...rest){const broker=name==='realpathSync'?brokeredRealpath(file,rest[0]):null;if(broker)return broker.value;checked(file,name+'.native');return original.native.call(this,file,...rest);};}
for(const name of ['readFile','readdir','stat','lstat','realpath','access'])if(typeof fsp[name]==='function'){const original=fsp[name];fsp[name]=async function(file,...rest){const broker=name==='realpath'?brokeredRealpath(file,rest[0]):null;if(broker)return broker.value;checked(file,'promises.'+name);return original.call(this,file,...rest);};}
for(const [owner,prefix]of [[fs,''],[fsp,'promises.']])for(const name of ['open','openSync'])if(typeof owner[name]==='function'){const original=owner[name];owner[name]=function(file,flags,...rest){const write=typeof flags==='string'?/[wa+]/.test(flags):typeof flags==='number'&&(flags&3)!==0;checked(file,prefix+name,{write});return original.call(this,file,flags,...rest);};}
for(const [owner,prefix]of [[fs,''],[fsp,'promises.']])for(const name of ['writeFile','writeFileSync','appendFile','appendFileSync','mkdir','mkdirSync','rm','rmSync','unlink','unlinkSync','rmdir','rmdirSync','truncate','truncateSync','utimes','utimesSync','chmod','chmodSync'])if(typeof owner[name]==='function'){const original=owner[name];owner[name]=function(file,...rest){checked(file,prefix+name,{write:true});return original.call(this,file,...rest);};}
for(const [owner,prefix]of [[fs,''],[fsp,'promises.']])for(const name of ['rename','renameSync','link','linkSync','symlink','symlinkSync'])if(typeof owner[name]==='function'){const original=owner[name];owner[name]=function(from,to,...rest){checked(from,prefix+name,{write:true});checked(to,prefix+name,{write:true});return original.call(this,from,to,...rest);};}
for(const [owner,prefix]of [[fs,''],[fsp,'promises.']])for(const name of ['copyFile','copyFileSync','cp','cpSync'])if(typeof owner[name]==='function'){const original=owner[name];owner[name]=function(from,to,...rest){const source=checked(from,prefix+name);checked(to,prefix+name,{write:true});if(!inside(safeSandbox,source)&&! /\.(?:mjs|cjs|js|ts|tsx|py|ps1|json|yaml|yml)$/i.test(source))return deny('SOURCE_COPY_TYPE',prefix+name,source);return original.call(this,from,to,...rest);};}
for(const [object,names]of [[net,['connect','createConnection']],[tls,['connect']],[http,['request','get']],[https,['request','get']],[dns,['lookup','resolve','resolve4','resolve6','reverse']],[dns.promises,['lookup','resolve','resolve4','resolve6','reverse']]])for(const name of names)if(typeof object[name]==='function')object[name]=()=>deny('NETWORK',name);
net.Socket.prototype.connect=function(){return deny('NETWORK','socket.connect');};
net.Server.prototype.listen=function(){return deny('NETWORK','server.listen');};
globalThis.fetch=async()=>deny('NETWORK','fetch');

const envKeys=['PATH','Path','SystemRoot','SYSTEMROOT','WINDIR','ComSpec','COMSPEC','PATHEXT'];
function safeEnvironment(provided={}){
 const env={};for(const key of envKeys)if(process.env[key]!==undefined)env[key]=process.env[key];
 // The initial test process inherited only OS and sandbox variables. Preserve
 // non-secret fixture controls supplied by that test, never credential values
 // or Node loader/capability overrides. Denied names are not value-read.
 for(const key of Object.keys(provided)){if(/(?:KEY|TOKEN|SECRET|AUTH|COOKIE|PASSWORD|CREDENTIAL|DOTENV|NODE_OPTIONS|NODE_PATH|LD_PRELOAD|PYTHON|OLLAMA)/i.test(key)||envKeys.includes(key)||/^HANDOFF_UNIT_/.test(key)||['TEMP','TMP','HOME','USERPROFILE','APPDATA','LOCALAPPDATA','HANDOFF_DATA_DIR'].includes(key))continue;const value=provided[key];if(typeof value==='string'&&value.length<=4096)env[key]=value;}
 for(const key of ['TEMP','TMP','HOME','USERPROFILE','APPDATA','LOCALAPPDATA','HANDOFF_DATA_DIR']){const value=provided[key]??process.env[key];if(value!==undefined){const target=normalize(value);if(!inside(safeSandbox,target))return deny('ENVIRONMENT_PATH',key,target);env[key]=value;}}
 return{...env,TEMP:env.TEMP??sandbox,TMP:env.TMP??sandbox,HANDOFF_UNIT_SOURCE_ROOT:root,HANDOFF_UNIT_SANDBOX:sandbox,HANDOFF_UNIT_GUARD_LOG:log,HANDOFF_UNIT_DIRECTORY_METADATA:directoryMetadataRaw,HANDOFF_UNIT_ISOLATED_SOURCE:String(isolatedSource),HANDOFF_UNIT_ORIGINAL_ROOT:originalRoot,HANDOFF_UNIT_DEPENDENCIES:dependencyDirectory,...(testFile?{HANDOFF_UNIT_TEST_FILE:testFile}:{})};
}
function guardedArgs(){return['--permission',...sourceDirectoryPaths.map(value=>'--allow-fs-read='+value),...sourceFilePaths.map(value=>'--allow-fs-read='+value),'--allow-fs-read='+sandbox,'--allow-fs-write='+sandbox,'--allow-child-process','--import='+guardFile];}
function invocation(command,args=[],options={}){
 if(options.shell)return deny('SUBPROCESS','shell_option');
 const binary=String(command).toLowerCase(),node=binary===process.execPath.toLowerCase()||binary==='node'||binary==='node.exe';
 if(!node){
  if(['git','git.exe'].includes(binary)){
   const revision=value=>/^(?:[a-f0-9]{7,40}|HEAD)(?:\^)?$/.test(value),sourcePath=value=>!value.split('/').some(part=>part==='.'||part==='..')&&!/(?:^|\/)\.env(?:\.|$)/.test(value)&&(/^(?:src|scripts|tests)\/[A-Za-z0-9_./-]+\.(?:mjs|cjs|js|ts|tsx|py|ps1)$/.test(value)||/^config\/[A-Za-z0-9_./-]+\.(?:json|yaml|yml)$/.test(value)||['package.json','package-lock.json','.gitignore'].includes(value));
   const show=args.length===2&&args[0]==='show'&&typeof args[1]==='string'&&args[1].includes(':')&&revision(args[1].slice(0,args[1].indexOf(':')))&&sourcePath(args[1].slice(args[1].indexOf(':')+1));
   const tree=args.length===6&&args[0]==='ls-tree'&&args[1]==='-r'&&args[2]==='--name-only'&&revision(args[3])&&args[4]==='--'&&['src','scripts','tests','config'].includes(args[5]);
   if(show||tree||args.length===2&&args[0]==='rev-parse'&&['HEAD','--show-toplevel'].includes(args[1]))return{command,args,options:{...options,cwd:isolatedSource?originalRoot:options.cwd,env:safeEnvironment(options.env),windowsHide:true}};
  }
  return deny('SUBPROCESS','non_node');
 }
 const capability=/^(?:--(?:no-(?:experimental-)?permission|allow-fs-(?:read|write)|allow-addons|allow-wasi|allow-inspector|allow-worker|allow-child-process|require|import|loader|experimental-loader|inspect(?:-brk|-port)?|env-file(?:-if-exists)?|openssl-config)(?:=|$)|-r$)/;
 if(args.some(value=>capability.test(value))){
  // Test-runner children inherit the exact same guard arguments. A caller may
  // not introduce another file capability or preload.
  const permitted=new Set(guardedArgs().map(value=>value.toLowerCase()));if(args.some(value=>capability.test(value)&&!permitted.has(value.toLowerCase())))return deny('SUBPROCESS','capability_override');
 }
 return{command:process.execPath,args:[...guardedArgs(),...args],options:{...options,env:safeEnvironment(options.env),windowsHide:true}};
}
function recordNativeChildDenial(output){if(!/\bERR_ACCESS_DENIED\b/.test(String(output)))return;const match=String(output).match(/\bresource:\s*['"]([^'"\r\n]+)['"]/);let resource;try{resource=match?normalize(match[1].replaceAll('\\\\','\\').replace(/^\\\\\?\\/,'')):undefined;}catch{}try{originals.appendFileSync(log,JSON.stringify({category:'CHILD_NATIVE_DENIAL',operation:'node-child',pid:process.pid,testFile,permission:String(output).match(/permission:\s*['\"\"]([A-Za-z]+)['\"\"]/)?.[1]??null,resourceRole:resource?(inside(safeSandbox,resource)?'SYNTHETIC_SANDBOX':inside(safeRoot,resource)?'COPIED_SOURCE':inside(dependencyDirectory,resource)?'INSTALLED_DEPENDENCY':'OUTSIDE_READ_CAP'):null,...resourceMetadata(resource)})+'\n');}catch{}}
for(const name of ['spawn','spawnSync'])child[name]=function(command,args=[],options={}){const call=invocation(command,args,options),result=originals[name](call.command,call.args,call.options);if(name==='spawn'){let stderr='';result.stderr?.on('data',chunk=>{if(stderr.length<1024*1024)stderr+=String(chunk);});result.once('close',code=>{if(code!==0)recordNativeChildDenial(stderr);});}else if(result.status!==0)recordNativeChildDenial(result.stderr);return result;};
for(const name of ['execFile','execFileSync'])child[name]=function(command,args=[],options={},callback){if(typeof options==='function'){callback=options;options={};}const call=invocation(command,args,options);try{return originals[name](call.command,call.args,call.options,...(callback?[(error,stdout,stderr)=>{if(error)recordNativeChildDenial(stderr);callback(error,stdout,stderr);}]:[]));}catch(error){recordNativeChildDenial(error.stderr);throw error;}};
child.exec=child.execSync=child.fork=()=>deny('SUBPROCESS','shell_or_fork');
// Native SQLite must be explicitly restricted too, independent of JS fs hooks.
const require=createRequire(import.meta.url),sqlite=require('node:sqlite'),Database=sqlite.DatabaseSync;
let auditedExtension=null;
if(nativeAudit){const candidate=require('sqlite-vec').getLoadablePath();auditedExtension=normalize(originals.realpathSync(candidate));if(!inside(dependencyDirectory,auditedExtension)||!nativeProofFile||!inside(safeSandbox,normalize(nativeProofFile)))throw Error('LOCAL_FIRST_NATIVE_LIBRARY_INVALID');originals.appendFileSync(nativeProofFile,JSON.stringify({kind:'AUDITED_RETRIEVAL_NATIVE_SQLITE',testSourceHash:'f65e219e7256577631258da359e0eb6f0280b273ad638d19ef605d1741e45e18',libraryHash:createHash('sha256').update(originals.readFileSync(auditedExtension)).digest('hex'),libraryUnderInstalledDependencies:true,modelCalls:0,cloudCalls:0})+'\n');}
const safeSql=sql=>{if(nativeAudit&&typeof sql==='string'&&/\b(?:ATTACH|load_extension)\b|\bVACUUM\s+INTO\b/i.test(sql))return deny('NATIVE_SQL_FILE_ACCESS','sqlite.sql');};
sqlite.DatabaseSync=class GuardedDatabase extends Database{
 constructor(file,...options){if(file!==':memory:')checked(file,'sqlite.open',{write:options[0]?.readOnly!==true});super(file,...options);}
 loadExtension(file,...options){if(nativeAudit&&normalize(originals.realpathSync(file))!==auditedExtension)return deny('NATIVE_EXTENSION','sqlite.loadExtension');return super.loadExtension(file,...options);}
 prepare(sql,...options){safeSql(sql);return super.prepare(sql,...options);}
 exec(sql,...options){safeSql(sql);return super.exec(sql,...options);}
};
syncBuiltinESMExports();
