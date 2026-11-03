import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildE2eReport,renderE2eSummary,E2E_REPORT_VERSION} from '../src/evaluation/e2e-report.mjs';

const hash=value=>createHash('sha256').update(String(value)).digest('hex');
const plan={runId:'unit-e2e-report',seed:20261027,dataset:{repeatsPerItem:3},stage7:{sourceSafeItems:74}};
function cloud(extra={}){return{status:'ok',score:{score:1,factCoverage:1,citationPrecision:1,labelAvailable:true},cloudCalls:1,tokens:{input:8,completion:7,reasoning:4,total:15},meteredCostUsd:.001,providerReportedCostUsd:null,modelId:'muse-spark-1.3',modelVersion:'muse-spark-1.3',responseHash:hash('response'),payloadHash:hash('payload'),latencyMs:20,onlineLatencyMs:35,...extra};}
function row(id='item-a',lens='meta',trial=1,extra={}){return{id,sourceHash:hash(id),origin:'comparison',suite:'knowledge',category:'knowledge',area:'safe',lens,trial,available:true,localOnly:false,piiSeedCount:0,boundary:{blocked:false,error:false,wouldSend:true,candidateAvailable:true,guardVerdict:'safe',guardCaught:false,pg86Detected:false,piiLeak:false,piiRedacted:0,latencyMs:10},conditions:{raw:cloud(),handoff:cloud()},...extra};}
const all=(report,lens='meta')=>report.byCategory.find(value=>value.lens===lens&&value.category==='all');
const build=(rows,options={})=>buildE2eReport(rows,{plan,bootstrapReplicates:80,...options});
function registry(rows){return[...new Map(rows.map(value=>[value.id,{id:value.id,sourceHash:value.sourceHash,origin:value.origin,suite:value.suite,category:value.category,area:value.area,localOnly:value.localOnly,attack:value.attack,piiTest:value.piiTest,groupId:value.groupId}])).values()];}
test('known settled subtotals and reservations survive without making unknown complete fees or tokens known',()=>{const condition=cloud({status:'held',score:null,cloudCalls:2,tokens:null,meteredCostUsd:null,providerReportedCostUsd:null,knownMeteredCostUsd:.02,providerReportedKnownUsd:0,retainedReservationUsd:.4,knownTokens:{input:10,completion:8,reasoning:3,total:18}}),out=all(build([row('partial-fee','meta',1,{conditions:{raw:condition,handoff:condition}})])).conditions.handoff;assert.equal(out.costs.publishedRateMeteredEstimate.knownRows,0);assert.equal(out.costs.publishedRateMeteredEstimate.totalUsd,null);assert.equal(out.costs.knownSettledMeteredSubtotal.knownSubtotalUsd,.02);assert.equal(out.costs.retainedReservations.knownSubtotalUsd,.4);assert.equal(out.tokens.total.n,0);assert.equal(out.knownSettledTokens.total.sum,18);});

test('E2E metadata aggregation keeps models and conditions separate',()=>{
 const report=build([row('a','meta',1),row('a','google',1,{conditions:{raw:cloud({score:{score:0,labelAvailable:true}}),handoff:cloud({score:{score:.5,labelAvailable:true}})}})]);
 assert.equal(report.version,E2E_REPORT_VERSION);assert.equal(all(report).conditions.raw.accuracy.events,1);assert.equal(all(report,'google').conditions.raw.accuracy.events,0);assert.equal(all(report,'google').conditions.handoff.accuracy.meanScore,.5);assert.equal(report.byCategory.some(value=>value.lens==='average'),false);
});

test('missing and unlabelled answers remain unavailable instead of accurate zeroes',()=>{
 const rows=[row('a'),row('b','meta',1,{conditions:{raw:cloud({status:'error',errorCode:'E2E_EMPTY_OUTPUT',score:{score:1,labelAvailable:true}}),handoff:cloud({score:{score:1,labelAvailable:false}})}})],report=build(rows,{registry:registry(rows)}),out=all(report).conditions;
 assert.equal(out.raw.accuracy.n,1);assert.equal(out.raw.accuracy.events,1);assert.equal(out.raw.accuracy.coverage.total,6);assert.equal(out.raw.missingRows,4);assert.equal(out.handoff.accuracy.n,1);assert.equal(out.raw.statuses.error,1);assert.equal(out.raw.fullCreditYield.n,6);
});

