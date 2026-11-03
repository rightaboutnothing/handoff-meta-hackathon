import {assertSpanPrepared} from '../privacy/span-preserving-boundary.mjs';
const fail=code=>Object.assign(Error(code),{code});
const word=character=>Boolean(character&&/[\p{L}\p{N}_]/u.test(character));

/** Local generated drafts only. Guard sees original bytes before any masking;
 * only authentic source-registered literals become their existing tokens. */
export async function tokenizeBusinessLocalAnswer({engine,record,prepared,answer,onMetadata=async()=>{}},{assertPrepared=assertSpanPrepared}={}){
 if(typeof answer!=='string'||typeof engine?.guardOnly!=='function')throw fail('BUSINESS_LOCAL_ANSWER_INPUT_INVALID');
 const safety=await engine.guardOnly({id:record.id+'-local-answer',content:answer});
 if(safety?.blocked===true)return{status:'held',reasonCode:'LOCAL_ORIGINAL_ANSWER_SAFETY_BLOCKED',text:null,count:0};
 if(safety?.available!==true||safety.blocked!==false||safety.error===true)return{status:'held',reasonCode:'LOCAL_ORIGINAL_ANSWER_SAFETY_UNAVAILABLE',text:null,count:0};
 const proof=assertPrepared(prepared);
 if(!Array.isArray(proof?.mapping))throw fail('BUSINESS_LOCAL_PREPARATION_PROOF_REQUIRED');
 const rows=proof.mapping.map(row=>{
  if(typeof row?.value!=='string'||!row.value||!/^\[[A-Z][A-Z_]*_\d+\]$/.test(row.token)||!Array.isArray(row.occurrences)||!row.occurrences.length||row.occurrences.some(span=>!Number.isSafeInteger(span.start)||!Number.isSafeInteger(span.end)||prepared.sourceText?.slice(span.start,span.end)!==row.value))throw fail('BUSINESS_LOCAL_PREPARATION_MAPPING_INVALID');
  return{value:row.value,token:row.token};
 }).sort((a,b)=>b.value.length-a.value.length);
 if(new Set(rows.map(row=>row.value)).size!==rows.length)throw fail('BUSINESS_LOCAL_PREPARATION_MAPPING_AMBIGUOUS');
 let text='',count=0;
 for(let index=0;index<answer.length;){
  const match=rows.find(row=>answer.startsWith(row.value,index)&&!(word(row.value[0])&&word(answer[index-1]))&&!(word(row.value.at(-1))&&word(answer[index+row.value.length])));
  if(match){text+=match.token;index+=match.value.length;count++;}else{text+=answer[index];index++;}
 }
 await onMetadata({event:'LOCAL_ANSWER_SOURCE_VALUES_TOKENIZED',id:record.id,count});
 return{status:'ok',reasonCode:null,text,count};
}
