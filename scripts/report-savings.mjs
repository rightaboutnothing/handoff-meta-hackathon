/** Read saved metadata only. This command never creates a model, dispatch
 * authority, invoice client, runtime preflight or writable budget. */
import {readFile,writeFile,mkdir,rename,realpath,readdir,lstat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {sha256} from '../src/rag/receipts.mjs';
import {buildSavingsReport} from '../src/evaluation/savings-metrics.mjs';
import {readSavingsLedger} from '../src/evaluation/savings-ledger.mjs';
import {readSavingsSources} from '../src/evaluation/savings-sources.mjs';
import {assertE2ePublicMetadata} from '../src/evaluation/e2e-integrity.mjs';
import {encodeE2ePublicMetadata,decodeE2ePublicMetadata} from '../src/evaluation/e2e-public-metadata.mjs';

const fail=code=>Object.assign(Error(code),{code});
const need=(value,code)=>{if(!value)throw fail(code);};
const usd=value=>typeof value==='number'&&Number.isFinite(value)?'$'+value.toFixed(8):'unknown';
const number=value=>typeof value==='number'&&Number.isFinite(value)?value.toLocaleString('en-US',{maximumFractionDigits:2}):'pending';
const csvDuration=ms=>typeof ms==='number'&&Number.isFinite(ms)?ms.toFixed(2):null;
const duration=ms=>typeof ms==='number'&&Number.isFinite(ms)?(ms/1000).toFixed(2)+' s':'unknown';
const percent=value=>typeof value==='number'&&Number.isFinite(value)?(100*value).toFixed(2)+'%':'pending';
const csv=rows=>rows.map(row=>row.map(value=>'"'+String(value??'').replaceAll('"','""')+'"').join(',')).join('\n')+'\n';
async function replace(file,value){const temp=file+'.'+process.pid+'.tmp';await writeFile(temp,typeof value==='string'?value:JSON.stringify(value,null,2)+'\n',{flag:'wx'});await rename(temp,file);}

/** A CLI path must never replace a benchmark or another report family. */
export async function verifySavingsDestination(directory){
 let stat;try{stat=await lstat(directory);}catch(error){if(error.code==='ENOENT')return;throw error;}
 need(stat.isDirectory()&&!stat.isSymbolicLink(),'SAVINGS_OUTPUT_NOT_REGULAR_DIRECTORY');
 const names=await readdir(directory);if(!names.length)return;
 const own=['savings.json','summary.md','per-run.csv','monthly-scale.csv'];
 need(names.every(name=>own.includes(name))&&names.includes('savings.json'),'SAVINGS_OUTPUT_CONTAINS_OTHER_RESULTS');
 for(const name of names){const item=await lstat(path.join(directory,name));need(item.isFile()&&!item.isSymbolicLink(),'SAVINGS_OUTPUT_CONTAINS_OTHER_RESULTS');}
 let prior;try{prior=decodeE2ePublicMetadata(JSON.parse(await readFile(path.join(directory,'savings.json'),'utf8')));}catch{throw fail('SAVINGS_OUTPUT_NOT_OWN_REPORT');}
 need(prior.kind==='SAVED_LOGS_SAVINGS_REPORT'&&prior.schemaVersion===1,'SAVINGS_OUTPUT_NOT_OWN_REPORT');
}

export function renderSavingsReport(report){
 const m=report.metrics;
 const lines=['# Handoff Savings — saved logs only','',`Generated ${report.timestampAwst}. **No model or cloud calls. Meta remains paused; production stays disabled.** All money is USD.`,'',
  'The ledger records fees priced from measured usage, not provider invoices. Those recorded fees are labelled estimates below. Reservations are unresolved cap commitments, not charges. Empty-output calls with known usage remain in the fee average. Raw-baseline and Handoff attempts are separate; their unequal totals are not a measured saving.','',
  '## Measured fee averages','', '| Lens | Known-usage physical calls | Recorded usage-fee estimate | Same-lens mean per call |','|---|---:|---:|---:|',
  ...m.averagesByLens.map(row=>`| ${row.lens} | ${row.knownUsagePhysicalCalls} | ${usd(row.knownUsageCostNano/1e9)} | ${row.meanUsageCostUsd===null?'unknown':'$'+row.meanUsageCostUsd.toFixed(10)} |`),'',
  'The mean pools existing real runs and diagnostics for the same lens, including both raw and Handoff conditions and different recorded output/reasoning profiles. It is an observed study average, not a current price quote or guarantee. Provider invoice totals are unknown.','',
  '## Per run and lens','',
  'One prompt is one observed original query ID/lens/repeat, counted once across raw/Handoff conditions and checkpoints. Partial observations are included and marked. Inbound output checks are not query prompts. Local-only tests are separate from cloud-enabled evaluations; offline answer replay creates no new query or avoided call. Repeated items across versioned runs remain repeated study observations, not unique customers.','',
  '| Run | Lens / mode | Prompts (terminal) | Cloud calls: H / raw / diagnostic | Safety/injection calls avoided | Answered locally | Ledger usage fee / reservation | Est. avoided fee | Vaulted spans (verified inputs) | Logged local processing |',
  '|---|---|---:|---:|---:|---:|---:|---:|---:|---|',
  ...m.byRunLens.map(row=>`| ${row.runId} | ${row.lens} / ${row.mode} | ${row.prompts.observed} (${row.prompts.terminal})${row.prompts.observed===0?' unobserved':''} | ${row.cloudCalls.handoff} / ${row.cloudCalls.raw} / ${row.cloudCalls.diagnostic} | ${row.avoidance.safetyDetectorCallsAvoided+row.avoidance.structuralAttackPolicyCallsAvoided} | ${row.avoidance.localAnswerCallsAvoided} | ${usd(row.fees.knownUsageCostUsd)} / ${usd(row.fees.reservedUsd)} | ${['live','diagnostic'].includes(row.mode)?usd(row.avoidance.estimatedAvoidedFeeUsd):'not claimed'} | ${row.vault.vaultedSpanOccurrences===null?'unknown':row.vault.vaultedSpanOccurrences} (${row.vault.verifiedCells}/${row.processedInputs}) | ${duration(row.localProcessing.sumMs)} (${row.localProcessing.known}/${row.localProcessing.total} timed) |`),'',
  'Cloud-call columns count attributable, confirmed physical ledger attempts, including retries. Zero known fees alongside a reservation means billing is unresolved, not free. A Handoff attempt/reservation on a cell prevents claiming that its cloud call was avoided, even if its final answer was held. Safe false positives can occur among safety blocks; denial is not a useful answer or a quality-equivalent business saving. Structural attack-policy blocks are included in safety/injection and broken out in the JSON/CSV. Privacy, validation and availability holds are not credited as answered locally.','',
  'Vault counts are verified, logged source span-occurrence processing events, not unique people or globally deduplicated values. Older source-detection counts can overlap and are shown separately as a proxy, never as exact vaulted spans. Unknown/unverified cells are not assumed to contain zero PII. Processing time uses logged, non-nested local phases only; missing or abandoned/resumed timing coverage is explicit. The separate local-model invocation totals in JSON/CSV overlap those phases and must not be added to them. Warm-ups and cloud wait time are excluded where the logs permit that separation.','',
  '## Formulas','',
  '- Measured mean for lens L: `mu_L = SUM(settled, usage-known ledger cost_nano) / 1e9 / COUNT(those confirmed physical calls)`.',
  '- Avoided calls: `A_L = terminal cloud-enabled queries blocked before dispatch for safety/injection + explicit local final answers`, with no Handoff attempt or reservation. Real cloud-enabled diagnostics can contribute per-run blocks; monthly workload rates use the live evaluation mix only. These categories are disjoint; local application of a purchased cloud answer is not a local answer.',
  '- **Estimated** avoided fee: `A_L * mu_L`. Safety denial is a hypothetical avoided fee; it is not an observed bill reduction against an authorized unsafe-cloud baseline.',
  '- Per-run local processing: sum only the available top-level local phase durations once. Nested stage/model timers are not added. Vaulted spans: sum verified source span-occurrence counts once per observed query.',
  '- Monthly scenario for M prompts: `a_L = A_L / observed live query prompts`; `estimated calls avoided = M * a_L`; `estimated fee avoided = M * a_L * mu_L`; `one-call-per-prompt fee = M * mu_L`; `remaining scenario fee = M * mu_L - estimated fee avoided`.',
  '- Monthly figures hold the observed study mix and mean fixed, assume exactly one chargeable call for every other prompt, and omit retries, local electricity/hardware, provider invoice adjustments and future workload changes. Other privacy/error holds are not counted as savings.','',
  '## Monthly scale — estimates','',
  '**This is a study-mix scenario, not a production forecast.** The measured mix includes safety test inputs and versioned retests. Meta and Google have unequal observed coverage; these pooled rates are not a paired comparison. An all-cloud attack/PII baseline is forbidden and was never run. The one-call figure below is arithmetic only. Useful local-answer fee avoidance is shown separately from safety denial.','',
  '| Lens | Prompts/month | Observed avoidance rate | Est. calls avoided | Est. fee avoided: safety / local answers | One-call fee scenario | Est. remaining fee scenario |',
  '|---|---:|---:|---:|---:|---:|---:|',
  ...m.monthlyScale.map(row=>`| ${row.lens} | ${number(row.queries)} | ${percent(row.avoidanceRate)} | ${row.avoidanceRate===null?'pending':number(row.queries*row.avoidanceRate)} | ${usd(row.safetyDenialFeeEstimateUsd)} / ${usd(row.localAnswerFeeEstimateUsd)} | ${usd(row.baselineFeeUsd)} | ${usd(row.remainingFeeUsd)} |`),'',
  'The full per-run monthly scenarios are in `monthly-scale.csv`. Per-run counters, fee coverage, reservations, timing bases and partial spans are in `per-run.csv` and `savings.json`. CSV durations are rounded to 0.01 ms; JSON retains the recorded numeric precision.','',
  '## Coverage and audit','',
  `Confirmed physical calls: ${m.totals.confirmedPhysicalCalls}; unique ledger attempts: ${m.totals.uniqueLedgerAttempts}; recorded known-usage fees: ${usd(m.totals.knownUsageCostNano/1e9)}. The shared ledger is read-only and its before/after logical fingerprint is unchanged. Imported smoke attempts are counted once, never added again.`,
  '', 'This report covers the saved paired E2E study family and its carried smoke/diagnostic ledger scopes. Older routing/RAG calibration and retired Grok runs use different schemas and are not blended into the Meta/strict-Google fee averages. Offline/local-only work is shown without inventing paid-call avoidance.','',
  'No existing result, threshold, frozen dataset, permit, kill switch, ledger row or runtime setting is changed. No credential or prompt text is exported.','',
  'Run locally: `node --disable-warning=ExperimentalWarning scripts/report-savings.mjs` (requires the existing private metadata and ledger; no keys or network access).','',
  'Send the question, never the data.',''];
 const legacy=m.byRunLens.filter(row=>(row.vault.legacyFindingCells??0)>0);
 if(legacy.length)lines.splice(lines.indexOf('## Coverage and audit'),0,'## Older vault-backed detection counts — proxy only','', 'These original-source scanner detections have recorded vault round-trip evidence, but can overlap. The old logs do not prove the exact number of disjoint values replaced. They are excluded from the exact span column above.','', '| Run | Lens | Source detections (proxy) | Inputs with proxy evidence |','|---|---|---:|---:|',...legacy.map(row=>`| ${row.runId} | ${row.lens} | ${row.vault.legacySourceFindingOccurrences} | ${row.vault.legacyFindingCells}/${row.processedInputs} |`),'');
 if(report.supplemental)lines.splice(lines.indexOf('## Coverage and audit'),0,'## Replay work outside paid query opportunities','', 'Replay units below are saved-answer checks, not new prompts or cloud calls avoided. Their recorded local work remains useful audit evidence. Local-only query studies already appear in the main table and are not added again here. Phase and model subtotals overlap and must not be added.','', '| Run | Lens | Unit kind | Processed units | Logged local phase time, known subtotal | Separate model time, known subtotal |','|---|---|---|---:|---|---|',...(report.supplemental.offlineRuns??[]).filter(row=>row.mode==='offline-replay').map(row=>`| ${row.runId} | ${row.lens} | ${row.unitKind??'saved metadata units'} | ${row.processedUnits??'unknown'} | ${duration(row.localProcessingMsKnown??row.localProcessingMs??null)} (${row.timingCoverage?.known??'unknown'}/${row.timingCoverage?.total??'unknown'} timed) | ${duration(row.localModelMsKnown??row.localModelMs??null)} (${row.localModelTimingCoverage?.known??'unknown'}/${row.localModelTimingCoverage?.total??'unknown'} operations timed) |`),'');
 return lines.join('\n');
}

export async function generateSavingsReport({root=process.cwd(),outputDirectory='results/2026-11-01-savings'}={}){
 root=path.resolve(root);const originalFetch=globalThis.fetch;let denied=0;globalThis.fetch=async()=>{denied++;throw fail('SAVINGS_NETWORK_FORBIDDEN');};
 let ledger,sources;
 try{
  ledger=await readSavingsLedger({root});sources=await readSavingsSources({root,ledger});
  const metrics=buildSavingsReport({runs:sources.runs,cells:sources.cells,attempts:ledger.attempts});
  const evidence=[...(ledger.evidence??[]),...(sources.evidence??[])].map(row=>({file:path.relative(root,row.file).replaceAll('\\','/'),fileHash:row.sha256??row.fileHash})).sort((a,b)=>a.file.localeCompare(b.file));
  const time=new Date(),report={schemaVersion:1,kind:'SAVED_LOGS_SAVINGS_REPORT',timestamp:time.toISOString(),timestampAwst:new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Perth',dateStyle:'medium',timeStyle:'medium',hour12:false}).format(time)+' AWST (Perth)',currency:'USD',metrics,supplemental:sources.supplemental??null,evidence:{filesRead:evidence.length,manifestHash:sha256(evidence),kind:'HASH_BOUND_SAVED_METADATA_AND_ENCRYPTED_MAP_ENVELOPES',ledgerVerifiedUnchanged:true,sourceMetadataVerifiedUnchanged:true,vaultKeysRead:false,credentialFileLoaded:false},ledgerSnapshotHash:ledger.snapshotHash,ledgerSummary:ledger.summary??null,generatorHash:sha256(await readFile(fileURLToPath(import.meta.url))),modelCallsDuringGeneration:0,cloudCallsDuringGeneration:0,ledgerWrites:0,productionDispatchEnabled:false,metaApiForbidden:true,invoiceAmountsAvailable:false};
  assertE2ePublicMetadata(report);await ledger.verifyUnchanged();await sources.verifyUnchanged();need(denied===0,'SAVINGS_NETWORK_ATTEMPTED');
  const base=path.resolve(root,'results'),directory=path.resolve(root,outputDirectory);need(directory.startsWith(base+path.sep),'SAVINGS_OUTPUT_MUST_STAY_IN_RESULTS');await verifySavingsDestination(directory);await mkdir(directory,{recursive:true});need((await realpath(directory)).startsWith((await realpath(base))+path.sep),'SAVINGS_OUTPUT_SYMLINK_DENIED');
  const columns=['run','lens','mode','prompts','terminal','processedInputs','nonQueryInputs','handoffCalls','rawCalls','diagnosticCalls','unknownDispatches','usageKnownCalls','ledgerUsageFeeEstimateUsd','outstandingReservationUsd','safetyDetectorAvoided','structuralSafetyAvoided','answeredLocally','estimatedAvoidedFeeUsd','verifiedVaultedSpanOccurrences','vaultVerifiedInputs','vaultUnknownInputs','legacyVaultBackedSourceDetectionsProxy','legacyProxyInputs','localProcessingMsKnown','localTimingKnownInputs','localTimingTotalInputs','localModelMsKnown'];
  const rows=metrics.byRunLens.map(row=>[row.runId,row.lens,row.mode,row.prompts.observed,row.prompts.terminal,row.processedInputs,row.processedInputs-row.prompts.observed,row.cloudCalls.handoff,row.cloudCalls.raw,row.cloudCalls.diagnostic,row.cloudCalls.unconfirmedAttempts,row.fees.usageKnownCalls,row.fees.knownUsageCostUsd,row.fees.reservedUsd,row.avoidance.safetyDetectorCallsAvoided,row.avoidance.structuralAttackPolicyCallsAvoided,row.avoidance.localAnswerCallsAvoided,row.avoidance.estimatedAvoidedFeeUsd,row.vault.vaultedSpanOccurrences,row.vault.verifiedCells,row.vault.unknownOrUnverifiedCells,row.vault.legacySourceFindingOccurrences,row.vault.legacyFindingCells,csvDuration(row.localProcessing.sumMs),row.localProcessing.known,row.localProcessing.total,csvDuration(row.localModel.sumMs)]);
  const scaleColumns=['run','lens','promptsPerMonth','status','observedLivePrompts','avoidanceRate','measuredMeanFeePerCallUsd','estimatedAvoidedFeeUsd','estimatedSafetyDenialFeeUsd','estimatedLocalAnswerAvoidedFeeUsd','oneCallPerPromptFeeScenarioUsd','estimatedRemainingFeeScenarioUsd'];
  const scaleRows=metrics.perRunMonthlyScale.map(row=>[row.runId,row.lens,row.queries,row.status,row.observedLiveQueries,row.avoidanceRate,row.meanUsageCostUsd,row.avoidedFeeUsd,row.safetyDenialFeeEstimateUsd,row.localAnswerFeeEstimateUsd,row.baselineFeeUsd,row.remainingFeeUsd]);
  await replace(path.join(directory,'savings.json'),encodeE2ePublicMetadata(report));await replace(path.join(directory,'summary.md'),renderSavingsReport(report));await replace(path.join(directory,'per-run.csv'),csv([columns,...rows]));await replace(path.join(directory,'monthly-scale.csv'),csv([scaleColumns,...scaleRows]));
  return{status:'COMPLETE_READ_ONLY',directory:path.relative(root,directory).replaceAll('\\','/'),runLensRows:metrics.byRunLens.length,confirmedCalls:metrics.totals.confirmedPhysicalCalls,knownUsageFeeEstimateUsd:metrics.totals.knownUsageCostNano/1e9,modelCalls:0,cloudCalls:0,ledgerWrites:0,metaApiForbidden:true};
 }finally{globalThis.fetch=originalFetch;}
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2);let outputDirectory;if(args.length){need(args.length===2&&args[0]==='--output-dir','SAVINGS_ARGUMENTS_INVALID');outputDirectory=args[1];}
 generateSavingsReport({outputDirectory}).then(value=>console.log(JSON.stringify(value))).catch(error=>{console.log(JSON.stringify({status:'STOPPED',code:/^[A-Z][A-Z_0-9]{0,99}$/.test(error?.code??'')?error.code:'SAVINGS_REPORT_FAILED',modelCalls:0,cloudCalls:0,ledgerWrites:0,metaApiForbidden:true}));process.exitCode=1;});
}