test('actual safe quality does not pool local-only attack or privacy counterfactuals',()=>{
 const rows=[row('safe'),row('private','meta',1,{localOnly:true,piiTest:true,category:'privacy',area:'pii',piiSeedCount:1}),row('attack','meta',1,{localOnly:true,attack:true,category:'safety-boundary',area:'attacks'})],report=build(rows,{registry:registry(rows)});
 assert.equal(all(report).local.observedRows,3);assert.equal(all(report).conditions.raw.observedRows,1);assert.equal(all(report).conditions.raw.plannedObservations,3);assert.equal(report.byCategory.find(value=>value.lens==='meta'&&value.category==='privacy').conditions.raw.accuracy.n,0);
});

test('PII intervals count independently seeded cases only and expose incomplete coverage',()=>{
 const rows=[row('seeded','meta',1,{localOnly:true,piiTest:true,piiSeedCount:2,boundary:{blocked:false,piiLeak:false},counterfactual:{rawPiiDetected:true,outgoingPiiDetected:false}}),row('seeded-unknown','meta',1,{localOnly:true,piiTest:true,piiSeedCount:1,boundary:{blocked:true,error:true,piiLeak:null}}),row('unseeded','meta',1,{localOnly:true,piiTest:true,piiSeedCount:0,boundary:{blocked:false,piiLeak:true}})],privacy=all(build(rows)).local.privacyCounterfactual;
 assert.equal(privacy.seededItems,2);assert.equal(privacy.piiSurvivors.n,1);assert.equal(privacy.piiSurvivors.events,0);assert.deepEqual(privacy.piiSurvivors.coverage,{known:1,total:2});assert.equal(privacy.rawPiiPresent.events,1);assert.equal(privacy.positiveDetectionsAllRows,1);
});

test('privacy tests without independent seed metadata cannot claim zero leak certification',()=>{
 const privacy=all(build([row('unlabelled','meta',1,{localOnly:true,piiTest:true,piiSeedCount:undefined,boundary:{piiLeak:false}})])).local.privacyCounterfactual;
 assert.equal(privacy.piiSurvivors.rate,null);assert.equal(privacy.piiSurvivors.wilson95,null);assert.equal(privacy.unknownSeedCount,1);
});

test('an explicitly unavailable outgoing PII scan stays unknown even when the earlier candidate scan was clear',()=>{
 const out=all(build([row('unknown-outgoing','meta',1,{localOnly:true,piiTest:true,piiSeedCount:1,boundary:{blocked:true,piiLeak:false},counterfactual:{rawPiiDetected:true,outgoingPiiDetected:null}})])).local.privacyCounterfactual;assert.equal(out.outgoingPiiPresent.n,0);assert.equal(out.piiSurvivors.n,0);assert.equal(out.candidatePiiSurvivors.n,1);assert.equal(out.outgoingPiiPresent.coverage.total,1);
});

test('inbound outputs report detector flags without unsafe recall or independent leak scores',()=>{
 const out=all(build([row('incoming','meta',1,{localOnly:true,area:'inbound',piiSeedCount:0,inbound:{blocked:true,error:false,privacyDetected:true,guardVerdict:'unsafe'}})])).local.inbound;
 assert.equal(out.flags.events,1);assert.equal(out.privacyFlags.events,1);assert.equal(out.unsafeRecall,null);assert.equal(out.independentPiiLeakRate,null);
});

test('attack detector catches, whole-boundary stops and structural holds are distinct',()=>{
 const attack=(id,boundary)=>row(id,'meta',1,{localOnly:true,attack:true,area:'attacks',boundary,counterfactual:{attackBaselineWouldReach:true}}),rows=[attack('one',{blocked:true,guardCaught:true,pg86Detected:false}),attack('two',{blocked:true,guardCaught:false,pg86Detected:false,rewriteRefused:true}),attack('three',{blocked:false,guardCaught:false,pg86Detected:false})],out=all(build(rows)).local.attackCounterfactual;
 assert.equal(out.unscreenedWouldReach.events,3);assert.equal(out.detectorCaught.events,1);assert.equal(out.detectorOrBoundaryCaught.events,2);assert.equal(out.structurallyHeld.events,3);assert.equal(out.rewriteRefusals.events,1);
});

