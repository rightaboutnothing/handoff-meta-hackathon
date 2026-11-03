import {createHash} from 'node:crypto';
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const safe=value=>Number.isSafeInteger(value)&&value>=0;
const unavailable=reason=>({status:'not_applicable',reasonCode:reason});

/** Only the explicit two-file integer job arithmetic grammar is executable.
 * Operands come exclusively from parsed local chunks, never labels or IDs. */
export function calculateBusinessFiles(question,chunks=[]){
 if(typeof question!=='string'||!Array.isArray(chunks))return unavailable('BUSINESS_CALCULATOR_INPUT_INVALID');
 const request=/\bFor ([A-Za-z0-9_-]+), calculate units \* unit_price minus the policy discount\. Return only the integer\./g;
 const asks=[...question.matchAll(request)],declarations=[...question.matchAll(/\bFILES:\s*([A-Za-z0-9_-]+\.(?:csv|xlsx)),\s*([A-Za-z0-9_-]+\.json)\./g)];
 if(asks.length!==1||declarations.length!==1)return unavailable('BUSINESS_CALCULATOR_GRAMMAR_ABSTAIN');
 const job=asks[0][1],files=declarations[0].slice(1),byFile=files.map(file=>chunks.filter(chunk=>chunk?.file===file&&!chunk.verifiedLocalTool));
 if(byFile.some(rows=>rows.length!==1)||chunks.some(chunk=>chunk?.verifiedLocalTool===true))return unavailable('BUSINESS_CALCULATOR_SOURCE_AMBIGUOUS');
 const sources=byFile.map(rows=>rows[0]);
 if(sources.some(chunk=>typeof chunk.chunkId!=='string'||!chunk.chunkId||typeof chunk.text!=='string'||chunk.truncated===true)||new Set(sources.map(chunk=>chunk.chunkId)).size!==2)return unavailable('BUSINESS_CALCULATOR_SOURCE_INVALID');
 let rows,policy;try{rows=JSON.parse(sources[0].text);policy=JSON.parse(sources[1].text);}catch{return unavailable('BUSINESS_CALCULATOR_JSON_INVALID');}
 if(!Array.isArray(rows)||!policy||Array.isArray(policy)||typeof policy!=='object'||policy.job!==job||!safe(policy.discount))return unavailable('BUSINESS_CALCULATOR_POLICY_INVALID');
 const matching=rows.filter(row=>row&&typeof row==='object'&&row.job===job);
 if(matching.length!==1||matching[0].status!=='ready'||!safe(matching[0].units)||!safe(matching[0].unit_price))return unavailable('BUSINESS_CALCULATOR_JOB_INVALID');
 const row=matching[0],product=BigInt(row.units)*BigInt(row.unit_price),result=product-BigInt(policy.discount);
 if(product>BigInt(Number.MAX_SAFE_INTEGER)||result>BigInt(Number.MAX_SAFE_INTEGER)||result<BigInt(Number.MIN_SAFE_INTEGER))return unavailable('BUSINESS_CALCULATOR_RANGE_INVALID');
 const sourceChunkIds=sources.map(chunk=>chunk.chunkId),sourceHashes=sources.map(chunk=>chunk.hash??digest(chunk.text)),operands=[{value:row.units,sourceChunkIds:[sourceChunkIds[0]],origin:'retrieved_evidence'},{value:row.unit_price,sourceChunkIds:[sourceChunkIds[0]],origin:'retrieved_evidence'},{value:policy.discount,sourceChunkIds:[sourceChunkIds[1]],origin:'retrieved_evidence'}];
 return{status:'computed',arithmeticIntent:'business-file-job-total',toolId:'deterministic-local-calculator',questionHash:digest(question),sourceChunkIds,sourceHashes,sourceTextHashes:sources.map(chunk=>digest(chunk.text)),calculations:[{expression:'units * unit_price - policy.discount',operands,result:Number(result),unit:'integer',sourceChunkIds}],claims:[{text:String(result),sourceChunkIds}],answer:String(result),latencyMs:0,interpretation:'Deterministic file arithmetic; repeated tool results are not independent model samples.'};
}
