/** Interactive local app service; no cloud authority and no environment-file loader. */
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {readFile,access} from 'node:fs/promises';
process.env.HANDOFF_ENV_SOURCE='process-only';
process.env.HANDOFF_META_API_PAUSED='true';
process.env.HF_HUB_OFFLINE='1';
process.env.TRANSFORMERS_OFFLINE='1';
const root=path.resolve(fileURLToPath(new URL('../',import.meta.url))),code=e=>/^[A-Z][A-Z0-9_]{0,90}$/.test(e?.code??'')?e.code:'ENGINE_LOCAL_STARTUP_FAILED';
let service,engine,stopping;
async function shutdown(){if(stopping)return stopping;stopping=(async()=>{await service?.close();await engine?.close();})();return stopping;}
try{
 const args=process.argv.slice(2),options={};for(let i=0;i<args.length;i++){if(args[i]==='--lens'&&['meta','google'].includes(args[i+1]))options.lens=args[++i];else if(args[i]==='--port'&&/^\d{1,5}$/.test(args[i+1]??''))options.port=Number(args[++i]);else throw Object.assign(Error(),{code:'ENGINE_ARGUMENT_INVALID'});}
 const configFile=path.join(root,'config/engine-local.json'),config=JSON.parse(await readFile(configFile,'utf8')),lens=options.lens??config.defaultLens;
 if(!['meta','google'].includes(lens))throw Object.assign(Error(),{code:'ENGINE_STACK_DECISION_PENDING'});
 let runtimeReceiptFile=path.join(root,'.logs/engine-20261102/preflight/receipt.json');try{await access(runtimeReceiptFile);}catch{runtimeReceiptFile=path.join(root,'.logs/stack-20261102/preflight/receipt.json');}
 const stateDirectory=path.join(process.env.LOCALAPPDATA??path.join(os.homedir(),'AppData/Local'),'Handoff');
 const [{createLocalEngineRuntime},{startEngineService}]=await Promise.all([import('../src/engine/local-adapters.mjs'),import('../src/engine/service.mjs')]);
 engine=await createLocalEngineRuntime({root,privateDirectory:path.join(stateDirectory,'engine-state'),lens,configFile,runtimeReceiptFile});
 service=await startEngineService({engine,stateDirectory,port:options.port??0});
 console.log(JSON.stringify({status:'ENGINE_LISTENING',host:service.host,port:service.port,lens,configurationPath:service.configurationPath,dispatchEnabled:false,productionDispatchEnabled:false,metaApiEnabled:false}));
 for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{void shutdown().then(()=>{process.exitCode=0;},()=>{process.exitCode=1;});});
}catch(error){await shutdown().catch(()=>{});console.log(JSON.stringify({status:'ENGINE_STOPPED',code:code(error),dispatchEnabled:false}));process.exitCode=1;}
