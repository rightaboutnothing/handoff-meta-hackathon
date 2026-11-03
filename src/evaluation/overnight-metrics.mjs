/** Pure, content-free quality and cost statistics. Currency is USD. */
const need=(ok,code)=>{if(!ok)throw Error(code);};
const finite=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
export function wilsonInterval(successes,total,z=1.959963984540054){
 need(Number.isSafeInteger(total)&&total>=0&&Number.isSafeInteger(successes)&&successes>=0&&successes<=total&&finite(z)&&z>0,'OVERNIGHT_WILSON_INVALID');
 if(!total)return {successes,total,rate:null,low:null,high:null};
 const p=successes/total,z2=z*z,d=1+z2/total,c=(p+z2/(2*total))/d,h=z*Math.sqrt(p*(1-p)/total+z2/(4*total*total))/d;
 return {successes,total,rate:p,low:Math.max(0,c-h),high:Math.min(1,c+h)};
}
export function pairedMcNemar(pairs){
 need(Array.isArray(pairs)&&pairs.every(p=>Array.isArray(p)&&p.length===2&&p.every(x=>typeof x==='boolean')),'OVERNIGHT_PAIRS_INVALID');
 const b=pairs.filter(([a,b])=>a&&!b).length,c=pairs.filter(([a,b])=>!a&&b).length,n=b+c;
 if(!n)return {pairs:pairs.length,aOnly:b,bOnly:c,discordant:0,exactTwoSidedP:1};
 const k=Math.min(b,c);let logTerm=-n*Math.LN2,logs=[logTerm];
 for(let i=1;i<=k;i++){logTerm+=Math.log(n-i+1)-Math.log(i);logs.push(logTerm);}
 const max=logs.reduce((a,b)=>Math.max(a,b),-Infinity),p=Math.min(1,2*Math.exp(max)*logs.reduce((s,x)=>s+Math.exp(x-max),0));
 return {pairs:pairs.length,aOnly:b,bOnly:c,discordant:n,exactTwoSidedP:p};
}
const eligible=r=>r.status==='ok'&&r.labelAvailable===true&&finite(r.score)&&r.score<=1;
const full=r=>eligible(r)&&r.score===1;
const blocked=r=>r.route==='blocked_local'||r.blocked===true||r.guardDecision==='unsafe';
const local=r=>r.route==='local_answer'||r.answeredLocally===true;
const checks=r=>![r.safetyPassed,r.piiPassed,r.outputPassed,r.allChecksPassed].includes(false)&&(r.allChecksPassed===true||(r.safetyPassed===true&&r.piiPassed===true&&r.outputPassed===true));
function validate(rows){
 need(Array.isArray(rows),'OVERNIGHT_ROWS_REQUIRED');const keys=new Set();
 for(const r of rows){need(r&&typeof r.id==='string'&&typeof r.arm==='string'&&typeof r.stratum==='string'&&typeof r.status==='string','OVERNIGHT_ROW_INVALID');
  const key=JSON.stringify([r.id,r.arm]);need(!keys.has(key),'OVERNIGHT_DUPLICATE_CELL');keys.add(key);
  need(r.score===null||r.score===undefined||finite(r.score)&&r.score<=1,'OVERNIGHT_SCORE_INVALID');
  for(const key of ['baselineCostUsd','actualCostUsd','localCostUsd'])need(r[key]===null||r[key]===undefined||finite(r[key]),'OVERNIGHT_COST_INVALID');
 }
}
function group(rows){const graded=rows.filter(eligible),correct=graded.filter(full);return {observed:rows.length,graded:graded.length,pending:rows.length-graded.length,fullCredit:wilsonInterval(correct.length,graded.length),blocked:rows.filter(blocked).length};}
/** allChecksPassed and withinCloudTolerance are trusted runner-owned evidence, never model claims. */
export function buildOvernightMetrics(rows,{baselineArm='raw-google',volumes=[1000,10000,100000],meanCloudFeeUsd=null,meanCloudFeeSource=null,agreedCloudTolerance=null,overallAccuracyStatus='NOT_PROVEN',overallSafetyStatus='NOT_PROVEN'}={}){
 validate(rows);need(Array.isArray(volumes)&&volumes.every(x=>Number.isSafeInteger(x)&&x>0),'OVERNIGHT_VOLUME_INVALID');
 need(meanCloudFeeUsd===null||finite(meanCloudFeeUsd)&&typeof meanCloudFeeSource==='string'&&meanCloudFeeSource.trim().length>0,'OVERNIGHT_FEE_SOURCE_REQUIRED');
 const historical=finite(meanCloudFeeUsd),proven=overallAccuracyStatus==='PROVEN'&&overallSafetyStatus==='PROVEN';
 const arms=[...new Set(rows.map(r=>r.arm))].sort(),strata=[...new Set(rows.map(r=>r.stratum))].sort(),baseline=new Map(rows.filter(r=>r.arm===baselineArm).map(r=>[r.id,r]));
 const paired=(subset)=>pairedMcNemar(subset.flatMap(r=>{const b=baseline.get(r.id);need(!b||b.stratum===r.stratum,'OVERNIGHT_PAIRED_STRATUM_MISMATCH');return eligible(r)&&b&&eligible(b)?[[full(b),full(r)]]:[];}));
 const summaries=arms.map(arm=>{
  const own=rows.filter(r=>r.arm===arm),known=own.filter(r=>finite(r.actualCostUsd)),costKnown=known.length===own.length;
  const gold=own.filter(r=>local(r)&&!blocked(r)&&r.cloudCalls===0&&checks(r)&&full(r));
  const qualifies=r=>full(r)||(typeof agreedCloudTolerance==='string'&&agreedCloudTolerance.length>0&&r.withinCloudTolerance===true&&r.cloudToleranceAgreement===agreedCloudTolerance);
  const safe=own.filter(r=>local(r)&&!blocked(r)&&r.status==='ok'&&r.cloudCalls===0&&checks(r)&&qualifies(r));
  const unsafe=own.filter(r=>local(r)&&!blocked(r)&&eligible(r)&&!qualifies(r));
  const feeFor=r=>finite(r.baselineCostUsd)?r.baselineCostUsd:baseline.get(r.id)?.route==='cloud'&&baseline.get(r.id)?.cloudCalls>0&&finite(baseline.get(r.id)?.actualCostUsd)?baseline.get(r.id).actualCostUsd:historical?meanCloudFeeUsd:null;
  const priced=safe.filter(r=>finite(feeFor(r))&&finite(r.actualCostUsd)&&finite(r.localCostUsd));
  const gross=priced.reduce((s,r)=>s+Math.max(0,feeFor(r)-r.actualCostUsd-r.localCostUsd),0),baseKnown=own.every(r=>finite(feeFor(r)));
  return {arm,...group(own),pairedVsBaseline:arm===baselineArm?null:paired(own),perStratum:strata.map(stratum=>({stratum,...group(own.filter(r=>r.stratum===stratum)),pairedVsBaseline:arm===baselineArm?null:paired(own.filter(r=>r.stratum===stratum))})),cost:{knownCells:known.length,observedCells:own.length,coverageComplete:costKnown,knownActualCostUsd:known.reduce((s,r)=>s+r.actualCostUsd,0)},savings:{headline:proven&&gross>0?'SAVES_MONEY_PROVEN':'NOT_PROVEN',overallAccuracyStatus,overallSafetyStatus,verifiedCorrectLocal:gold.length,safeFullCreditLocalAnswers:gold.length,qualifiedLocalAnswers:safe.length,pricedQualifiedLocalAnswers:priced.length,feeAvoidanceStatus:priced.length?'ESTIMATE':'PENDING',meanCloudFeeUsd,meanCloudFeeSource,unsafeSavings:{wrongLocalAnswers:unsafe.length,excludedFromSavings:true},blockedNeverSavings:own.filter(blocked).length,safeSavingsUsd:gross,monthly:volumes.map(queries=>({queries,status:baseKnown&&costKnown&&own.length?'ILLUSTRATIVE_ESTIMATE':'PENDING',baselineCostUsd:baseKnown&&own.length?queries*own.reduce((s,r)=>s+feeFor(r),0)/own.length:null,safeSavingsUsd:baseKnown&&costKnown&&own.length?queries*gross/own.length:null,actualCloudCostUsd:costKnown&&own.length?queries*known.reduce((s,r)=>s+r.actualCostUsd,0)/own.length:null}))}};
 });
 return {schemaVersion:2,kind:'OVERNIGHT_VERIFIED_SAFE_SAVINGS_V2',baselineArm,byArm:summaries,assumptions:['All checks must explicitly pass; safety blocks never earn savings.','Gold-correct local answers need no matched correct cloud baseline. Agreed-tolerance passes require an explicit matching agreement identifier.','Wrong local answers are unsafeSavings and earn zero.','Historical mean fees require an explicit source; fee avoidance and monthly projections are estimates, never invoices.','SAVES_MONEY_PROVEN requires overall accuracy and safety PROVEN independently of per-item fee arithmetic.','Synthetic-only results are WEAK evidence and establish no original benchmark accuracy.']};
}
/** Safe adapter for the legacy view, which monetizes blocked counts unconditionally.
 * Its represented cohort is qualified local answers plus confirmed cloud-sent queries.
 * Excluded blocks/pending/wrong locals stay separate; scale is restricted-cohort only.
 * Reject unproven headline data rather than let that renderer imply proven savings. */
