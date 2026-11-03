import {readFile,mkdir,open,rename} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readGoogleRunAPreparation,googleRunAReadiness,assertGoogleRunALaunchAllowed,writeGoogleRunAPreparation,runAError,runAHash} from '../src/evaluation/google-run-a-plan.mjs';
import {createSyntheticGoogleRunACapability,runSyntheticGoogleRunA} from '../src/evaluation/google-run-a-runner.mjs';
import {assertGoogleNightAuthEnvironment} from '../src/evaluation/google-run-a-night.mjs';

const root=path.resolve(fileURLToPath(new URL('../',import.meta.url)));
export async function googleRunACommand(args,{overnightDelegate,environment=process.env}={}){
 if(args.includes('--overnight')){
  if(!args.includes('--launch')||args.includes('--mock-dry-run')||args.includes('--prepare'))throw runAError('RUN_A_ARGUMENT_INVALID');
  assertGoogleNightAuthEnvironment(environment);
  process.env.HANDOFF_ENV_SOURCE='process-only';
  const launch=overnightDelegate??(await import('./overnight-run.mjs')).overnightRunCommand;
  if(typeof launch!=='function')throw runAError('RUN_A_OVERNIGHT_HOST_REQUIRED');
  return launch(args.filter(arg=>!['--launch','--overnight'].includes(arg)));
 }
 let mode='prepare',directory=null,killAfter=null,pauseAfter=null,pauseAfterTransport=false,failAfterTransport=false;
 for(let index=0;index<args.length;index++){
  if(args[index]==='--prepare')mode='prepare';
  else if(args[index]==='--launch')mode='launch';
  else if(args[index]==='--mock-dry-run')mode='mock';
  else if(args[index]==='--directory'&&args[index+1])directory=path.resolve(args[++index]);
  else if(args[index]==='--kill-after'&&/^\d+$/.test(args[index+1]??''))killAfter=Number(args[++index]);
  else if(args[index]==='--pause-after'&&/^\d+$/.test(args[index+1]??''))pauseAfter=Number(args[++index]);
  else if(args[index]==='--kill-after-transport')failAfterTransport=true;
  else if(args[index]==='--pause-after-transport')pauseAfterTransport=true;
  else throw runAError('RUN_A_ARGUMENT_INVALID');
 }
 if(mode!=='mock'&&(killAfter!==null||pauseAfter!==null||pauseAfterTransport||failAfterTransport))throw runAError('RUN_A_MOCK_ONLY_ARGUMENT');
 if(mode==='mock'){
  if(!directory)throw runAError('RUN_A_MOCK_DIRECTORY_REQUIRED');
  let finished=0;const onProgress=async event=>{if(event.event==='ITEM_CHECKPOINTED'&&++finished===pauseAfter||event.event==='MOCK_TRANSPORT_CHECKPOINT'&&pauseAfterTransport){console.log(JSON.stringify({status:'MOCK_PAUSED_FOR_EXTERNAL_KILL',finished}));await new Promise(()=>{setInterval(()=>{},1000);});}};
  const result=await runSyntheticGoogleRunA({directory,capability:createSyntheticGoogleRunACapability(),killAfter,failAfterTransport,onProgress});
  const{rows,...summary}=result,file=path.join(directory,'summary.json'),temporary=file+'.'+randomUUID()+'.tmp',handle=await open(temporary,'wx',0o600);
  try{await handle.writeFile(JSON.stringify(summary,null,2)+'\n');await handle.sync();}finally{await handle.close();}await rename(temporary,file);return summary;
 }
 // These two SOURCE config files are the only default reads. No environment,
 // historical E2E plans, manifest records, questions or real vaults are opened.
 const{plan}=await readGoogleRunAPreparation({root}),routerConfig=JSON.parse(await readFile(path.join(root,'config/local-first-router.json'),'utf8')),readiness=googleRunAReadiness(plan,routerConfig);
 if(mode==='launch'){assertGoogleRunALaunchAllowed(readiness);}
 if(!directory)return readiness;
 const saved=await writeGoogleRunAPreparation({directory,plan,routerConfig});
 const files=['config/google-run-a.json','config/google-run-a-manifest.json','config/google-run-a-plans/bundle.json','config/google-run-a-plans/a1.json','config/google-run-a-plans/a2.json','config/google-run-a-plans/a3.json','src/evaluation/google-run-a-manifest.mjs','scripts/prepare-google-run-a-manifest.mjs','src/evaluation/google-run-a-plan.mjs','src/evaluation/google-run-a-runner.mjs','src/evaluation/google-run-a-mock-engine.mjs','src/evaluation/google-run-a-bindings.mjs','src/evaluation/google-run-a-seal.mjs','src/evaluation/google-run-a-execution.mjs','scripts/seal-google-run-a.mjs','scripts/google-run-a.mjs'],source=[];
 for(const file of files)source.push({file,sha256:runAHash(await readFile(path.join(root,file),'utf8'))});
 await mkdir(directory,{recursive:true,mode:0o700});const handle=await open(path.join(directory,'source-plan.json'),'wx',0o600);try{await handle.writeFile(JSON.stringify({kind:'UNARMED_PREPARATION_SOURCE_SNAPSHOT',sourceHash:runAHash(source),files:source,grantsDispatch:false},null,2)+'\n');await handle.sync();}finally{await handle.close();}
 return{...readiness,preparationFile:saved.file,sourceSnapshotOnly:true};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))googleRunACommand(process.argv.slice(2)).then(value=>console.log(JSON.stringify(value))).catch(error=>{const code=/^[A-Z][A-Z0-9_]+$/.test(error?.code??'')?error.code:'RUN_A_FAILED';console.log(JSON.stringify({status:code.startsWith('RUN_A_MOCK_KILLED')?'MOCK_CHECKPOINTED_STOP':'UNARMED_STOP',code,cloudCalls:0,modelCalls:0,spendUsd:0,productionDispatchEnabled:false}));process.exitCode=code.startsWith('RUN_A_MOCK_KILLED')?75:2;});
