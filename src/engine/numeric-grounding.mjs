import {createHash} from 'node:crypto';
// Include digits attached to words/units/identifiers too: adding a letter must
// not let an invented numeric claim escape grounding. Vault tokens are opaque.
const tokens=text=>[...String(text).replace(/\[\[[^\]]+\]\]/g,'').replace(/\[[A-Z][A-Z_]*_\d+\]/g,'').matchAll(/[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[eE][-+]?\d+)?/gu)].map(m=>m[0]);
export function canonicalGroundedNumber(value){
 let text=String(value).replaceAll(',','').replace(/^\+/,'');if(!/^-?\d+(?:\.\d+)?(?:e[-+]?\d+)?$/i.test(text))return null;
 let negative=text.startsWith('-');if(negative)text=text.slice(1);let[mantissa,exponent='0']=text.toLowerCase().split('e'),[whole,fraction='']=mantissa.split('.');const shift=Number(exponent);if(!Number.isInteger(shift)||Math.abs(shift)>1000)return null;let digits=whole+fraction,point=whole.length+shift;if(point<=0){fraction='0'.repeat(-point)+digits;whole='0';}else if(point>=digits.length){whole=digits+'0'.repeat(point-digits.length);fraction='';}else{whole=digits.slice(0,point);fraction=digits.slice(point);}whole=whole.replace(/^0+(?=\d)/,'');fraction=fraction.replace(/0+$/,'');const normalized=whole+(fraction?'.'+fraction:'');return(negative&&normalized!=='0'?'-':'')+normalized;
}
function numericCells(tables){const values=new Set();for(const table of tables)for(const row of table.rows??[])for(const value of Object.values(row))if(typeof value==='number'||typeof value==='string')for(const token of tokens(value)){const n=canonicalGroundedNumber(token);if(n!==null)values.add(n);}return values;}
/** No invented operand arithmetic: explicit derivations must cite computed
 * numeric result cells. Fixed-point integer sums/products preserve large IDs. */
export function numericGroundingCheck(findings,{tables=[],derivations=[]}={}){
 const available=numericCells(tables),verifiedDerivations=[];let derivationFailure=false;
 for(const derivation of derivations){const refs=derivation?.inputs;if(!Array.isArray(refs)||refs.length<1||refs.length>100||!['sum','difference','product','ratio-percent','row-count'].includes(derivation.operation)){derivationFailure=true;continue;}
  const values=[];let valid=true;for(const ref of refs){const table=tables.find(t=>t.name===ref.table);if(!table){valid=false;break;}if(derivation.operation==='row-count'){values.push(BigInt(table.rows.length));continue;}const value=table.rows?.[ref.row]?.[ref.column],n=canonicalGroundedNumber(value);if(n===null||!/^[-]?\d+$/.test(n)){valid=false;break;}values.push(BigInt(n));}
  let result;if(valid){if(derivation.operation==='sum')result=values.reduce((a,b)=>a+b,0n).toString();if(derivation.operation==='difference'&&values.length===2)result=(values[0]-values[1]).toString();if(derivation.operation==='product')result=values.reduce((a,b)=>a*b,1n).toString();if(derivation.operation==='row-count'&&values.length===1)result=values[0].toString();if(derivation.operation==='ratio-percent'&&values.length===2&&values[1]!==0n&&values[0]*10000n%values[1]===0n){const n=values[0]*10000n/values[1],absolute=n<0n?-n:n;result=canonicalGroundedNumber((n<0n?'-':'')+(absolute/100n).toString()+'.'+(absolute%100n).toString().padStart(2,'0'));}}
  if(result===undefined||canonicalGroundedNumber(derivation.result)!==result){derivationFailure=true;continue;}available.add(result);verifiedDerivations.push({operation:derivation.operation,resultHash:createHash('sha256').update(result).digest('hex')});
 }
 const extracted=tokens(findings).map(canonicalGroundedNumber),unsupported=[...new Set(extracted.filter(n=>n===null||!available.has(n)))];
 return{passed:unsupported.length===0&&!derivationFailure,numberCount:extracted.length,unsupportedNumbers:unsupported,verifiedDerivations,derivationFailure,reasonCode:unsupported.length?'ENGINE_NUMERIC_GROUNDING_FAILED':derivationFailure?'ENGINE_NUMERIC_DERIVATION_INVALID':null};
}
