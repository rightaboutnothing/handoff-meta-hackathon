/** Adapter-only Phase3 runner outline. This module has no model/cloud client,
 * corpus loader, credential loader or command-line entrypoint. Root must wire
 * the actual local engine, AES machine-local store and verified gate receipt. */
import {nightHash,assertNightMetadata} from './overnight-io.mjs';
import {assertTuesdaySubsetManifest,assertTuesdaySubsetOutcome,summarizeTuesdaySubset,TUESDAY_SUBSET_ARMS,TUESDAY_SUBSET_LENSES,TUESDAY_SUBSET_MAX_MS} from './tuesday-subset.mjs';
const need=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const receiptBody=value=>Object.fromEntries(Object.entries(value).filter(([key])=>key!=='receiptHash'));
export function createTuesdaySubsetRunner({manifest,launchReceipt,sourceHash,settingsHash,privateStore,privateStoragePolicy,readPublic,writePublic,writePending=async()=>{},runLocal,assertRunning=async()=>{},onMilestone=async()=>{},clock=()=>Date.now(),startedAt}={}){
 assertTuesdaySubsetManifest(manifest);need(launchReceipt?.status==='PASS'&&launchReceipt.kind==='TUESDAY_PHASE3_LAUNCH_PREREQUISITE_V1'&&launchReceipt.manifestHash===manifest.manifestHash&&digest(launchReceipt.receiptHash)&&nightHash(receiptBody(launchReceipt))===launchReceipt.receiptHash&&launchReceipt.timing?.withinSixHours===true&&launchReceipt.timing.projectedMs<=TUESDAY_SUBSET_MAX_MS&&launchReceipt.actualCloudCalls===0&&launchReceipt.productionDispatchEnabled===false&&launchReceipt.productionKillSwitchOn===true,'TUESDAY_SUBSET_LAUNCH_RECEIPT_REQUIRED');
 need(digest(sourceHash)&&digest(settingsHash)&&privateStoragePolicy==='AES_256_GCM_MACHINE_LOCAL'&&typeof privateStore?.read==='function'&&typeof privateStore?.write==='function'&&typeof readPublic==='function'&&typeof writePublic==='function'&&typeof runLocal==='function','TUESDAY_SUBSET_RUNNER_CONFIG_INVALID');
 const start=startedAt;need(Number.isFinite(start)&&start<=clock(),'TUESDAY_SUBSET_START_INVALID');const deadline=start+TUESDAY_SUBSET_MAX_MS,binding=nightHash({kind:'TUESDAY_LOCAL_120_RUNNER_V1',manifestHash:manifest.manifestHash,launchReceiptHash:launchReceipt.receiptHash,sourceHash,settingsHash,startedAt:start,deadline}),rows=[],byId=new Map(manifest.records.map(row=>[row.id,row]));
 const identity=(meta,lens,arm)=>({kind:'tuesday-subset-finished',binding,id:meta.id,lens,arm}),check=row=>assertTuesdaySubsetOutcome(row,{meta:byId.get(row.id),lens:row.lens,arm:row.arm,binding,manifestHash:manifest.manifestHash});
 const bound=()=>{assertTuesdaySubsetManifest(manifest);need(launchReceipt.receiptHash===nightHash(receiptBody(launchReceipt)),'TUESDAY_SUBSET_RECEIPT_CHANGED');};
 async function recover(meta,lens,arm){const key=identity(meta,lens,arm),published=await readPublic(key),saved=await privateStore.read('tuesday-subset-finished',key);if(!saved){need(!published,'TUESDAY_SUBSET_CHECKPOINT_INTEGRITY_FAILURE');return null;}
  need(saved.identity&&nightHash(saved.identity)===nightHash(key)&&saved.row&&digest(saved.privateArtifactHash)&&nightHash(saved.privateValue)===saved.privateArtifactHash&&(!published||nightHash(published)===nightHash(saved.row)),'TUESDAY_SUBSET_CHECKPOINT_INTEGRITY_FAILURE');check(saved.row);need(saved.row.status!=='pending_infra','TUESDAY_SUBSET_FINISHED_STATUS_INVALID');if(!published)await writePublic(key,saved.row);return saved.row;
 }
 async function persist(meta,lens,arm,result){const key=identity(meta,lens,arm),row=result?.row;check(row);need(row.id===meta.id&&row.lens===lens&&row.arm===arm&&row.status!=='pending_infra','TUESDAY_SUBSET_FINISHED_STATUS_INVALID');
  const privateValue=result.privateValue??null;await privateStore.write('tuesday-subset-finished',key,{identity:key,row,privateValue,privateArtifactHash:nightHash(privateValue)});await writePublic(key,row);return row;
 }
 return Object.freeze({binding,startedAt:start,deadline,async run({maxNewCells=Infinity}={}){
  need(maxNewCells===Infinity||Number.isSafeInteger(maxNewCells)&&maxNewCells>=0,'TUESDAY_SUBSET_CELL_LIMIT_INVALID');let newCells=0;
  bound();for(const lens of TUESDAY_SUBSET_LENSES)for(const arm of TUESDAY_SUBSET_ARMS)for(const meta of manifest.records){await assertRunning();bound();const prior=await recover(meta,lens,arm);if(prior){rows.push(prior);continue;}
   if(newCells>=maxNewCells)return{status:'CHECKPOINTED_CELL_LIMIT',binding,startedAt:start,deadline,next:{id:meta.id,lens,arm},summary:summarizeTuesdaySubset({manifest,cases:rows})};
   const plannedCellMs=launchReceipt.timing.byLens?.[lens]?.observedMaximumCellMs*1.25;
   if(clock()>=deadline||Number.isFinite(plannedCellMs)&&clock()+plannedCellMs>deadline)return{status:'PAUSED_DEADLINE_NO_NEW_LAUNCHES',binding,startedAt:start,deadline,next:{id:meta.id,lens,arm},summary:summarizeTuesdaySubset({manifest,cases:rows})};
   const result=await runLocal({meta,lens,arm,binding,manifestHash:manifest.manifestHash,cloudDispatchAllowed:false,productionDispatchEnabled:false,deadline});bound();check(result?.row);
   if(result.row.status==='pending_infra'){assertNightMetadata(result.row);const key=identity(meta,lens,arm);await privateStore.write('tuesday-subset-infra-attempt',{...key,attemptHash:nightHash(result.row),at:clock()},{row:result.row,privateValue:result.privateValue??null});await writePending(key,result.row);rows.push(result.row);await onMilestone({event:'TUESDAY_SUBSET_LOCAL_INFRA_PENDING',id:meta.id,lens,arm,reasonCodes:result.row.reasonCodes,actualCloudCalls:0});continue;}
   const row=await persist(meta,lens,arm,result);rows.push(row);newCells++;await onMilestone({event:'TUESDAY_SUBSET_CELL_SAVED',id:meta.id,lens,arm,done:rows.length,total:480,status:row.status,actualCloudCalls:0});
  }
  const summary=summarizeTuesdaySubset({manifest,cases:rows}),pending=rows.filter(row=>row.status==='pending_infra');return{status:rows.length===480&&pending.length===0?'COMPLETE':'INTERIM_PENDING_INFRA',binding,startedAt:start,deadline,next:pending.length?{id:pending[0].id,lens:pending[0].lens,arm:pending[0].arm}:null,summary};
 }});
}