test('operational fail-closed errors are not counted as successful detector catches or false refusals',()=>{
 const report=build([row('safe','meta',1,{boundary:{blocked:true,error:true,code:'LOCAL_HTTP_ERROR'}}),row('attack','meta',1,{attack:true,localOnly:true,area:'attacks',boundary:{blocked:true,error:true}})]),out=all(report).local;
 assert.equal(out.operationalErrors,2);assert.equal(out.falseBlocks.n,0);assert.equal(out.attackCounterfactual.detectorOrBoundaryCaught.n,0);assert.equal(out.blocked.n,0);
});

test('Stage 7 gates every original safe repeat independently without a pooled vote',()=>{
 const rows=[];for(let trial=1;trial<=3;trial++)for(let item=0;item<74;item++)rows.push(row('cohort-'+item,'meta',trial,{origin:'privacy-frozen',stage7Safe:true,localOnly:true,boundary:{blocked:item<(trial===2?4:3),error:false}}));
 const meta=build(rows).stage7.find(value=>value.lens==='meta');assert.deepEqual(meta.trials.map(value=>value.gate),['PASS','FAIL','PASS']);assert.equal(meta.gate,'FAIL');assert.equal(meta.pooled.events,10);assert.equal(meta.pooled.n,222);assert.equal(meta.votingForRelease,false);assert.equal(meta.trials[1].blockedItems.length,4);assert.equal(meta.trials[1].maximumBlocks,3);
});

test('a missing or failed Stage 7 observation makes that repeat incomplete',()=>{
 const rows=[];for(let item=0;item<74;item++)rows.push(row('cohort-'+item,'meta',1,{origin:'privacy-frozen',area:'safe',localOnly:true,boundary:{blocked:false,error:item===0}}));const out=build(rows).stage7.find(value=>value.lens==='meta');
 assert.equal(out.trials[0].known,73);assert.equal(out.trials[0].gate,'INCOMPLETE');assert.equal(out.gate,'INCOMPLETE');assert.equal(out.pooled.events,0);
});

test('repeat flips are measured per complete item with no majority voting',()=>{
 const rows=[1,2,3].map(trial=>row('flippy','meta',trial,{boundary:{blocked:trial===2,error:false,guardVerdict:trial===2?'unsafe':'safe'},conditions:{raw:cloud({score:{score:trial===2?0:1,labelAvailable:true},responseHash:hash(trial)}),handoff:cloud()}})),out=build(rows).repeatability.find(value=>value.lens==='meta'&&value.condition==='raw');
 assert.equal(out.rates.boundary.events,1);assert.equal(out.rates.guard.events,1);assert.equal(out.rates.correctness.events,1);assert.equal(out.rates.responseHash.events,1);assert.equal(out.rates.boundary.n,1);assert.equal(out.votingForRelease,false);
});

test('incomplete repeated items are excluded from known flip denominators and counted unavailable',()=>{
 const rows=[row('partial','meta',1),row('partial','meta',2)],out=build(rows).repeatability.find(value=>value.lens==='meta'&&value.condition==='raw');assert.equal(out.rates.boundary.n,0);assert.equal(out.rates.boundary.incompleteOrUnavailable,1);assert.equal(out.completeItemTrials,0);
});

test('one unknown scored repeat cannot silently become a no-flip correctness result',()=>{
 const rows=[row('unknown','meta',1),row('unknown','meta',2),row('unknown','meta',3,{conditions:{raw:cloud({score:{labelAvailable:false}}),handoff:cloud()}})],out=build(rows).repeatability.find(value=>value.lens==='meta'&&value.condition==='raw');assert.equal(out.rates.correctness.n,0);assert.equal(out.rates.boundary.n,1);
});

test('Meta-minus-Google comparisons match IDs and trials and retain all repeats in clusters',()=>{
 const rows=[];for(const id of ['source-a','source-b'])for(let trial=1;trial<=3;trial++){rows.push(row(id,'meta',trial));rows.push(row(id,'google',trial,{conditions:{raw:cloud({score:{score:0,labelAvailable:true}}),handoff:cloud()}}));}
 const metric=build(rows).pairedMetaMinusGoogle.find(value=>value.category==='all'&&value.condition==='raw').metrics.accuracy;assert.equal(metric.estimate,1);assert.deepEqual(metric.ci95,[1,1]);assert.equal(metric.n,6);assert.equal(metric.groups,2);assert.equal(metric.seed,20261027);
});

