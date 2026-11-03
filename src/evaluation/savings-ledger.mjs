import {readFile,readdir,lstat} from 'node:fs/promises';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {sha256} from '../rag/receipts.mjs';
import {makeSavingsCellId} from './savings-metrics.mjs';

const fail=code=>Object.assign(Error(code),{code});
const need=(value,code)=>{if(!value)throw fail(code);};
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const id=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,180}$/.test(value);
const integer=value=>Number.isSafeInteger(value)&&value>=0;
const json=bytes=>JSON.parse(String(bytes).replace(/^\uFEFF/,''));
const lensFor=provider=>provider==='muse-spark'?'meta':provider==='gemini'?'google':null;
const countBy=(rows,key)=>Object.fromEntries([...new Set(rows.map(key))].sort().map(value=>[value,rows.filter(row=>key(row)===value).length]));
const sum=(rows,key)=>rows.reduce((total,row)=>total+(row[key]??0),0);
async function regular(file){const stat=await lstat(file);need(stat.isFile()&&!stat.isSymbolicLink(),'SAVINGS_LEDGER_REGULAR_FILE_REQUIRED');return readFile(file);}
async function optional(file){try{return await regular(file);}catch(error){if(error.code==='ENOENT')return null;throw error;}}

/** SQLite is opened read-only, with a connection-local query-only guard. No
 * budget factory, journal-mode changes, schema creation or settlement occurs. */
function readSnapshot(file,{scoped=true}={}){
 let db;try{
  db=new DatabaseSync(file,{readOnly:true});db.exec('PRAGMA query_only=ON; BEGIN');
  const metadata=db.prepare('SELECT key,value FROM metadata ORDER BY key').all(),attempts=db.prepare('SELECT * FROM attempts ORDER BY request_id').all(),scopes=scoped?db.prepare('SELECT * FROM budget_scopes ORDER BY scope_id').all():[],links=scoped?db.prepare('SELECT * FROM budget_scope_attempts ORDER BY scope_id,request_id').all():[];
  db.exec('COMMIT');return{metadata,attempts,scopes,links};
 }finally{db?.close();}
}
const snapshotHash=snapshot=>sha256({metadata:snapshot.metadata,attempts:snapshot.attempts,scopes:snapshot.scopes,links:snapshot.links});
function billableUsageKnown(row){
 if(row.state!=='settled'||!['input_tokens','completion_tokens','total_tokens','cost_nano'].every(key=>integer(row[key])))return false;
 if(row.provider==='muse-spark')return(row.reasoning_tokens===null||integer(row.reasoning_tokens)&&row.reasoning_tokens<=row.completion_tokens)&&row.total_tokens===row.input_tokens+row.completion_tokens;
 return row.provider==='gemini'&&integer(row.reasoning_tokens)&&row.total_tokens===row.input_tokens+row.completion_tokens+row.reasoning_tokens;
}

/** Pure normalization. Original item IDs are returned only in cellIdentities
 * for internal joining. They must not be published as question/answer content.
 * A reservation is not a fee; a cache reference is not a new durable attempt. */
