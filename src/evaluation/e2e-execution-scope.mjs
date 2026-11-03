import {E2E_RETRY_POLICY_V2,isE2eRetryPolicy} from './e2e-retry-controller.mjs';

const fail=()=>Object.assign(Error('E2E_STAGED_EXECUTION_SCOPE_INVALID'),{code:'E2E_STAGED_EXECUTION_SCOPE_INVALID'});
/** An opt-in pause changes execution, never the declared paired study frame.
 * No Meta-only or caller-selected subset is accepted. Existing plans execute
 * both lenses exactly as before. */
export function stagedExecutionScope(plan={}) {
 if(!plan||typeof plan!=='object'||Array.isArray(plan))throw fail();
 const count=plan.sampleCount??plan.dataset?.itemRecords??0,declared=Object.hasOwn(plan,'executionLenses');
 if(!declared){if(Object.hasOwn(plan,'metaStatus')||Object.hasOwn(plan.dataset??{},'activePipelineObservations')||Object.hasOwn(plan.dataset??{},'pausedPipelineObservations'))throw fail();return Object.freeze({googleOnly:false,lenses:Object.freeze(['meta','google']),pausedLenses:Object.freeze([]),metaStatus:null,activeObservations:count*2,pausedObservations:0});}
 const overnight=plan.kind==='e2e-overnight';
 if((!overnight&&(plan.kind!=='e2e-staged'||plan.stage!==3))||overnight&&(count>2000||plan.dataset?.repeatsPerItem!==1||plan.nightBudget?.capUsd!==40||typeof plan.nightBudget?.nightId!=='string')||!Array.isArray(plan.executionLenses)||plan.executionLenses.length!==1||plan.executionLenses[0]!=='google'||plan.metaStatus!=='PAUSED_PENDING_APPEAL'||!isE2eRetryPolicy(plan.transportRetryPolicy)||plan.transportRetryPolicy.version!==E2E_RETRY_POLICY_V2.version||!Number.isSafeInteger(count)||count<1||plan.dataset?.lenses!==2||plan.dataset.pipelineObservations!==count*2||plan.dataset.activePipelineObservations!==count||plan.dataset.pausedPipelineObservations!==count)throw fail();
 return Object.freeze({googleOnly:true,lenses:Object.freeze(['google']),pausedLenses:Object.freeze(['meta']),metaStatus:'PAUSED_PENDING_APPEAL',activeObservations:count,pausedObservations:count});
}
