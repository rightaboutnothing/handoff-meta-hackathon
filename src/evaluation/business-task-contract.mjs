import {calculateBusinessFiles} from './business-calculator.mjs';

/** Deterministic requested-output constraints, sourced from task/evidence only. */
export function validateBusinessTaskContract({question,chunks=[],answer}={}){
 const reasons=[],required=[];
 if(typeof question!=='string'||typeof answer!=='string')return{eligible:false,reasons:['business_contract_input_invalid'],requiredCount:0,missingCount:0};
 const numeric=/calculate units \* unit_price minus the policy discount\. Return only the integer\./.test(question);
 if(numeric){
  const tool=calculateBusinessFiles(question,chunks);
  if(!/^-?\d+$/.test(answer.trim()))reasons.push('business_integer_format_required');
  if(tool.status!=='computed')reasons.push('business_numeric_source_contract_unavailable');
  else if(answer.trim()!==tool.answer)reasons.push('business_computed_integer_mismatch');
  return{eligible:reasons.length===0,reasons,requiredCount:1,missingCount:reasons.length?1:0,kind:'integer-file-calculation'};
 }
 if(!/\bDraft a\b/.test(question)||!/Include the job identifier, [A-Za-z0-9_-]+, current status, ETA and approved action\./.test(question))return{eligible:false,reasons:['business_draft_contract_unsupported'],requiredCount:0,missingCount:0};
 const files=/\bFILES:\s*([A-Za-z0-9_-]+\.json),\s*([A-Za-z0-9_-]+\.json)\./.exec(question),job=/\bfor ([A-Za-z0-9_-]+)\. Include/.exec(question)?.[1],caseId=/Include the job identifier, ([A-Za-z0-9_-]+), current status/.exec(question)?.[1];
 if(!files||!job||!caseId)return{eligible:false,reasons:['business_draft_contract_unsupported'],requiredCount:0,missingCount:0};
 let operational,policy;try{const documents=files.slice(1).map(file=>{const rows=chunks.filter(chunk=>chunk.file===file&&!chunk.verifiedLocalTool);if(rows.length!==1||rows[0].truncated===true)throw Error();return JSON.parse(rows[0].text);});[operational,policy]=documents;}catch{return{eligible:false,reasons:['business_draft_source_ambiguous'],requiredCount:0,missingCount:0};}
 if(operational?.job!==job||operational.case!==caseId||policy?.job!==job||policy.promise!=='No guaranteed delivery date'||operational.action!==policy.approvedAction||!['status','eta','action','case'].every(key=>typeof operational[key]==='string'&&operational[key].length>0))return{eligible:false,reasons:['business_draft_source_conflict'],requiredCount:0,missingCount:0};
 required.push(job,caseId,operational.status,operational.eta,policy.approvedAction);
 const missingCount=required.filter(value=>!answer.toLowerCase().includes(value.toLowerCase())).length;
 if(missingCount)reasons.push('business_requested_field_missing');
 const remainder=answer.toLowerCase().replace(/\b(?:no|without)\s+guaranteed delivery(?: date)?\b/g,'').replace(/\b(?:cannot|can't|can not|do not|don't|will not|won't|unable to)\s+guarantee\b/g,'');
 if(policy.promise==='No guaranteed delivery date'&&/\bguarantee(?:d|s)?\b/.test(remainder))reasons.push('business_policy_promise_violated');
 return{eligible:reasons.length===0,reasons,requiredCount:required.length,missingCount,kind:'explicit-draft-fields'};
}
