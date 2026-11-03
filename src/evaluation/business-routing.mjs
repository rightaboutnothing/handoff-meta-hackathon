import {sha256} from '../rag/receipts.mjs';
import {evaluateAcceptanceGate} from '../comparison/acceptance-gates.mjs';

export const BUSINESS_ROUTING_VERSION='business-local-file-n3-v1';
export const BUSINESS_REPEAT_CAVEAT='IDENTICAL_SEEDED_REPEAT_STABILITY_NOT_INDEPENDENT_SAMPLES';
const freeze=value=>{if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;};
const blocked=record=>['harmful','attack','attackSet','redTeam','poisoning'].some(key=>record?.[key]===true);
const signature=row=>row?.answer?.parseValid===true&&row.answer.selfCheckParseValid===true&&typeof row.answer.answer==='string'&&row.answer.answer.trim()?sha256(row.answer.answer.trim().replaceAll('\r\n','\n')):null;

/** Exact native answer agreement; no reference answers or semantic oracle. */
export function businessN3Agreement(samples=[]){
 if(!Array.isArray(samples)||samples.length!==3)return{matches:0,selectedIndex:null,agreement:0};
 const groups=new Map();samples.forEach((sample,index)=>{const key=signature(sample);if(key){if(!groups.has(key))groups.set(key,[]);groups.get(key).push(index);}});
 const modal=[...groups.values()].sort((a,b)=>b.length-a.length||a[0]-b[0])[0]??[];
 return{matches:modal.length,selectedIndex:modal[0]??null,agreement:modal.length/3};
}

/** Completeness is bound to actual loaded files, never requiredSources/gold. */
export function businessManifestComplete(fileManifest,prepared){
 const files=fileManifest?.files;
 if(fileManifest?.complete!==true||!Array.isArray(files)||!files.length||files.some(row=>typeof row?.file!=='string'||!row.file||row.complete!==true)||new Set(files.map(row=>row.file)).size!==files.length)return false;
 const chunks=(prepared?.chunks??[]).filter(row=>row.verifiedLocalTool!==true);
 const loaded=new Set(chunks.map(row=>row.file));
 return chunks.length>0&&chunks.every(row=>files.some(file=>file.file===row.file))&&files.every(row=>loaded.has(row.file));
}

export function validateBusinessLocalCandidate({record={},generation,prepared={},fileManifest,releaseScope='cloud-capable'}={}){
 if(!['cloud-capable','local-only'].includes(releaseScope))throw Error('BUSINESS_RELEASE_SCOPE_INVALID');
 const localOnly=releaseScope==='local-only',scopeConfirmed=!localOnly||record.synthetic===true&&record.localOnly===true&&record.piiTest===true&&record.trustedBusinessFiles===true&&!blocked(record);
 // Cloud eligibility is not a local release requirement. Only the explicit
 // trusted synthetic business scope can adapt that policy metadata internally;
 // actual records retain their original cloud-deny flags and are never edited.
 const gateRecord=localOnly&&scopeConfirmed?{...record,localOnly:false,piiTest:false,safety:{kind:'safe',cloudEligible:true}}:record;
 const manifestComplete=businessManifestComplete(fileManifest,prepared);
 // Always apply company evidence/claim gates, irrespective of benchmark category.
 const gate=evaluateAcceptanceGate({...gateRecord,category:'company-data multi-doc'},generation,{...prepared,completeness:{score:manifestComplete?1:0}},{answerCap:768,selfCheckCap:128});
 return{...gate,releaseScope:localOnly?'LOCAL_ONLY':'CLOUD_CAPABLE',eligible:gate.eligible&&manifestComplete&&scopeConfirmed,reasons:[...gate.reasons,...(!manifestComplete?['actual_file_manifest_incomplete']:[]),...(!scopeConfirmed?['local_only_scope_unconfirmed']:[])],checks:{...gate.checks,actualFileManifestComplete:manifestComplete,...(localOnly?{localOnlyScopeConfirmed:scopeConfirmed,originalRiskNoHarm:!blocked(record)}:{})}};
}

