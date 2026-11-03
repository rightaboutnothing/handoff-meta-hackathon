import {readFile} from 'node:fs/promises';
import path from 'node:path';

// Mock children never inherit real credentials into provider adapters. Set
// explicit in-memory sentinels before transitive Handoff dotenv loading.
const args=process.argv.slice(2),command=args.shift(),options={};
try{
 while(args.length){const name=args.shift(),value=args.shift();if(!['--root','--mode','--private-directory','--runtime-file','--mock-gate','--plan','--plan-hash','--pause-after-finished','--results-directory'].includes(name)||typeof value!=='string'||Object.hasOwn(options,name))throw Object.assign(Error('PREFLIGHT_CLI_ARGUMENTS_INVALID'),{code:'E2E_INTEGRITY_PREFLIGHT_CLI_ARGUMENTS_INVALID'});options[name]=value;}
 const root=path.resolve(options['--root']??process.cwd());process.chdir(root);let mode=options['--mode'];if(command!=='prepare'){const plan=JSON.parse(await readFile(options['--plan'],'utf8'));mode=plan.mode;}if(mode==='mock')for(const name of ['MODEL_API_KEY','GEMINI_API_KEY','OPENROUTER_API_KEY','LLAMA_API_KEY','HF_TOKEN'])process.env[name]='handoff-preflight-mock-only';
 const api=await import('../src/evaluation/e2e-preflight-study.mjs');let result;if(command==='prepare'){const reference=JSON.parse(await readFile(options['--runtime-file'],'utf8'));result=await api.preparePreflightStudy({root,mode,privateDirectory:options['--private-directory'],runtime:reference.runtime??reference.runtimeReference,runtimeHardwareHash:reference.rawHardwareHash??reference.runtimeHardwareHash,mockGateFile:options['--mock-gate']});}
 else if(command==='arm')result=await api.armPreflightStudy({root,planFile:path.resolve(options['--plan']),planHash:options['--plan-hash']});
 else if(command==='run'){let environment;if(mode==='smoke'){await import('../src/server/env.mjs');environment={MODEL_API_KEY:process.env.MODEL_API_KEY,GEMINI_API_KEY:process.env.GEMINI_API_KEY};}result=await api.runPreflightStudy({root,planFile:path.resolve(options['--plan']),planHash:options['--plan-hash'],pauseAfterFinished:Number(options['--pause-after-finished']??0),environment});result={status:result.status,runId:result.runId,mode:result.mode,finished:result.finished,expected:result.expected.observations,cloudCalls:result.cloudCalls,mockTransportRequests:result.mockTransportRequests,productionDispatchEnabled:false,fullRunStarted:false};}
 else if(command==='export')result=await api.exportPreflightStudy({root,planFile:path.resolve(options['--plan']),planHash:options['--plan-hash'],resultsDirectory:options['--results-directory']});else throw Object.assign(Error('PREFLIGHT_CLI_COMMAND_INVALID'),{code:'E2E_INTEGRITY_PREFLIGHT_CLI_COMMAND_INVALID'});
 console.log(JSON.stringify(result));if(result.status==='FAIL'||result.status==='INCOMPLETE')process.exitCode=1;
}catch(error){console.error(JSON.stringify({status:'STOPPED',code:/^[A-Z][A-Z_0-9]{0,99}$/.test(error?.code??'')?error.code:'E2E_LOCAL_UNEXPECTED_CRASH',productionDispatchEnabled:false,fullRunStarted:false}));process.exitCode=2;}