export function normalizeSavingsLedgerSnapshot({snapshot,carry=null,auditEvents=[]}={}){
 need(snapshot&&Array.isArray(snapshot.metadata)&&Array.isArray(snapshot.attempts)&&Array.isArray(snapshot.scopes)&&Array.isArray(snapshot.links)&&Array.isArray(auditEvents),'SAVINGS_LEDGER_SNAPSHOT_INVALID');
 const identity=json(snapshot.metadata.find(row=>row.key==='identity')?.value??'null');need(id(identity?.runId)&&digest(identity.planHash)&&identity.capUsd===500&&integer(identity.maxCalls),'SAVINGS_LEDGER_IDENTITY_INVALID');
 const rawById=new Map(),scopes=new Map(),links=new Map();
 for(const row of snapshot.attempts){need(typeof row.request_id==='string'&&!rawById.has(row.request_id)&&lensFor(row.provider)&&typeof row.item_id==='string'&&row.item_id.length>0&&['raw','handoff'].includes(row.condition)&&Number.isSafeInteger(row.trial)&&row.trial>0&&Number.isSafeInteger(row.attempt)&&row.attempt>0&&digest(row.payload_hash)&&integer(row.upper_nano)&&['settled','reserved','unknown'].includes(row.state)&&(row.cost_nano===null||integer(row.cost_nano))&&(row.provider_cost_nano===null||integer(row.provider_cost_nano)),'SAVINGS_LEDGER_ATTEMPT_INVALID');rawById.set(row.request_id,row);}
 for(const row of snapshot.scopes){const value=json(row.descriptor);need(digest(row.scope_id)&&!scopes.has(row.scope_id)&&value.scopeId===row.scope_id&&value.rootIdentityHash===sha256(identity)&&id(value.runId)&&value.runId!==identity.runId&&digest(value.planHash)&&integer(value.maxCalls),'SAVINGS_LEDGER_SCOPE_INVALID');scopes.set(row.scope_id,{...value,halted:row.halted??null});}
 for(const link of snapshot.links){need(rawById.has(link.request_id)&&scopes.has(link.scope_id)&&!links.has(link.request_id),'SAVINGS_LEDGER_SCOPE_LINK_INVALID');links.set(link.request_id,link.scope_id);}
 for(const[scopeId,scope]of scopes)need([...links.values()].filter(value=>value===scopeId).length<=scope.maxCalls,'SAVINGS_LEDGER_SCOPE_CAP_INVALID');
 const carryIds=new Set(carry?.requestIds??[]),carried=snapshot.attempts.filter(row=>row.request_id.startsWith('carry:'));need(!carried.length||carry&&id(carry.runId)&&digest(carry.planHash)&&carried.length===carryIds.size&&carried.every(row=>carryIds.has(row.request_id)),'SAVINGS_LEDGER_CARRY_MAPPING_REQUIRED');
 const audit=new Map(),orphans=[];
 for(const event of auditEvents){
  if(!['dispatch','settled','attempt_error'].includes(event.event))continue;let requestId=event.requestIdHash;
  if(!rawById.has(requestId)&&carry&&event.runId===carry.runId)requestId='carry:'+sha256({planHash:carry.planHash,requestId:event.requestIdHash});
  if(!rawById.has(requestId)){orphans.push({runId:id(event.runId)?event.runId:'UNRECORDED',event:event.event});continue;}
  const events=audit.get(requestId)??[];events.push(event);audit.set(requestId,events);
 }
 const cells=new Map(),rows=snapshot.attempts.map(row=>{
  const scopeId=links.get(row.request_id),scope=scopes.get(scopeId),isCarry=row.request_id.startsWith('carry:'),runId=scope?.runId??(isCarry?carry.runId:identity.runId),lens=lensFor(row.provider),events=audit.get(row.request_id)??[];
  need(!isCarry||!scopeId,'SAVINGS_LEDGER_CARRY_SCOPE_INVALID');
  need(events.every(event=>(event.runId===undefined||event.runId===runId)&&(event.provider===undefined||event.provider===row.provider)&&(event.lens===undefined||event.lens===lens)&&(event.condition===undefined||event.condition===row.condition)&&(event.itemId===undefined||event.itemId===row.item_id)&&(event.trial===undefined||event.trial===row.trial)),'SAVINGS_LEDGER_AUDIT_LINK_INVALID');
  const settled=row.state==='settled',confirmedSent=settled||events.some(event=>event.event==='settled'||event.dispatched===true),confirmedNotSent=!confirmedSent&&events.some(event=>event.event==='attempt_error'&&event.dispatched===false),cellId=makeSavingsCellId({runId,lens,id:row.item_id,trial:row.trial});
  cells.set(cellId,{cellId,runId,lens,id:row.item_id,trial:row.trial});
  return{attemptId:sha256(row.request_id),runId,lens,condition:row.condition,cellId,confirmedSent,transportKnown:confirmedSent||confirmedNotSent,settled,usageKnown:billableUsageKnown(row),costNano:settled?row.cost_nano:null,providerCostNano:row.provider_cost_nano,reservedNano:settled?0:row.upper_nano,_scopeId:scopeId??null,_carried:isCarry,_auditEvents:events.length,_ledgerState:row.state};
 });
 const known=rows.filter(row=>row.usageKnown),unresolved=rows.filter(row=>!row.settled),settled=rows.filter(row=>row.settled),providerKnown=rows.filter(row=>row.providerCostNano!==null),mean=sum(known,'costNano');
 const summary={identity:{runId:identity.runId,planHash:identity.planHash,capUsd:identity.capUsd,maxCalls:identity.maxCalls,pricingHash:identity.pricingHash},physicalAttempts:rows.length,confirmedSent:rows.filter(row=>row.confirmedSent).length,confirmedNotSent:rows.filter(row=>row.transportKnown&&!row.confirmedSent).length,transportUnconfirmed:rows.filter(row=>!row.transportKnown).length,settledCalls:settled.length,knownUsageCalls:known.length,settledUsageUnavailable:settled.length-known.length,knownUsageFeeNano:mean,meanKnownUsageFeeNano:known.length?mean/known.length:null,retainedReservationNano:sum(unresolved,'reservedNano'),capCommittedNano:sum(settled,'costNano')+sum(unresolved,'reservedNano'),providerReportedKnownCostNano:sum(providerKnown,'providerCostNano'),providerReportedKnownCostCalls:providerKnown.length,providerInvoiceCostNano:null,ledgerStateCounts:countBy(rows,row=>row._ledgerState),linkage:{scopeLinkedRows:links.size,unscopedRootRows:rows.filter(row=>row._scopeId===null&&!row._carried).length,unscopedSmokeCarryRows:carried.length,withoutAuditRows:rows.filter(row=>row._auditEvents===0).length,withoutAuditByRun:countBy(rows.filter(row=>row._auditEvents===0),row=>row.runId),orphanAuditEvents:orphans.length,orphanAuditByRun:countBy(orphans,row=>row.runId)}};
 return{attempts:rows.map(({_scopeId,_carried,_auditEvents,_ledgerState,...row})=>row),cellIdentities:[...cells.values()],summary,rootIdentity:identity,scopeDescriptors:[...scopes.values()]};
}