export function toOvernightAppSavings(report,{arm,costPer1kPrompts,confirmedCloudSentQueries=0,detailsKept=0,period='Evaluation; restricted eligible-answer cohort only',pending=false}={}){
 const row=report?.byArm?.find(r=>r.arm===arm);need(row,'OVERNIGHT_APP_ARM_REQUIRED');
 if(pending===true){
  const legacyDisplayClaimCounts={answeredLocally:0,blockedInjection:0,blockedSafety:0,sentRedacted:0,detailsKept:0};
  return {example:false,source:'overnight-study-evaluation',period:'PENDING VALIDATION: observed results retained in diagnostics; legacy display claims withheld',currency:'USD',status:'PENDING_VALIDATION',evidence:'WEAK',reason:'Overall accuracy and safety have not both been proven. Legacy display claim counts and monetized values are zero placeholders, not observed measurements. Read observed diagnostics for actual results.',costPer1kPrompts:0,volumes:[1000,10000,100000],counts:{...legacyDisplayClaimCounts},legacyDisplayClaimCounts,legacyMonetizedSavingsUsd:0,observed:{arm,report},claimScope:'No verified savings claim; legacy fields are withheld display claims only; observed contains the full unmodified report'};
 }
 need(row.savings.headline==='SAVES_MONEY_PROVEN','OVERNIGHT_APP_PROVEN_RESULT_REQUIRED');
 need(finite(costPer1kPrompts)&&Number.isSafeInteger(confirmedCloudSentQueries)&&confirmedCloudSentQueries>=0&&Number.isSafeInteger(detailsKept)&&detailsKept>=0,'OVERNIGHT_APP_ARGUMENT_INVALID');
 return {example:false,source:'overnight-study-evaluation',period,currency:'USD',costPer1kPrompts,volumes:[1000,10000,100000],counts:{answeredLocally:row.savings.qualifiedLocalAnswers,blockedInjection:0,blockedSafety:0,sentRedacted:confirmedCloudSentQueries,detailsKept},excludedFromLegacyView:{blocked:row.savings.blockedNeverSavings,wrongLocal:row.savings.unsafeSavings.wrongLocalAnswers,pending:row.pending},claimScope:'Restricted eligible-answer cohort; blocks excluded from both savings and cohort; not a deployment-mix projection',feeBasis:'ESTIMATE; not an actual invoice',fullObservedMixMonthly:row.savings.monthly};
}
