/** Versioned output ownership and preservation of the registered107-item frame.
 * No model, cloud, filesystem, environment or dispatch capability. */
import {tuesdayNightHash,TUESDAY_NIGHT_PARENT_HASH,TUESDAY_NIGHT_V4_WINDOW,assertTuesdayNightWindow,TUESDAY_NIGHT_STRATA,TUESDAY_NIGHT_LENSES,tuesdayNightQuotas,rankTuesdayNightIds} from './tuesday-night-plan.mjs';
const need=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
export const TUESDAY_REGISTERED_107_PLAN_HASH='830ec4d3e5bc9c2c19807771e3c09f4f5d0a8e518ef21986568ca8b905be3a6d';
export function resolveTuesdayNightNamespace({revision='v1',dryRun=false}={}){
 need(['v1','v2','v3','v4','v5'].includes(revision)&&typeof dryRun==='boolean','NIGHT_REVISION_INVALID');
 return Object.freeze({revision,runId:'tuesday-night-20261103-'+(dryRun?'dry3-':'')+revision,out:'results/2026-11-03-phase-ab/night'+(revision==='v1'?'':'-'+revision),config:revision==='v1'?'config/engine-local.json':'config/engine-local-afternoon.json',routing:revision==='v1'?'results/2026-11-02-engine-build-v2/routing-frozen.json':'results/2026-11-03-phase-ab/afternoon/routing/r3/policy.json',registeredPlan:'results/2026-11-03-phase-ab/night/full/plan.json',...(revision==='v4'?{window:TUESDAY_NIGHT_V4_WINDOW}:{})});
}
export function retainRegisteredTuesdaySelection({candidatePlan,registeredPlan,parentManifest}={}){
 const {planHash,...registeredBody}=registeredPlan??{};
 need(planHash===TUESDAY_REGISTERED_107_PLAN_HASH&&tuesdayNightHash(registeredBody)===planHash&&registeredPlan.chosenItems===107&&registeredPlan.records?.length===107&&registeredPlan.parentHash===TUESDAY_NIGHT_PARENT_HASH,'NIGHT_REGISTERED_SELECTION_CHANGED');
 need(parentManifest?.manifestHash===TUESDAY_NIGHT_PARENT_HASH&&parentManifest.records?.length===120&&candidatePlan?.parentHash===TUESDAY_NIGHT_PARENT_HASH,'NIGHT_REGISTERED_PARENT_CHANGED');
 const records=registeredPlan.records,seen=new Set();
 for(const row of records){const original=parentManifest.records.find(item=>item.id===row.id);need(original&&!seen.has(row.id)&&['promptHash','sourceHash','recordHash'].every(field=>row[field]===original[field]),'NIGHT_REGISTERED_RECORD_CHANGED');seen.add(row.id);}
 need(parentManifest.records.filter(row=>seen.has(row.id)).every((row,index)=>row.id===records[index].id),'NIGHT_REGISTERED_ORDER_CHANGED');
 const body={...candidatePlan};delete body.planHash;Object.assign(body,{selectionLockedToPlanHash:planHash,selectionLockedRecordHash:tuesdayNightHash(records),requiredItems:107,selectionDecision:'PRESERVE_PREVIOUSLY_SEALED_107_IDS_IN_PARENT_ORDER'});
 if(candidatePlan.status!=='PENDING_REQUIRED_MEASUREMENTS'){
  const projection=candidatePlan.candidates?.find(row=>row.items===107);need(projection&&Number.isFinite(projection.totalBudgetMs)&&typeof projection.fitsWindow==='boolean','NIGHT_REGISTERED_TIMING_UNAVAILABLE');
  Object.assign(body,{status:projection.fitsWindow?'READY_FOR_REVIEW_NOT_SEALED':'LOCKED_SELECTION_EXCEEDS_WINDOW',chosenItems:107,physicalCells:projection.physicalCells,logicalCells:projection.logicalCells,projection:structuredClone(projection),records:structuredClone(records),byStratum:structuredClone(registeredPlan.byStratum)});
 }
 return{...body,planHash:tuesdayNightHash(body)};
}

/** V4-only, predeclared timing cut. Never uses answer, route or safety outcomes.
 * The registered107 remains immutable as the selectable parent frame. */
