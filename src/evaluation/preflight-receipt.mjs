import {mkdir,open,unlink} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

/** Filename dates always use Perth, independently of the host time zone. */
export function perthReceiptStamp(date=new Date()){
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Australia/Perth',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(date).map(part=>[part.type,part.value]));
 return `${parts.year}-${parts.month}-${parts.day}_${parts.hour}-${parts.minute}-${parts.second}-${String(date.getUTCMilliseconds()).padStart(3,'0')}_AWST`;
}

/** Never replace a previous receipt. An exclusive-name collision generates
 * another name; it does not rerun any preflight checks or model predictions. */
export async function writePreflightReceipt(directory,record,{date=new Date(),nonce=randomUUID}={}){
 await mkdir(directory,{recursive:true});
 const stamp=perthReceiptStamp(date),body=JSON.stringify(record,null,2)+'\n';
 for(let attempt=0;attempt<8;attempt++){
  const unique=nonce();if(typeof unique!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(unique))throw Object.assign(new Error('PREFLIGHT_RECEIPT_NONCE_INVALID'),{code:'PREFLIGHT_RECEIPT_NONCE_INVALID'});
  const file=path.join(directory,`stage9b-runtime-preflight-${stamp}-${unique}.json`);let handle;
  try{handle=await open(file,'wx');}
  catch(error){if(error.code==='EEXIST')continue;throw error;}
  try{await handle.writeFile(body);await handle.sync();await handle.close();return file;}
  catch(error){try{await handle.close();}catch{}await unlink(file).catch(()=>{});throw error;}
 }
 throw Object.assign(new Error('PREFLIGHT_RECEIPT_NAME_COLLISIONS'),{code:'PREFLIGHT_RECEIPT_NAME_COLLISIONS'});
}
