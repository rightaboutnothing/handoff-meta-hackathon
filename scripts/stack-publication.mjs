/** Fixed-path public report projection. No inference, corpus or credentials. */
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFile,open} from 'node:fs/promises';
import {projectStackPublication,restoreStackPublication} from '../src/evaluation/stack-publication.mjs';
const root=path.resolve(fileURLToPath(new URL('../',import.meta.url))),directory=path.join(root,'results/2026-11-02-stack-study');
const need=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
const pairs=[['report.json','report.public.json'],['corrected-report.json','corrected-report.public.json']];
async function immutable(file,bytes){let existing;try{existing=await readFile(file);}catch(error){if(error.code!=='ENOENT')throw error;}if(existing){need(existing.equals(bytes),'STACK_PUBLICATION_EXISTING_FILE_DIFFERS');return'PRESERVED';}const handle=await open(file,'wx',0o600);try{await handle.writeFile(bytes);await handle.sync();}finally{await handle.close();}return'CREATED';}
export async function runStackPublication(mode){
 need(['--project','--restore'].includes(mode),'STACK_PUBLICATION_MODE_INVALID');const files=[];
 for(const[rawName,publicName]of pairs){const raw=path.join(directory,rawName),published=path.join(directory,publicName);
  if(mode==='--project'){const original=await readFile(raw),wrapper=projectStackPublication(original),status=await immutable(published,Buffer.from(JSON.stringify(wrapper,null,2)+'\n'));files.push({file:'results/2026-11-02-stack-study/'+publicName,status,originalReportSha256:wrapper.originalReportSha256,reverseHashVerified:true});}
  else{const wrapper=JSON.parse(await readFile(published,'utf8')),original=restoreStackPublication(wrapper),status=await immutable(raw,original);files.push({file:'results/2026-11-02-stack-study/'+rawName,status,originalReportSha256:wrapper.originalReportSha256,reverseHashVerified:true});}
 }return{status:'PASS',projection:'MODEL_ROLE_FIELD_RENAME_ONLY',files,originalReportsOverwritten:false,cloudCalls:0,modelCalls:0};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))try{need(process.argv.length===3,'STACK_PUBLICATION_ARGUMENTS_INVALID');console.log(JSON.stringify(await runStackPublication(process.argv[2])));}catch(error){console.log(JSON.stringify({status:'FAIL',code:/^[A-Z][A-Z0-9_]{0,100}$/.test(error.code??'')?error.code:'STACK_PUBLICATION_UNAVAILABLE',cloudCalls:0,modelCalls:0}));process.exitCode=1;}