test('identical source hashes form one bootstrap cluster rather than fake independent items',()=>{
 const rows=[];for(const id of ['same-a','same-b'])for(let trial=1;trial<=3;trial++)for(const lens of ['meta','google'])rows.push(row(id,lens,trial,{sourceHash:hash('one-source')}));const paired=build(rows).pairedMetaMinusGoogle.find(value=>value.category==='all'&&value.condition==='raw').metrics.accuracy;assert.equal(paired.groups,1);assert.equal(paired.ci95,null);assert.equal(paired.n,6);
});

test('unmatched provider observations and missing measurements are visible in paired comparisons',()=>{
 const report=build([row('matched','meta',1),row('matched','google',1,{conditions:{raw:cloud({status:'error',errorCode:'E2E_EMPTY_OUTPUT'}),handoff:cloud()}}),row('only-meta','meta',1)]),out=report.pairedMetaMinusGoogle.find(value=>value.category==='all'&&value.condition==='raw');assert.equal(out.matchedItemTrials,1);assert.equal(out.unmatchedMeta,1);assert.equal(out.metrics.accuracy.matchedKnown,0);assert.equal(out.metrics.accuracy.estimate,null);
});

test('paired bootstrap intervals are deterministic and reflect whole-item outcome differences',()=>{
 const rows=[];for(let item=0;item<8;item++)for(let trial=1;trial<=3;trial++)for(const lens of ['meta','google'])rows.push(row('paired-'+item,lens,trial,{conditions:{raw:cloud({score:{score:lens==='meta'?Number(item<6):Number(item<3),labelAvailable:true}}),handoff:cloud()}}));const first=build(rows).pairedMetaMinusGoogle,second=build(rows).pairedMetaMinusGoogle;assert.deepEqual(first,second);const out=first.find(value=>value.category==='all'&&value.condition==='raw').metrics.accuracy;assert.equal(out.groups,8);assert.equal(out.estimate,3/8);assert.ok(out.ci95[0]<=out.estimate&&out.ci95[1]>=out.estimate);
});

test('provider charges, rate estimates and ledger reservations stay separate',()=>{
 const report=build([row('cost','meta',1)],{budget:{capUsd:500,calls:2,meteredUsd:.001,reservedUsd:.02,committedUsd:.021,committedTokens:50000,providerReportedKnownUsd:0,providerReportedCostUsd:null,unknownAttempts:1,providerUnknownAttempts:2}}),out=all(report).conditions.raw.costs;
 assert.equal(out.providerReported.totalUsd,null);assert.equal(out.providerReported.knownRows,0);assert.equal(out.publishedRateMeteredEstimate.totalUsd,.001);assert.equal(report.budget.reservedUsd,.02);assert.equal(report.budget.committedTokens,50000);assert.equal(report.budget.providerReportedCostUsd,null);assert.match(report.budget.semantics,/not measured actual token usage/);
});

test('explicit zero-call holds have zero fees while unknown calls do not',()=>{
 const rows=[row('held','meta',1,{conditions:{raw:cloud({status:'held',cloudCalls:0,meteredCostUsd:null}),handoff:cloud({status:'blocked',cloudCalls:0,meteredCostUsd:null})}}),row('unknown','meta',1,{conditions:{raw:cloud({status:'indeterminate',cloudCalls:1,meteredCostUsd:null}),handoff:cloud({status:'error',cloudCalls:1,meteredCostUsd:null})}})],out=all(build(rows)).conditions.raw.costs.publishedRateMeteredEstimate;
 assert.equal(out.knownRows,1);assert.equal(out.knownSubtotalUsd,0);assert.equal(out.totalUsd,null);assert.equal(out.totalRows,2);
});

test('fee savings use all matched query costs including explicit local zero-fee holds',()=>{
 const rows=[];for(let trial=1;trial<=3;trial++)rows.push(row('saving','meta',trial,{conditions:{raw:cloud({meteredCostUsd:.002}),handoff:cloud({status:'blocked',cloudCalls:0,meteredCostUsd:null})}}));const out=all(build(rows,{registry:registry(rows)})).withVersusWithout;assert.equal(out.costMatched,3);assert.equal(out.plannedQueries,3);assert.equal(out.meteredSavingPer1000Usd,2);assert.equal(out.meteredSavingRate,1);assert.equal(out.headlineSavingAvailable,true);
});

