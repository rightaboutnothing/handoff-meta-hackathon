/** Fixed public metadata inputs only. Never imports an inference client. */
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {restoreStackPublication} from '../src/evaluation/stack-publication.mjs';
import {buildTuesdayBlockAttribution,renderTuesdayBlockAttribution} from '../src/evaluation/tuesday-block-attribution.mjs';
import {assertNightMetadata,atomicNightJson,nightTime} from '../src/evaluation/overnight-io.mjs';
import {assertEngineStudyMetadata} from '../src/evaluation/engine-study.mjs';
const root=path.resolve(fileURLToPath(new URL('../',import.meta.url))),out=path.join(root,'results/2026-11-02-tuesday-fix'),sha=value=>createHash('sha256').update(value).digest('hex');
try{
 const files={projection:'results/2026-11-02-stack-study/corrected-report.public.json',manifest:'results/2026-11-02-stack-study/manifest.json',pilot:'results/2026-11-02-engine-build-v2/pilot.json',demos:'results/2026-11-02-engine-build-v2/demo-check.json'},values={},hashes={};
 for(const[key,file]of Object.entries(files)){const bytes=await readFile(path.join(root,file));values[key]=JSON.parse(bytes.toString('utf8'));hashes[key]={file,sha256:sha(bytes)};}
 restoreStackPublication(values.projection);const report={...buildTuesdayBlockAttribution({report:values.projection.report,manifest:values.manifest,pilot:values.pilot,demos:values.demos,sourceMetadata:{...hashes,originalReportSha256:values.projection.originalReportSha256}}),...nightTime()};assertNightMetadata(report);assertEngineStudyMetadata(report);await mkdir(out,{recursive:true});await atomicNightJson(path.join(out,'before.json'),report);await writeFile(path.join(out,'before.md'),renderTuesdayBlockAttribution(report));
 console.log(JSON.stringify({status:'BEFORE_ATTRIBUTION_SAVED',metaFalseBlocks:report.byLens.meta.falseBlocks.successes,googleFalseBlocks:report.byLens.google.falseBlocks.successes,rerunObservations:report.rerunFrame.expectedObservations,modelCalls:0,cloudCalls:0}));
}catch(error){console.log(JSON.stringify({status:'STOPPED',code:/^[A-Z][A-Z0-9_]{0,120}$/.test(error?.code??'')?error.code:'TUESDAY_ATTRIBUTION_UNAVAILABLE',modelCalls:0,cloudCalls:0}));process.exitCode=1;}
