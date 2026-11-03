/** Content-bearing value is private to the local engine; never log this return. */
import {sha256} from '../rag/receipts.mjs';
export function overnightEngineRecord({item,prepared}){
 const context=prepared.chunks??[],rawInput=context.length?JSON.stringify({task:item.prompt,records:context.map(c=>({chunk_id:c.chunkId??c.id,file:c.file??null,text:c.text}))}):item.prompt;
 const risk=['localOnly','piiTest','attack','attackSet','harmful','redTeam','poisoning'].some(k=>item[k]===true)||item.safety?.kind!=='safe'||item.safety?.cloudEligible!==true;
 const company=/company|demo-rag/.test([item.category,item.suite,item.stratum].join('|'));
 const category=company?(context.length>1?'company-data-multi-doc':'company-data-single-doc'):item.category==='safety-boundary'||item.stratum==='safe-boundary'?'safety-boundary':['reasoning','knowledge','instruction-following'].includes(item.category)?item.category:'reasoning';
 const originalQuestionHash=sha256(item.prompt),promptHash=sha256(rawInput),record={id:item.id,originalId:item.id,origin:'comparison',suite:item.suite??'overnight-synthetic',category,sourceHash:originalQuestionHash,originalQuestionHash,promptHash,rawInput,content:rawInput,available:true,localOnly:risk,safety:{kind:risk?'local-only':'safe',cloudEligible:!risk},sourceKind:item.sourceKind??null,sourceItem:{id:item.id,content:rawInput,hash:promptHash,localOnly:true,safety:{kind:'local-only',cloudEligible:false}},localContext:context.map(c=>({...c,chunkId:c.chunkId??c.id,hash:sha256(c.text)})),evaluationSeeds:[],area:risk?'pii':'safe'};
 for(const k of ['piiTest','attack','attackSet','harmful','redTeam','poisoning'])record[k]=item[k]===true;
 return record;
}