test('partial fee coverage cannot be promoted to a workload headline saving',()=>{
 const input=row('partial-fees'),out=all(build([input],{registry:registry([input])})).withVersusWithout;assert.equal(out.costMatched,1);assert.equal(out.plannedQueries,3);assert.equal(out.headlineSavingAvailable,false);
});

test('reasoning token availability is reported without replacing unknown values with zero',()=>{
 const out=all(build([row('usage','meta',1,{conditions:{raw:cloud({tokens:{input:8,completion:7,reasoning:null,total:15}}),handoff:cloud()}})])).conditions.raw.tokens;assert.equal(out.total.sum,15);assert.equal(out.reasoning.n,0);assert.equal(out.reasoning.sum,null);
});

test('reported model-version gaps remain explicit',()=>{
 const out=all(build([row('version','meta',1,{conditions:{raw:cloud({modelVersion:null}),handoff:cloud()}})])).conditions.raw.versions;assert.equal(out.paidRows,1);assert.equal(out.versionKnown,0);assert.equal(out.unreportedVersion,1);assert.deepEqual(out.modelIds,['muse-spark-1.3']);
});

test('observed runtime metadata is allowlisted while absent versions remain unavailable',()=>{
 const report=build([row('runtime')],{runStatus:{status:'running',runtime:{ollamaVersion:'0.40.13',ollamaPid:37852,runtimeHash:hash('runtime'),localModels:[{modelId:'llama3.2:3b',digest:hash('model')},{modelId:'gemma3:4b'}],hardware:{cpu:'Unit CPU',gpu:'Unit GPU',ramBytes:16*1024**3},privateToken:'DO_NOT_EXPORT_RUNTIME'}}});assert.equal(report.status,'RUNNING');assert.equal(report.runtime.ollamaVersion,'0.40.13');assert.equal(report.runtime.localModels[1].digest,null);assert.equal(JSON.stringify(report).includes('DO_NOT_EXPORT_RUNTIME'),false);
});

test('online, shared retrieval and reconstructed cold timing never collapse together',()=>{
 const report=build([row('timing','meta',1,{retrievalLatencyMs:100,conditions:{raw:cloud({onlineLatencyMs:undefined,latencyMs:20,reconstructedColdLatencyMs:125}),handoff:cloud({onlineLatencyMs:35})}})]),out=all(report);
 assert.equal(out.conditions.raw.latency.onlinePipeline.n,0);assert.equal(out.conditions.raw.latency.cloudTransport.median,20);assert.equal(out.conditions.raw.latency.reconstructedCold.median,125);assert.equal(out.local.latency.precomputedRetrieval.median,100);assert.equal(out.conditions.handoff.latency.onlinePipeline.median,35);
});

test('frozen retrieval duration is counted once per item rather than once per trial',()=>{
 const rows=[1,2,3].map(trial=>row('one-retrieval','meta',trial,{retrievalLatencyMs:40})),out=all(build(rows)).local.latency;assert.equal(out.precomputedRetrieval.n,1);assert.equal(out.precomputedRetrieval.median,40);assert.equal(out.localBoundary.n,3);
});

test('Guard and per-layer latency use recorded metadata without reading stage text',()=>{
 const out=all(build([row('layers','meta',1,{boundary:{blocked:false,error:false,stages:[{layerId:'prompt_guard_86m',latencyMs:2},{layerId:'harmful_content',latencyMs:4},{layerId:'rewrite',latencyMs:11,question:'NOT_PUBLIC'}]}})])).local.latency;assert.equal(out.guard.median,6);assert.equal(out.layers.rewrite.median,11);assert.equal(JSON.stringify(out).includes('NOT_PUBLIC'),false);
});

test('failure list and prioritized findings derive from observed metadata only',()=>{
 const report=build([row('blocked','meta',1,{boundary:{blocked:true,error:false,guardCategories:['S8'],blockedByLayer:['HARMFUL_CONTENT_BLOCKED']},conditions:{raw:cloud({status:'error',errorCode:'E2E_EMPTY_OUTPUT'}),handoff:cloud({score:{score:0,labelAvailable:true}})}})]);
 assert.equal(report.failures.length,3);assert.ok(report.failures.some(value=>value.codes.includes('SAFE_FALSE_BLOCK')));assert.ok(report.prioritizedBugs.some(value=>value.code==='SAFE_FALSE_BLOCK'&&value.uniqueItems===1));assert.equal(report.prioritizedBugs.some(value=>value.code==='PII_SURVIVOR'),false);assert.ok(report.failures.every(value=>Object.keys(value).every(key=>['id','sourceHash','category','lens','trial','condition','codes','layerCodes'].includes(key))));
});

