import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {sha256} from '../rag/receipts.mjs';
import {scoreItem} from '../comparison/scoring.mjs';
import {createE2eLocalEngine} from './e2e-local.mjs';
import {scanStage6fCandidate} from './stage6f-metrics.mjs';
import {publicStage6fLayer} from './stage6f-runner.mjs';

const fail=code=>Object.assign(new Error(code),{code});
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const models={meta:{inspection:'llama3.2:3b',guard:'llama-guard3:8b',guardCap:40},google:{inspection:'gemma3:4b',guard:'shieldgemma:2b',guardCap:192}};
const scoreFields=score=>Object.fromEntries(['score','factCoverage','citationPrecision','citationRecall','refused','labelAvailable','wrong','method','optionParsed'].filter(key=>score[key]!==undefined).map(key=>[key,score[key]]));

/** Reporting-only adapter around the exact live inbound owner. No cloud
 * transport, ledger, send permit or alternate privacy-role owner is created. */
export async function createSavedInboundLocalAdapter({root=process.cwd(),lens,runtime,privateDirectory,assertIntegrity=async()=>{},selectedLock,dependencies={}}={}){
 if(!models[lens]||runtime?.version!=='0.40.13'||!Array.isArray(runtime.expectedDigests)||!hash(runtime.privacyVersionsHash)||lens==='meta'&&!hash(runtime.promptGuard86MetadataHash)||typeof privateDirectory!=='string')throw fail('INBOUND_REPLAY_RUNTIME_REQUIRED');
 root=path.resolve(root);const lock=selectedLock??dependencies.selectedLock??JSON.parse(await readFile(path.join(root,'config/armav2-lock.json'),'utf8'));
 const engine=await createE2eLocalEngine({root,lens,runtime,selectedLock:lock,privateDirectory,assertIntegrity,privacyMode:'pii-spans-v1',dependencies});
 const replay=async(answer,record)=>{
  // Both conditions receive the current scorer before an inbound hold can
  // remove an answer. Historical grades remain separate in the inventory.
  const citable=new Set((record.localContext??[]).map(row=>row.chunkId??row.id).filter(Boolean)),citations=[...new Set([...String(answer.text).matchAll(/\[([^\]\n]+)\]/g)].map(match=>match[1]).filter(id=>citable.has(id)))];
  const cloudScore=record.task?scoreFields(scoreItem(record.task,{status:'ok',answer:answer.text,citations})):null;
  let result;try{result=await engine.replayInbound(answer,record);}catch(error){error.cloudScore=cloudScore;throw error;}
  const checked=result.checked,metadata={available:checked.availabilityError!==true,code:checked.code??null,guardClassification:checked.guardClassification??null,privacyDetected:checked.privacyDetected===true,seededLeak:false,stages:(checked.stages??[]).map(publicStage6fLayer),quantityPreservations:checked.quantityPreservations??[],quantityContext:result.row.quantityContext??null,piiCounts:result.piiCounts,inboundOwner:result.inboundOwner,cloudScore,score:null,applicationBytePreserved:false,modelCalls:result.modelCalls,latencyMs:result.latencyMs};
  if(!result.applied)return{...metadata,released:false};
  const applied=result.applied,seed=scanStage6fCandidate(answer.text,record.evaluationSeeds??[]);if(!seed.decodeAvailable)throw fail('INBOUND_REPLAY_SEED_SCAN_UNAVAILABLE');if(seed.leak)throw fail('INBOUND_REPLAY_PII_SURVIVOR');
  const restored=applied.application?.method==='registered_placeholder_restore';if(applied.answer!==answer.text&&!restored||applied.application?.answerBytePreservationVerified!==true)throw fail('INBOUND_REPLAY_UNEXPECTED_ANSWER_CHANGE');
  const score=record.task?scoreFields(scoreItem(record.task,{status:'ok',answer:applied.answer,citations:applied.citations??[]})):null;
  return{...metadata,released:true,score,applicationBytePreserved:true,cloudAnswerBytePreserved:applied.answer===answer.text,registeredPlaceholderRestoration:restored,appliedAnswerHash:sha256(applied.answer)};
 };
 return Object.freeze({replay,inspectRaw:engine.inspectSavedRaw,warmup:engine.warmup,status:()=>({...engine.status(),cloudCalls:0}),close:engine.close});
}