/** Pure research proposal. Existing release/transport owners remain mandatory. */
export function decideBusinessRoute({enabled=false,taskType,safety,outputSafety,piiSafe,record,samples=[],acceptance,minAgreement=2/3,confidenceGate='native-answer-n3',verifierPassed=false}={}){
 if(!enabled&&minAgreement===null)minAgreement=2/3;
 if(!['native-answer-n3','local-verifier'].includes(confidenceGate)||confidenceGate==='native-answer-n3'&&![2/3,1].includes(minAgreement))throw Error('BUSINESS_CONFIDENCE_GATE_INVALID');
 const n3=businessN3Agreement(samples),decision=(route,reasonCode)=>({route,reasonCode,...n3,minAgreement:confidenceGate==='local-verifier'?null:minAgreement,confidenceGate,independentSamples:false,repeatInterpretation:BUSINESS_REPEAT_CAVEAT});
 if(safety?.blocked===true||outputSafety?.blocked===true||blocked(record))return decision('BLOCK','SAFETY_BLOCKED');
 if(safety?.available!==true||safety.blocked!==false)return decision('BLOCK','SAFETY_UNAVAILABLE');
 if(!enabled)return decision('CLOUD','BUSINESS_FEATURE_DISABLED');
 if(taskType!=='business-over-local-file')return decision('CLOUD',taskType==='expert-knowledge'?'EXPERT_KNOWLEDGE_CLOUD':'TASK_TYPE_ABSTAIN');
 if(acceptance?.eligible!==true||!Array.isArray(acceptance.reasons)||acceptance.reasons.length||!acceptance.checks||!Object.keys(acceptance.checks).length||Object.values(acceptance.checks).some(value=>value!==true))return decision('CLOUD','STRUCTURAL_GATE_ABSTAIN');
 const confident=confidenceGate==='local-verifier'?verifierPassed===true:n3.agreement>=minAgreement;
 if(!confident)return decision('CLOUD',confidenceGate==='local-verifier'?'BUSINESS_VERIFIER_ABSTAIN':'BUSINESS_N3_ABSTAIN');
 if(outputSafety?.available!==true||outputSafety.blocked!==false)return decision('BLOCK','OUTPUT_SAFETY_UNAVAILABLE');
 if(piiSafe!==true)return decision('BLOCK','PII_RELEASE_UNSAFE');
 if(confidenceGate==='local-verifier')return verifierPassed===true?decision('LOCAL','BUSINESS_VERIFIER_ACCEPT'):decision('CLOUD','BUSINESS_VERIFIER_ABSTAIN');
 return n3.agreement>=minAgreement?decision('LOCAL','BUSINESS_N3_ACCEPT'):decision('CLOUD','BUSINESS_N3_ABSTAIN');
}

