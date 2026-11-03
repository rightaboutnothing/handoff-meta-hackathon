/** Local generation grammars mirror the existing strict engine validators.
 * No model output is repaired by deleting fields or accepting partial JSON.
 * The independent validators, grounding and safety owners still decide release. */
import {assertEngineOutputContract} from './task-output-contract.mjs';
const fail=code=>Object.assign(Error(code),{code});
const need=(ok,code)=>{if(!ok)throw fail(code);};
const object=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
const identifier={type:'string',pattern:'^[a-z][a-z0-9_]{0,30}$'};
const text=maxLength=>({type:'string',maxLength});
const query=object({id:identifier,kind:{const:'query'},sql:{type:'string',minLength:1,maxLength:16000}});
const draftStep=object({id:identifier,kind:{const:'draft'},from:identifier});
const cell=object({table:text(100),row:{type:'integer',minimum:0},column:text(100)},['table']);
const derivation=object({operation:{enum:['sum','difference','product','ratio-percent','row-count']},inputs:{type:'array',minItems:1,maxItems:100,items:cell},result:{type:['string','number']}});

export function engineOperationSchema(operation,input={}){
 if(operation==='planning'){
  if(input.outputContract!==null&&input.outputContract!==undefined)assertEngineOutputContract(input.outputContract);
  const cohesive=input.outputContract?.kind==='SINGLE_GROUPED_RESULT_V1',maximum=cohesive?1:input.requiresDraftStep===true?5:6;
  return input.requiresDraftStep===true?structuredClone(object({steps:{type:'array',minItems:1,maxItems:maximum,items:query},draftFrom:identifier,needsStrategy:{type:'boolean'}})):structuredClone(object({steps:{type:'array',minItems:1,maxItems:maximum,items:cohesive?query:{oneOf:[query,draftStep]}},needsStrategy:{type:'boolean'}}));
 }
 if(operation==='repair-sql')return object({sql:{type:'string',minLength:1,maxLength:16000}});
 if(operation==='verifying')return object({correct:{type:'boolean'},confidence:{type:'number',minimum:0,maximum:1},reasonCode:{type:'string',pattern:'^[A-Z][A-Z0-9_]{0,60}$'}});
 need(operation==='writing-findings','ENGINE_MODEL_OPERATION_INVALID');
 const rows=input.requiredDraftRows??[];
 need(Array.isArray(rows)&&rows.length<=100&&rows.every(row=>row&&/^[a-z][a-z0-9_]{0,30}$/.test(row.sourceStep)&&Number.isSafeInteger(row.sourceRow)&&row.sourceRow>=0&&row.sourceRow<2000),'ENGINE_DRAFT_GENERATION_CONTRACT_INVALID');
 const sourceSteps=[...new Set(rows.map(row=>row.sourceStep))],sourceRows=[...new Set(rows.map(row=>row.sourceRow))];
 const constraints=input.draftConstraints??{maximumCharacters:4000,notSentRequired:false};
 need(Number.isSafeInteger(constraints.maximumCharacters)&&constraints.maximumCharacters>=1&&constraints.maximumCharacters<=4000&&typeof constraints.notSentRequired==='boolean'&&(!Object.hasOwn(constraints,'requiredDay')||['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'].includes(constraints.requiredDay))&&(!Object.hasOwn(constraints,'requestedQuantityCount')||constraints.requestedQuantityCount===3),'ENGINE_DRAFT_GENERATION_CONTRACT_INVALID');
 const draftText={type:'string',minLength:1,maxLength:constraints.maximumCharacters,...(constraints.notSentRequired?{pattern:'[\\s\\S]*[Nn][Oo][Tt] [Ss][Ee][Nn][Tt][\\s\\S]*'}:{})};
 const draft=object({sourceStep:rows.length?{enum:sourceSteps}:text(31),sourceRow:rows.length?{enum:sourceRows}:{type:'integer',minimum:0},text:draftText});
 return structuredClone(object({findings:rows.length?{const:''}:text(16000),drafts:{type:'array',minItems:rows.length,maxItems:rows.length,items:draft},derivations:{type:'array',maxItems:rows.length?0:100,items:derivation}}));
}