export function selectRegisteredTuesdaySubset({candidatePlan,registeredPlan,parentManifest}={}){
 retainRegisteredTuesdaySelection({candidatePlan:{...candidatePlan,status:'PENDING_REQUIRED_MEASUREMENTS'},registeredPlan,parentManifest});
 assertTuesdayNightWindow(candidatePlan.window);need(candidatePlan.window.planningStartUtc||tuesdayNightHash(candidatePlan.window)===tuesdayNightHash(TUESDAY_NIGHT_V4_WINDOW),'NIGHT_V4_WINDOW_REQUIRED');
 const body={...candidatePlan};delete body.planHash;Object.assign(body,{registeredParentPlanHash:registeredPlan.planHash,registeredParentRecordHash:tuesdayNightHash(registeredPlan.records),registeredMaximumItems:107,minimumItems:6,selectionDecision:'MAXIMUM_FITTING_REGISTERED_SUBSET_ALL_STRATA_FIXED_SEED_ID_RANK',cutRule:'HAMILTON_REGISTERED_CAPACITIES_MAXIMUM_N_LE107_25_PERCENT_MARGIN_30_MIN_DRAIN_NO_OUTCOMES'});
 if(candidatePlan.status==='PENDING_REQUIRED_MEASUREMENTS')return{...body,cutReason:'PENDING_TIMING_NO_CUT_CHOSEN',planHash:tuesdayNightHash({...body,cutReason:'PENDING_TIMING_NO_CUT_CHOSEN'})};
 const registered=registeredPlan.records.map(row=>({...row,stratum:parentManifest.records.find(original=>original.id===row.id).stratum})),counts=Object.fromEntries(TUESDAY_NIGHT_STRATA.map(stratum=>[stratum,registered.filter(row=>row.stratum===stratum).length])),window=candidatePlan.window,setup=candidatePlan.candidates?.[0]?.setupOverheadMs;
 need(Number.isFinite(setup)&&setup>=0&&candidatePlan.rates,'NIGHT_V4_TIMING_REQUIRED');
 const candidates=[];for(let total=6;total<=107;total++){const quotas=tuesdayNightQuotas(counts,total);let cellMs=0,physicalCells=0;for(const stratum of TUESDAY_NIGHT_STRATA){const shared=candidatePlan.pairing?.byStratum?.[stratum]?.verified===true;physicalCells+=quotas[stratum]*(shared?2:4);for(const lens of TUESDAY_NIGHT_LENSES){const rates=Object.values(candidatePlan.rates[stratum]?.[lens]??{});need(rates.length===(shared?1:2)&&rates.every(row=>Number.isFinite(row.latencyMs)&&row.latencyMs>0),'NIGHT_V4_RATE_INVALID');cellMs+=quotas[stratum]*rates.reduce((sum,row)=>sum+row.latencyMs,0);}}
 const marginMs=Math.ceil((setup+cellMs)*(window.marginNumerator-window.marginDenominator)/window.marginDenominator),totalBudgetMs=setup+cellMs+marginMs+window.reserveMs;candidates.push({items:total,quotas,physicalCells,logicalCells:total*4,profiledLocalTimeMs:cellMs,setupOverheadMs:setup,marginMs,reserveMs:window.reserveMs,totalBudgetMs,fitsWindow:totalBudgetMs<=window.windowMs});}
 const chosen=candidates.filter(row=>row.fitsWindow).at(-1),wanted=new Set();if(chosen)for(const stratum of TUESDAY_NIGHT_STRATA)for(const id of rankTuesdayNightIds(registered,stratum).slice(0,chosen.quotas[stratum]))wanted.add(id);
 const records=registeredPlan.records.filter(row=>wanted.has(row.id)),byStratum=Object.fromEntries(TUESDAY_NIGHT_STRATA.map(stratum=>[stratum,records.filter(row=>registered.find(original=>original.id===row.id).stratum===stratum).map(row=>row.id)]));
 Object.assign(body,{status:chosen?'READY_FOR_REVIEW_NOT_SEALED':'NO_STRATIFIED_SIZE_FITS',chosenItems:chosen?.items??null,physicalCells:chosen?.physicalCells??null,logicalCells:chosen?.logicalCells??null,projection:chosen??null,candidates,records,byStratum,selectedRecordHash:tuesdayNightHash(records),cutReason:!chosen?'NO_ALL_STRATA_SUBSET_FITS':chosen.items===107?'NO_CUT_REQUIRED_REGISTERED107_FITS':(window.planningStartUtc?'REGISTERED107_EXCEEDS_PLANNING_NOW_TO0730_MARGIN_AND_RESERVE_CUT_BEFORE_SEAL':'REGISTERED107_EXCEEDS_CONSERVATIVE_0800_WINDOW_CUT_BEFORE_SEAL')});
 return{...body,planHash:tuesdayNightHash(body)};
}