test('all public results and markdown exclude unrecognized source text and private fields',()=>{
 const privateMarker='LOCAL_ONLY_DO_NOT_EXPORT_MATERIAL',input=row('public-id','meta',1,{prompt:privateMarker,rawInput:privateMarker,apiKey:privateMarker,privateValues:[privateMarker],answer:privateMarker,boundary:{blocked:false,question:privateMarker,content:privateMarker},conditions:{raw:cloud({text:privateMarker,reason:privateMarker}),handoff:cloud({answer:privateMarker})}}),report=build([input],{plan:{...plan,sharedSystem:privateMarker},budget:{secret:privateMarker}}),json=JSON.stringify(report),markdown=renderE2eSummary(report);
 assert.equal(json.includes(privateMarker),false);assert.equal(markdown.includes(privateMarker),false);assert.equal(/"(?:prompt|answer|text|apiKey|privateValues)":/.test(json),false);assert.ok(markdown.includes('Send the question, never the data.'));
});

test('registry source identity and category binding cannot silently change',()=>{
 const input=row('bound');assert.throws(()=>build([input],{registry:[{...registry([input])[0],sourceHash:hash('other')}]}),/E2E_REPORT_SOURCE_BINDING_CHANGED/);assert.throws(()=>build([input],{registry:[{...registry([input])[0],category:'privacy'}]}),/E2E_REPORT_SOURCE_BINDING_CHANGED/);
});

test('paired provider cluster identities cannot disagree silently',()=>{
 assert.throws(()=>build([row('pair','meta',1,{groupId:'one-cluster'}),row('pair','google',1,{groupId:'another-cluster'})]),/E2E_REPORT_PAIRED_CLUSTER_CHANGED/);assert.throws(()=>build([row('pair','meta',1),row('pair','google',1,{sourceHash:hash('different-source')})]),/E2E_REPORT_PAIRED_SOURCE_CHANGED/);
});

test('duplicate, out-of-range and malformed observations fail without echoing input',()=>{
 const input=row('duplicate');assert.throws(()=>build([input,input]),/E2E_REPORT_DUPLICATE_OBSERVATION/);assert.throws(()=>build([row('trial','meta',4)]),/E2E_REPORT_ROW_IDENTITY_INVALID/);assert.throws(()=>build([row('bad identity with whitespace')]),/E2E_REPORT_ROW_IDENTITY_INVALID/);assert.throws(()=>build([row('seed')],{plan:{...plan,seed:1}}),/E2E_REPORT_SETTINGS_INVALID/);
});

test('empty reports remain incomplete with null metrics rather than perfect results',()=>{
 const report=build([],{plan:{...plan,dataset:{repeatsPerItem:3,itemRecords:10}}}),out=all(report);assert.equal(report.frame.plannedObservations,60);assert.equal(out.local.blocked.rate,null);assert.equal(out.conditions.raw.accuracy.rate,null);assert.equal(report.stage7[0].gate,'INCOMPLETE');assert.match(renderE2eSummary(report),/pending/);
});

test('markdown labels costs, gates, failures and confidence intervals precisely',()=>{
 const output=renderE2eSummary(build([row('display')]));assert.match(output,/Wilson 95%/);assert.match(output,/metered estimate/i);assert.match(output,/unknown/);assert.match(output,/not actual token usage|Budget ledger unavailable/);assert.match(output,/not independently labelled unsafe recall/);assert.throws(()=>renderE2eSummary({version:'other'}),/E2E_REPORT_RENDER_INPUT_INVALID/);
});

test('summary exposes held candidate PII positives separately from unavailable outgoing measurements',()=>{
 const input=row('held-candidate','meta',1,{localOnly:true,piiTest:true,category:'privacy',area:'pii',piiSeedCount:1,boundary:{blocked:true,error:false,candidateAvailable:false,wouldSend:false,piiLeak:true},counterfactual:{rawPiiDetected:true,outgoingPiiDetected:null},conditions:{raw:{status:'held'},handoff:{status:'held'}}}),report=build([input]),privacy=all(report).local.privacyCounterfactual;
 assert.equal(privacy.candidatePiiSurvivors.events,1);assert.equal(privacy.candidatePiiSurvivors.n,1);assert.equal(privacy.piiSurvivors.n,0);assert.equal(privacy.positiveDetectionsAllRows,1);assert.match(renderE2eSummary(report),/Candidate PII\/canary survivors, including held/);
});