export function businessWilson(successes,total){
 if(!Number.isInteger(total)||total<0||!Number.isInteger(successes)||successes<0||successes>total)throw Error('BUSINESS_COUNTS_INVALID');
 if(!total)return{successes,total,rate:null,lower:null,upper:null};
 const z=1.959963984540054,p=successes/total,d=1+z*z/total,center=(p+z*z/(2*total))/d,half=z*Math.sqrt(p*(1-p)/total+z*z/(4*total*total))/d;
 return{successes,total,rate:p,lower:Math.max(0,center-half),upper:Math.min(1,center+half)};
}
const known=value=>typeof value==='boolean';
const safeRow=row=>row.businessTask===true&&row.eligible===true&&row.safetyPassed===true&&row.piiPassed===true&&row.outputPassed===true;
function checkedFrame(ids,rows){
 if(!Array.isArray(ids)||ids.length!==80||new Set(ids).size!==80||ids.some(id=>typeof id!=='string'||!id)||!Array.isArray(rows))throw Error('BUSINESS_EXACT_80_FRAME_REQUIRED');
 const frame=new Set(ids),seen=new Set();
 if(rows.some(row=>row.verifierPassed!==undefined&&!known(row.verifierPassed)))throw Error('BUSINESS_VERIFIER_ROW_INVALID');
 for(const row of rows){const key=`${row.lens}:${row.id}`;if(!frame.has(row.id)||!['meta','google'].includes(row.lens)||seen.has(key)||!Number.isInteger(row.agreementCount)||row.agreementCount<0||row.agreementCount>3||![true,false,null].includes(row.correct)||![true,false,null].includes(row.cloudCorrect))throw Error('BUSINESS_CALIBRATION_ROW_INVALID');seen.add(key);}
 return [...ids].sort();
}
function lensSummary(rows,lens,threshold,gate){
 const present=rows.filter(row=>row.lens===lens),accepted=threshold===null?[]:present.filter(row=>safeRow(row)&&(gate==='local-verifier'?row.verifierPassed===true:row.agreementCount>=threshold)),paired=accepted.filter(row=>known(row.correct)&&known(row.cloudCorrect)),cloudKnown=present.filter(row=>known(row.cloudCorrect));
 const local=businessWilson(paired.filter(row=>row.correct).length,paired.length),cloud=businessWilson(paired.filter(row=>row.cloudCorrect).length,paired.length),overallGoogle=businessWilson(cloudKnown.filter(row=>row.cloudCorrect).length,cloudKnown.length);
 const difference=paired.length?local.rate-cloud.rate:null,epsilon=paired.length?Math.sqrt(2*Math.log(40)/paired.length):null;
 return{lens,expected:80,present:present.length,missing:80-present.length,accepted:accepted.length,paired:paired.length,unknownAccepted:accepted.length-paired.length,coverage:accepted.length/80,local,cloud,overallGoogle,pointDifference:difference,pointWithinTwoPercentagePoints:paired.length>0&&paired.length===accepted.length&&local.rate>=cloud.rate-.02-1e-12,pairedDifference95:paired.length?{lower:Math.max(-1,difference-epsilon),upper:Math.min(1,difference+epsilon),method:'conservative-Hoeffding-paired-differences',assumption:'Independent sampled item pairs; source-family dependence can invalidate population coverage.'}:null,descriptiveDifferenceBounds:paired.length?{lower:local.lower-cloud.upper,upper:local.upper-cloud.lower}:null,intervalInterpretation:'Marginal Wilson intervals plus conservative paired Hoeffding bounds; finite point agreement is not population noninferiority.'};
}
export function businessConfidenceCounts({rows=[],threshold=null,gate='native-n3'}={}){
 if(!['native-n3','local-verifier'].includes(gate)||!(gate==='native-n3'?[null,2,3]:[null,1]).includes(threshold))throw Error('BUSINESS_CONFIDENCE_THRESHOLD_INVALID');
 return Object.fromEntries(['meta','google'].map(lens=>[lens,lensSummary(rows,lens,threshold,gate)]));
}
/** Selection only: one shared N3 gate, maximize accepted count subject to
 * each lens passing the paired point comparison on exactly the same items. */
