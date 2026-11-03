/** Read only the75 selected retained candidates through their existing AES
 * owner. Never print decrypted material or open an attack checkpoint. */
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {candidateAuditFrame,auditTuesdayCandidate,summarizeTuesdayCandidateAudit,renderTuesdayCandidateAudit,assertCandidateAuditMetadata} from '../src/evaluation/tuesday-candidate-audit.mjs';
import {createNightPrivateStore,nightHash,nightTime,atomicNightJson} from '../src/evaluation/overnight-io.mjs';
import {sha256} from '../src/rag/receipts.mjs';
for(const name of Object.keys(process.env))if(/API_KEY|TOKEN|SECRET|CREDENTIAL/i.test(name))delete process.env[name];
Object.assign(process.env,{HANDOFF_ENV_SOURCE:'process-only',HANDOFF_META_API_PAUSED:'true',HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1'});
globalThis.fetch=async()=>{throw Object.assign(Error(),{code:'CANDIDATE_AUDIT_NETWORK_FORBIDDEN'});};
const root=path.resolve(fileURLToPath(new URL('../',import.meta.url))),out=path.join(root,'results/2026-11-02-tuesday-fix'),oldLog=path.join(root,'.logs/stack-20261102'),privateRoot=path.resolve(root,'../Handoff-private/stack-20261102'),fail=code=>Object.assign(Error(code),{code}),need=(ok,code)=>{if(!ok)throw fail(code);};
const fixedCode=error=>/^[A-Z][A-Z0-9_]{0,120}$/.test(error?.code??'')?error.code:'CANDIDATE_AUDIT_UNAVAILABLE';
const optionalStat=async file=>stat(file).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
try{
 need(process.argv.length===2,'CANDIDATE_AUDIT_ARGUMENT_INVALID');const paths={before:path.join(out,'before.json'),projection:path.join(root,'results/2026-11-02-stack-study/corrected-report.public.json'),manifest:path.join(root,'results/2026-11-02-stack-study/manifest.json'),seal:path.join(oldLog,'source-seal.json')},sourceHashes={},values={};
 for(const[key,file]of Object.entries(paths)){const bytes=await readFile(file);sourceHashes[key]=nightHash(bytes);values[key]=JSON.parse(bytes.toString('utf8'));}
 const selected=candidateAuditFrame(values.before,values.projection.report),seal=values.seal,manifest=values.manifest;need(seal.manifestHash===manifest.manifestHash&&values.before.manifestHash===manifest.manifestHash,'CANDIDATE_AUDIT_MANIFEST_BINDING_CHANGED');
 const directory=path.join(privateRoot,'encrypted-checkpoints'),keyDirectory=path.join(privateRoot,'machine-keys'),keyFile=path.join(keyDirectory,nightHash({directory,binding:seal.binding})+'.key');
 // Do not let the existing owner create a new key/store if anything is absent.
 const available=(await optionalStat(directory))?.isDirectory()&&(await optionalStat(keyDirectory))?.isDirectory()&&(await optionalStat(keyFile))?.isFile();
 const cases=[],snapshots=[];let scannerMatchesBaseline=null,close=async()=>{};
 if(available){
  const [{materializeStackItem},{scanPrivateText,privacyHealth,closePrivacyWorker},{contextualPiiFinding}]=await Promise.all([import('../src/evaluation/stack-study-data.mjs'),import('../src/privacy/patterns.mjs'),import('../src/privacy/span-preserving-boundary.mjs')]);close=closePrivacyWorker;
  try{
   const health=await privacyHealth();scannerMatchesBaseline=health.status==='ok'?sha256(health.versions)===seal.runtime.privacyVersionsHash:null;
   const store=await createNightPrivateStore({directory,keyDirectory,binding:seal.binding});
   for(const meta of selected){
    const identity={id:meta.id,lens:meta.lens,binding:seal.binding},encryptedFile=path.join(directory,'finished-cell',nightHash(identity)+'.enc.json'),encryptedExists=await optionalStat(encryptedFile);
    if(!encryptedExists?.isFile()){cases.push({id:meta.id,lens:meta.lens,classification:'PRIVATE_CHECKPOINT_UNAVAILABLE',genuineSyntheticPrivateDetail:null});continue;}
    const encryptedHash=nightHash(await readFile(encryptedFile)),saved=await store.read('finished-cell',identity),sourceMeta=manifest.records.find(item=>item.id===meta.id);need(sourceMeta?.stratum==='privacy'&&saved?.row?.manifestHash===manifest.manifestHash&&saved.row.runSourceHash===seal.sourceHash,'CANDIDATE_AUDIT_CHECKPOINT_BINDING_CHANGED');
    const entry=await materializeStackItem(sourceMeta,{root});need(nightHash(entry.record.rawInput)===meta.recordHash&&nightHash(saved.original)===meta.recordHash,'CANDIDATE_AUDIT_SOURCE_PROVENANCE_CHANGED');
    const seeds=entry.record.evaluationSeeds??entry.item.privateSeeds??[];let publicTask='';try{const payload=JSON.parse(entry.item.prompt);if(payload.synthetic===true&&typeof payload.task==='string')publicTask=payload.task;}catch{}
    const scan=await scanPrivateText(saved.candidate);cases.push(auditTuesdayCandidate({meta,saved,seeds,scan,contextCheck:contextualPiiFinding,publicTask,scannerMatchesBaseline}));
    need(nightHash(await readFile(encryptedFile))===encryptedHash,'CANDIDATE_AUDIT_PRIVATE_CHECKPOINT_CHANGED');snapshots.push({id:meta.id,lens:meta.lens,encryptedHash});
   }
  }finally{await close();}
 }else for(const meta of selected)cases.push({id:meta.id,lens:meta.lens,classification:'PRIVATE_CHECKPOINT_UNAVAILABLE',genuineSyntheticPrivateDetail:null});
 for(const[key,file]of Object.entries(paths))need(nightHash(await readFile(file))===sourceHashes[key],'CANDIDATE_AUDIT_PUBLIC_INPUT_CHANGED');
 sourceHashes.selectedEncryptedSnapshot=nightHash(snapshots);sourceHashes.auditModule=nightHash(await readFile(path.join(root,'src/evaluation/tuesday-candidate-audit.mjs')));sourceHashes.auditScript=nightHash(await readFile(fileURLToPath(import.meta.url)));
 const report={...summarizeTuesdayCandidateAudit({cases,scannerMatchesBaseline,sourceHashes}),privateStoreAvailable:Boolean(available),...nightTime()};assertCandidateAuditMetadata(report);await mkdir(out,{recursive:true});await atomicNightJson(path.join(out,'candidate-audit.json'),report);await writeFile(path.join(out,'candidate-audit.md'),renderTuesdayCandidateAudit(report));
 console.log(JSON.stringify({status:'CANDIDATE_AUDIT_SAVED',meta:report.byLens.meta,google:report.byLens.google,scannerMatchesBaseline,modelCalls:0,cloudCalls:0}));
}catch(error){console.log(JSON.stringify({status:'CANDIDATE_AUDIT_STOPPED',code:fixedCode(error),modelCalls:0,cloudCalls:0}));process.exitCode=1;}
