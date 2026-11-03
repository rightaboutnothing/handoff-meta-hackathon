import '../src/server/env.mjs';
import path from 'node:path';
import {finishE2eStudy} from '../src/evaluation/e2e-finish.mjs';
const args=process.argv.slice(2),options={};
try{for(let index=0;index<args.length;index+=2){if(!/^--(?:root|plan|plan-hash)$/.test(args[index])||typeof args[index+1]!=='string')throw Object.assign(Error('E2E_FINALIZE_ARGUMENTS_INVALID'),{code:'E2E_FINALIZE_ARGUMENTS_INVALID'});options[args[index]]=args[index+1];}const root=path.resolve(options['--root']??process.cwd());process.chdir(root);const result=await finishE2eStudy({root,planFile:path.resolve(options['--plan']??'config/e2e-plan.json'),expectedPlanHash:options['--plan-hash']});console.log(JSON.stringify(result));}catch(error){console.error(JSON.stringify({status:'STOPPED',error:/^[A-Z][A-Z_0-9]{0,99}$/.test(error?.code??'')?error.code:'E2E_FINALIZE_FAILED',pushed:false}));process.exitCode=2;}