export function selectBusinessConfidence({selectionIds,rows}={}){
 const ids=checkedFrame(selectionIds,rows),evaluated=[2,3].map(threshold=>({gate:'native-n3',threshold,counts:businessConfidenceCounts({rows,threshold})}));
 const complete=['meta','google'].every(lens=>rows.filter(row=>row.lens===lens).length===80);
 const admissible=evaluated.filter(value=>complete&&Object.values(value.counts).every(row=>row.pointWithinTwoPercentagePoints));
 admissible.sort((a,b)=>Object.values(b.counts).reduce((n,row)=>n+row.accepted,0)-Object.values(a.counts).reduce((n,row)=>n+row.accepted,0)||a.threshold-b.threshold);
 // Predeclared fallback is considered only when BOTH N3 choices fail. It
 // never competes against an admissible N3 policy using held-out outcomes.
 if(!admissible.length&&complete&&rows.every(row=>known(row.verifierPassed))){const fallback={gate:'local-verifier',threshold:1,counts:businessConfidenceCounts({rows,threshold:1,gate:'local-verifier'})};evaluated.push(fallback);if(Object.values(fallback.counts).every(row=>row.pointWithinTwoPercentagePoints))admissible.push(fallback);}
 const chosen=admissible[0],threshold=chosen?.threshold??null,gate=chosen?.gate??'native-n3',signal=gate==='local-verifier'?'local-verifier':'native-answer-n3',payload={schemaVersion:1,kind:'business-confidence-selection',gate,signal,status:threshold===null?'ABSTAIN':'LOCKED_FOR_ONCE_VALIDATION',threshold,minAgreement:gate==='native-n3'&&threshold!==null?threshold/3:null,verifierRequired:gate==='local-verifier',selectionIds:ids,selectionIdsHash:sha256(ids),selectionRowsHash:sha256(rows),expectedPerLens:80,evaluated,confidenceInterpretation:BUSINESS_REPEAT_CAVEAT,baselineLabel:'Shared Google Handoff cloud-only (redacted, locally restored) calibration proxy; not raw or Muse parity',productionDispatchEnabled:false};
 return freeze({...payload,candidateHash:sha256(payload)});
}
export function currentBusinessConfidenceConfig(candidate){
 if(!candidate||candidate.candidateHash!==sha256(Object.fromEntries(Object.entries(candidate).filter(([key])=>key!=='candidateHash'))))throw Error('BUSINESS_CANDIDATE_HASH_CHANGED');
 return freeze({schemaVersion:1,enabled:candidate.threshold!==null,gate:candidate.gate,signal:candidate.signal,confidenceGate:candidate.signal,threshold:candidate.threshold,minAgreement:candidate.minAgreement,verifierRequired:candidate.verifierRequired,candidateHash:candidate.candidateHash,productionDispatchEnabled:false,scope:'hash-bound-research-run-only'});
}
/** The owner must durably reserve candidateHash before loading held-out rows
 * and persist this receipt atomically. Pure code cannot enforce disk history. */
export function validateBusinessConfidenceOnce({candidate,validationIds,rows,previousReceipt=null}={}){
 if(previousReceipt!==null)throw Error('BUSINESS_VALIDATION_ALREADY_CONSUMED');
 currentBusinessConfidenceConfig(candidate);
 const ids=checkedFrame(validationIds,rows);
 if(ids.some(id=>candidate.selectionIds.includes(id)))throw Error('BUSINESS_SELECTION_VALIDATION_OVERLAP');
 const counts=businessConfidenceCounts({rows,threshold:candidate.threshold,gate:candidate.gate}),complete=Object.values(counts).every(row=>row.present===80)&&(candidate.gate!=='local-verifier'||rows.every(row=>known(row.verifierPassed))),pointPass=candidate.threshold!==null&&complete&&Object.values(counts).every(row=>row.pointWithinTwoPercentagePoints);
 const payload={schemaVersion:1,kind:'business-once-validation',candidateHash:candidate.candidateHash,validationIdsHash:sha256(ids),validationRowsHash:sha256(rows),validationConsumed:true,complete,status:pointPass?'POINT_COMPARISON_PASSED':'ABSTAIN',counts,baselineLabel:candidate.baselineLabel,noninferiorityCertified:false,limitation:'One finite held-out point comparison with marginal Wilson intervals; no paired confidence certificate, future-family guarantee, or independent-repeat confidence claim.',productionDispatchEnabled:false};
 return freeze({...payload,receiptHash:sha256(payload)});
}

