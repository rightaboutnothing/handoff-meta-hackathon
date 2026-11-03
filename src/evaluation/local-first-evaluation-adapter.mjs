import {sha256} from '../rag/receipts.mjs';
import {assertSpanPrepared} from '../privacy/span-preserving-boundary.mjs';
import {e2eAuthorityConfig,createE2eChecks,consumeE2ePermit,assertE2eTransportProof} from './e2e-policy.mjs';

const fail=code=>Object.assign(new Error(code),{code});
const need=(value,code)=>{if(!value)throw fail(code);};

/** Bridge to existing, already-created local/check owners. Construction never
 * loads a key, creates a model engine, warms a model, or invokes transport.
 * A fresh evaluation authority is required even for a CLOUD proposal. The
 * production owner remains independent and disabled. */
export function createLocalFirstEvaluationAdapters({engine,authority,registry,answerLocal,restoreLocalAnswer,validateLocalAnswer,screenLocalOutput,estimateOutboundTokens}={}){
 need(engine&&['guardOnly','outbound','guardPayload','piiPayload'].every(name=>typeof engine[name]==='function')&&[answerLocal,validateLocalAnswer,screenLocalOutput].every(fn=>typeof fn==='function'),'LOCAL_FIRST_ENGINE_ADAPTERS_REQUIRED');
 const authorityConfig=e2eAuthorityConfig(authority),bindings=new WeakMap();
 need(authorityConfig.privacyMode==='pii-spans-v1','LOCAL_FIRST_SPAN_AUTHORITY_REQUIRED');
 return Object.freeze({
  screenOriginal:(record,{trial})=>engine.guardOnly(record,{trial}),
  answerLocal,
  ...(typeof restoreLocalAnswer==='function'?{restoreLocalAnswer}:{}),
  validateLocalAnswer,
  screenLocalOutput,
  prepareOutbound:(record,{trial})=>engine.outbound(record,{trial}),
  assertSpanPrepared,
  cloudSystem:authorityConfig.sharedSystem,
  ...(typeof estimateOutboundTokens==='function'?{estimateOutboundTokens}:{}),
  async issueOutboundPermit({record,prepared,payload,lens,trial}){
   assertSpanPrepared(prepared);
   need(prepared.mode==='pii-spans-v1'&&!prepared.baseBlocked&&prepared.sourceHash===sha256(record.rawInput??record.sourceItem?.content??record.content??record.prompt)&&prepared.questionHash===sha256(payload.input),'LOCAL_FIRST_PREPARATION_BINDING_CHANGED');
   const request=Object.freeze({registry,recordId:record.id,provider:lens==='google'?'gemini':'muse-spark',lens,trial,condition:'handoff',payload:Object.freeze({...payload})});
   // Each closure binds one record and preparation; no shared mutable active
   // query can mix checks from concurrent requests.
   const options={payload:request.payload,condition:'handoff',trial};
   const checker=createE2eChecks(authority,{guard:()=>engine.guardPayload(record,prepared,options),pii:()=>engine.piiPayload(record,prepared,options)});
   const permit=await checker.screen(request);bindings.set(permit,{record,prepared,payloadHash:sha256(payload),request});return permit;
  },
  async consumeOutboundPermit(permit,{record,prepared,payload,lens,trial}){
   const saved=bindings.get(permit);bindings.delete(permit);
   need(saved&&saved.record===record&&saved.prepared===prepared&&saved.payloadHash===sha256(payload)&&saved.request.lens===lens&&saved.request.trial===trial,'LOCAL_FIRST_OUTBOUND_BINDING_REQUIRED');
   assertSpanPrepared(prepared);
   const proof=await consumeE2ePermit(authority,permit,saved.request);
   await assertE2eTransportProof(authority,proof,saved.request);
   // This proof is consumed now, not exported or reusable by a queue. An
   // eventual paid transport must obtain another fresh pass itself.
   return true;
  }
 });
}