async function readCarry({base,snapshot,evidence}){
 const metadata=json(snapshot.metadata.find(row=>row.key==='smoke-carry-forward')?.value??'null'),imported=snapshot.attempts.filter(row=>row.request_id.startsWith('carry:'));
 if(!metadata){need(imported.length===0,'SAVINGS_LEDGER_CARRY_MAPPING_REQUIRED');return null;}
 const receiptFile=path.join(base,'approved-500-carry-forward.json'),receiptRaw=await regular(receiptFile),receipt=json(receiptRaw);need(sha256(receiptRaw)===metadata.receiptHash&&receipt.planHash===metadata.smokePlanHash&&receipt.capUsd===500&&receipt.resetAllowed===false&&typeof receipt.ledgerFile==='string','SAVINGS_LEDGER_CARRY_RECEIPT_INVALID');
 const ledgerFile=path.resolve(receipt.ledgerFile),privateRoot=path.dirname(base),relative=path.relative(privateRoot,ledgerFile);need(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative)&&path.basename(ledgerFile)==='e2e-budget.sqlite','SAVINGS_LEDGER_CARRY_PATH_INVALID');
 const directory=path.dirname(path.dirname(ledgerFile)),planFile=path.join(directory,'plan.json'),planRaw=await regular(planFile),plan=json(planRaw),source=readSnapshot(ledgerFile,{scoped:false}),identity=json(source.metadata.find(row=>row.key==='identity')?.value??'null'),halt=source.metadata.find(row=>row.key==='halted')?.value??null;
 need(sha256(planRaw)===metadata.smokePlanHash&&plan.source?.hash===metadata.smokeSourceHash&&identity.planHash===metadata.smokePlanHash&&identity.capUsd===500&&id(identity.runId)&&source.attempts.length===metadata.calls&&sha256({identity,attempts:source.attempts,halt})===metadata.sourceLedgerHash,'SAVINGS_LEDGER_CARRY_SOURCE_CHANGED');
 const expected=source.attempts.map(row=>({...row,request_id:'carry:'+sha256({planHash:metadata.smokePlanHash,requestId:row.request_id})})).sort((a,b)=>a.request_id.localeCompare(b.request_id));need(sha256(expected)===sha256(imported)&&sum(expected.filter(row=>row.state==='settled'),'cost_nano')===metadata.meteredNanoUsd&&sum(expected.filter(row=>row.state!=='settled'),'upper_nano')===metadata.reservedNanoUsd,'SAVINGS_LEDGER_CARRY_IMPORT_CHANGED');
 evidence.push({file:receiptFile,sha256:sha256(receiptRaw)},{file:planFile,sha256:sha256(planRaw)});
 return{runId:identity.runId,planHash:metadata.smokePlanHash,directory,requestIds:expected.map(row=>row.request_id),sourceLedgerFile:ledgerFile,sourceLedgerHash:snapshotHash(source)};
}

