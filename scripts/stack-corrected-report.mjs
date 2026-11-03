/** Read public metadata/source only. No inference or private corpus access. */
import {readFile,readdir,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {nightHash,atomicNightJson,assertNightMetadata} from '../src/evaluation/overnight-io.mjs';
import {buildCorrectedStackReport,renderCorrectedStackReport} from '../src/evaluation/stack-measurement-correction.mjs';
const root=path.resolve(fileURLToPath(new URL('../',import.meta.url))),log=path.join(root,'.logs/stack-20261102'),out=path.join(root,'results/2026-11-02-stack-study');
try{
 if(process.argv.length!==2)throw Object.assign(Error(),{code:'STACK_CORRECTION_ARGUMENT_INVALID'});
 const manifest=JSON.parse(await readFile(path.join(out,'manifest.json'),'utf8')),seal=JSON.parse(await readFile(path.join(log,'source-seal.json'),'utf8')),folder=path.join(log,'cells'),names=(await readdir(folder)).filter(name=>/^[a-f0-9]{64}\.json$/.test(name)).sort(),snapshot=[],rows=[];
 for(const name of names){const bytes=await readFile(path.join(folder,name)),row=JSON.parse(bytes.toString('utf8'));assertNightMetadata(row);if(row.manifestHash!==manifest.manifestHash||row.runSourceHash!==seal.sourceHash)throw Object.assign(Error(),{code:'STACK_CORRECTION_CHECKPOINT_BINDING_CHANGED'});snapshot.push({name,sha256:nightHash(bytes)});rows.push(row);}
 const evidenceFiles=['src/privacy/span-preserving-boundary.mjs','src/privacy/pii-span-preservation.mjs','src/evaluation/e2e-local.mjs','src/evaluation/stage6f-runner.mjs','src/evaluation/overnight-runtime.mjs'],sourceEvidenceHashes=[],sealedSources=JSON.parse(await readFile(path.join(log,'source-files.json'),'utf8'));
 for(const file of evidenceFiles){const sha256=nightHash(await readFile(path.join(root,file)));if(sealedSources.files?.find(row=>row.file===file)?.sha256!==sha256)throw Object.assign(Error(),{code:'STACK_CORRECTION_SOURCE_EVIDENCE_CHANGED'});sourceEvidenceHashes.push({file,sha256});}
 const correctionFiles=['src/evaluation/stack-measurement-correction.mjs','scripts/stack-corrected-report.mjs'],correctionSources=[];for(const file of correctionFiles)correctionSources.push({file,sha256:nightHash(await readFile(path.join(root,file)))});
 const report=buildCorrectedStackReport({manifest,rows,sourceHash:seal.sourceHash,hardware:seal.hardware,runtime:seal.runtime,rawSnapshotHash:nightHash(snapshot),correctionSourceHash:nightHash(correctionSources),sourceEvidenceHashes});
 // A running study may add new cells, but no captured source cell may change.
 for(const row of snapshot)if(nightHash(await readFile(path.join(folder,row.name)))!==row.sha256)throw Object.assign(Error(),{code:'STACK_CORRECTION_CHECKPOINT_CHANGED_DURING_READ'});
 await mkdir(out,{recursive:true});await atomicNightJson(path.join(out,'corrected-report.json'),report);await writeFile(path.join(out,'corrected-summary.md'),renderCorrectedStackReport(report));
 console.log(JSON.stringify({status:report.status,verdict:report.decision.verdict,savedCells:rows.length,reclassified:report.measurementCorrection.changes.length,rawCheckpointsModified:0,modelCalls:0,cloudCalls:0}));
}catch(error){console.log(JSON.stringify({status:'CORRECTED_REPORT_FAILED',code:/^[A-Z][A-Z0-9_]+$/.test(error?.code??'')?error.code:'STACK_CORRECTION_OPERATION_FAILED',modelCalls:0,cloudCalls:0}));process.exitCode=1;}
