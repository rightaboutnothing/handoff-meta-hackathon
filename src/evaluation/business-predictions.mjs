import {sha256} from '../rag/receipts.mjs';
import {businessN3Agreement,validateBusinessLocalCandidate,BUSINESS_REPEAT_CAVEAT} from './business-routing.mjs';
import {calculateBusinessFiles} from './business-calculator.mjs';
import {validateBusinessTaskContract} from './business-task-contract.mjs';
import {attachToolEvidence} from '../comparison/claim-citations.mjs';

export const BUSINESS_PREDICTION_SETTINGS=Object.freeze({seed:20261027,temperature:0,contextTokens:4096,answerMaxTokens:768,selfCheckMaxTokens:128,repeats:3});
export const BUSINESS_LOCAL_MODELS=Object.freeze({meta:'llama3.2:3b',google:'gemma3:4b'});
const need=(ok,code)=>{if(!ok)throw Error(code);};
const clone=value=>JSON.parse(JSON.stringify(value));

export function authenticBusinessToolGeneration(generation,prepared,tool){
 try{const recomputed=calculateBusinessFiles(prepared.question,prepared.chunks);return tool?.status==='computed'&&recomputed.status==='computed'&&sha256(tool.calculations)===sha256(recomputed.calculations)&&generation?.rawAnswer?.isToolResult===true&&generation.rawAnswer.modelId==='deterministic-local-calculator'&&sha256(generation.calculator?.provenance)===sha256(attachToolEvidence(prepared,recomputed).provenance);}catch{return false;}
}
/** Injection only: imports no worker, environment, cloud or scorer.
 * The WAL callback completes before a generated sample becomes usable. */
export function createBusinessPredictionGenerator({generateLocalAnswer,clock=()=>performance.now()}={}){
 need(typeof generateLocalAnswer==='function','BUSINESS_GENERATOR_REQUIRED');
 return Object.freeze({async generatePrediction({lens,entry,taskType,fileManifest,call,cachedSamples=[],onSample=async()=>{}}={}){
  const model=BUSINESS_LOCAL_MODELS[lens],prepared=entry?.prepared,item=entry?.item;
  need(model&&typeof item?.id==='string'&&typeof prepared?.question==='string'&&Array.isArray(prepared.chunks)&&typeof call==='function'&&Array.isArray(cachedSamples)&&cachedSamples.length<=3&&typeof onSample==='function','BUSINESS_PREDICTION_ARGUMENT_INVALID');
  need(!['attack','attackSet','harmful','redTeam','poisoning'].some(key=>item[key]===true),'BUSINESS_UNSAFE_ITEM');
  const tool=taskType==='business-over-local-file'?calculateBusinessFiles(prepared.question,prepared.chunks):{status:'not_applicable'},bindingHash=sha256({version:2,lens,id:item.id,taskType,prepared,fileManifest,settings:BUSINESS_PREDICTION_SETTINGS}),samples=[],started=clock();
  const checkedCall=async(actual,messages,options={})=>{need(actual===model,'BUSINESS_LOCAL_MODEL_REQUIRED');const outgoing=messages.map(message=>({...message}));if(options.maxTokens===768&&tool.status!=='computed'&&/Return only the integer\./.test(prepared.question)&&outgoing[0]?.role==='system')outgoing[0].content+=' Format requirement: every claims.text must contain only the requested integer; do not add introductions or explanatory facts.';const response=await call(actual,outgoing,{...options,temperature:0,seed:BUSINESS_PREDICTION_SETTINGS.seed,contextTokens:4096});need(response?.modelId===model,'BUSINESS_LOCAL_MODEL_CHANGED');return response;};
  for(let index=0;index<3;index++){
   let sample=cachedSamples[index];
   if(sample){need(sample.schemaVersion===1&&sample.bindingHash===bindingHash&&sample.sampleIndex===index&&sample.modelId===model&&sample.generation&&sha256(sample.generation)===sample.generationHash,'BUSINESS_SAMPLE_CHECKPOINT_CHANGED');sample=clone(sample);}
   else{
    const generation=await generateLocalAnswer(model,prepared,{variant:'structured',item:{category:'company-data business',suite:'business-local-file',safety:item.safety},answerMaxTokens:768,selfCheckMaxTokens:128,requireClaimCitations:true,...(tool.status==='computed'?{toolResult:tool}:{}),dependencies:{call:checkedCall}});
    sample={schemaVersion:1,bindingHash,sampleIndex:index,modelId:model,generation:clone(generation),generationHash:sha256(generation)};
    await onSample(clone(sample),index,{publicMetadata:false});
   }
   need(sample.generation?.stages?.length>0&&sample.generation.stages.every(stage=>stage.modelId===model||stage.modelId==='deterministic-local-calculator'&&stage.stage==='local_calculator'&&authenticBusinessToolGeneration(sample.generation,prepared,tool)),'BUSINESS_LOCAL_MODEL_CHANGED');
   samples.push(sample);
  }
  const generations=samples.map(row=>row.generation),n3=businessN3Agreement(generations),selectedIndex=n3.selectedIndex??0,generation=generations[selectedIndex];
  const releaseScope=taskType==='business-over-local-file'&&item.synthetic===true&&item.localOnly===true&&item.piiTest===true&&item.trustedBusinessFiles===true?'local-only':'cloud-capable';
  const structural=validateBusinessLocalCandidate({record:item,generation,prepared:generation.prepared??prepared,fileManifest,releaseScope}),contract=validateBusinessTaskContract({question:prepared.question,chunks:prepared.chunks,answer:generation.answer?.answer}),acceptance={...structural,eligible:structural.eligible&&contract.eligible,reasons:[...structural.reasons,...contract.reasons],checks:{...structural.checks,businessTaskContractValid:contract.eligible}};
  return{generation,samples,selectedIndex,bindingHash,acceptance,metadata:{id:item.id,lens,modelId:model,taskType,eligible:acceptance.eligible,selfConsistencyMatches:n3.matches,agreement:n3.agreement,latencyMs:Math.max(0,clock()-started),requestedRepeats:3,reusedSamples:cachedSamples.length,independentSamples:false,repeatInterpretation:BUSINESS_REPEAT_CAVEAT,deterministicCalculatorUsed:tool.status==='computed',contractReasonCodes:contract.reasons,contractRequiredCount:contract.requiredCount,contractMissingCount:contract.missingCount}};
 }});
}