/** Read the existing shared ledger and metadata audit files only. No env/key
 * loader, cloud SDK, model worker, vault, budget writer or runtime is imported.
 * cellIdentities is internal metadata for matching partially finished cells. */
export async function readSavingsLedger({root=process.cwd()}={}){
 root=path.resolve(root);const evidence=[],parentFile=path.join(root,'config/e2e-plan.json'),parentRaw=await regular(parentFile),parent=json(parentRaw),base=path.resolve(root,'../Handoff-private/e2e'),ledgerFile=path.join(parent.persistence.privateDirectory,'budget/e2e-budget.sqlite'),snapshot=readSnapshot(ledgerFile),identity=json(snapshot.metadata.find(row=>row.key==='identity')?.value??'null');need(identity?.runId===parent.runId&&identity.planHash===sha256(parentRaw),'SAVINGS_LEDGER_PARENT_IDENTITY_CHANGED');evidence.push({file:parentFile,sha256:sha256(parentRaw)});
 const carry=await readCarry({base,snapshot,evidence}),directories=new Set([parent.persistence.privateDirectory,...(carry?[carry.directory]:[])]),plans=new Map([[parent.runId,{directory:parent.persistence.privateDirectory,plan:parent}]]),auditEvents=[];
 for(const entry of await readdir(base,{withFileTypes:true}))if(entry.isDirectory()&&!entry.isSymbolicLink())directories.add(path.join(base,entry.name));
 for(const directory of directories){
  const planFile=path.join(directory,'plan.json'),planRaw=await optional(planFile);let runId=path.basename(directory);
  if(planRaw){const plan=json(planRaw);runId=plan.runId??plan.evaluationPermit?.runId??runId;need(id(runId),'SAVINGS_LEDGER_RUN_ID_INVALID');plans.set(runId,{directory,plan});evidence.push({file:planFile,sha256:sha256(planRaw)});}
  for(const relative of ['cloud-audit/cloud-audit.jsonl','audit/cloud-audit.jsonl','cloud-audit.jsonl']){const file=path.join(directory,relative),raw=await optional(file);if(!raw)continue;evidence.push({file,sha256:sha256(raw)});for(const line of String(raw).split(/\r?\n/).filter(Boolean)){const event=json(line);if(!['dispatch','settled','attempt_error'].includes(event.event))continue;auditEvents.push({event:event.event,runId:event.runId??runId,requestIdHash:event.requestIdHash,provider:event.provider,lens:event.lens,condition:event.condition,itemId:event.itemId,trial:event.trial,dispatched:event.dispatched});}}
 }
 const normalized=normalizeSavingsLedgerSnapshot({snapshot,carry,auditEvents}),runDescriptors=[...new Set(normalized.attempts.map(row=>row.runId))].sort().map(runId=>{
  const saved=plans.get(runId),plan=saved?.plan,records=plan?.dataset?.itemRecords,repeats=plan?.dataset?.repeatsPerItem,planned=Number.isSafeInteger(records)&&records>0&&Number.isSafeInteger(repeats)&&repeats>0?records*repeats:null,diagnostic=plan?.kind==='e2e-diagnostic10'||['smoke','diagnostic'].includes(plan?.mode)||/(?:diagnostic|smoke)/.test(runId);
  return{runId,directory:saved?.directory??(carry?.runId===runId?carry.directory:path.join(base,runId)),mode:diagnostic?'diagnostic':'live',...(planned!==null?{plannedByLens:{meta:planned,google:planned}}:{})};
 });
 const initialHash=snapshotHash(snapshot),uniqueEvidence=[...new Map(evidence.map(row=>[row.file,row])).values()];
 const verifyUnchanged=async()=>{need(snapshotHash(readSnapshot(ledgerFile))===initialHash,'SAVINGS_LEDGER_CHANGED');if(carry)need(snapshotHash(readSnapshot(carry.sourceLedgerFile,{scoped:false}))===carry.sourceLedgerHash,'SAVINGS_LEDGER_CARRY_SOURCE_CHANGED');for(const row of uniqueEvidence)need(sha256(await regular(row.file))===row.sha256,'SAVINGS_LEDGER_EVIDENCE_CHANGED');return true;};
 await verifyUnchanged();return{attempts:normalized.attempts,cellIdentities:normalized.cellIdentities,runDescriptors,evidence:uniqueEvidence,summary:normalized.summary,snapshotHash:initialHash,verifyUnchanged};
}