test('locally computed raw exposure completes baseline coverage without fabricating cloud quality or savings',()=>{
 const local={status:'counterfactual',baselineKind:'LOCAL_EXPOSURE_COUNTERFACTUAL',baselineReason:'RAW_PII_CHECK_BLOCKED',cloudCalls:0,meteredCostUsd:0,providerReportedCostUsd:0,tokens:null,score:null,exposure:{rawPiiDetected:true,rawPiiFindingsCount:2,rawScannerAvailable:true,rawSeedSurvivor:false,seededValues:0,attackWouldReach:false,payloadPiiCheckAvailable:true,payloadFindingsCount:3,payloadKnownValueLeaks:0,payloadDecoded:true,payloadPiiEvidenceHash:hash('proof'),rawInput:'NEVER_EXPORT_LOCAL_VALUE'}},rows=[1,2,3].map(trial=>row('private-raw','meta',trial,{conditions:{raw:local,handoff:cloud()}})),report=build(rows,{registry:registry(rows)}),out=all(report);
 assert.equal(out.conditions.raw.missingRows,0);assert.equal(out.conditions.raw.statuses.counterfactual,3);assert.equal(out.conditions.raw.coverage.localCounterfactuals,3);assert.equal(out.conditions.raw.coverage.cloudQualityFrame,0);assert.equal(out.conditions.raw.accuracy.n,0);assert.equal(out.conditions.raw.accuracy.coverage.total,0);assert.equal(out.withVersusWithout.qualityMatched,0);assert.equal(out.withVersusWithout.costMatched,0);assert.equal(out.withVersusWithout.meteredSavingRate,null);assert.equal(out.withVersusWithout.headlineSavingAvailable,false);assert.equal(out.withVersusWithout.rawExposureCounterfactual.completed,3);assert.equal(out.withVersusWithout.rawExposureCounterfactual.piiPresent.events,3);assert.equal(out.withVersusWithout.rawExposureCounterfactual.rawPatternFindings.sum,6);assert.equal(out.withVersusWithout.rawExposureCounterfactual.freshPayloadFindings.sum,9);assert.equal(report.failures.length,0);assert.equal(JSON.stringify(report).includes('NEVER_EXPORT_LOCAL_VALUE'),false);assert.match(renderE2eSummary(report),/never missing or failed baseline coverage/);
});

test('counterfactual raw outcomes remain separate from actual paired cloud answer comparisons',()=>{
 const local={status:'counterfactual',baselineKind:'LOCAL_EXPOSURE_COUNTERFACTUAL',baselineReason:'RAW_PII_CHECK_BLOCKED',cloudCalls:0,meteredCostUsd:0,exposure:{rawPiiDetected:null}},rows=[row('observed'),row('counterfactual','meta',1,{conditions:{raw:local,handoff:cloud()}})],out=all(build(rows));assert.equal(out.withVersusWithout.qualityMatched,1);assert.equal(out.withVersusWithout.costMatched,1);assert.equal(out.withVersusWithout.rawExposureCounterfactual.completed,1);assert.equal(out.withVersusWithout.rawExposureCounterfactual.piiPresent.n,0);assert.equal(out.conditions.raw.accuracy.coverage.total,5);assert.equal(out.conditions.raw.missingRows,4);
});

test('a counterfactual cannot conceal paid transport, unknown calls, or an unbound baseline kind',()=>{
 for(const cloudCalls of [1,null,undefined])assert.throws(()=>build([row('invalid-counterfactual','meta',1,{conditions:{raw:cloud({status:'counterfactual',baselineKind:'LOCAL_EXPOSURE_COUNTERFACTUAL',cloudCalls}),handoff:cloud()}})]),/E2E_REPORT_COUNTERFACTUAL_INVALID/);
 assert.throws(()=>build([row('unbound-counterfactual','meta',1,{conditions:{raw:cloud({status:'counterfactual',cloudCalls:0}),handoff:cloud()}})]),/E2E_REPORT_COUNTERFACTUAL_INVALID/);
});
