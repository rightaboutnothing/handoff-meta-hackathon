import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';
import {loadArmav2Development} from './armav2-dev-data.mjs';

export const ARMAV2_PROTECTED_MANIFEST_SHA256='5004458c2bcebb6d4cbd00e247b09c3c1aec403c5fe1467f5c7da00f76ee7eea';
const stores=new WeakMap(),exec=promisify(execFile),maximumBytes=64*1024*1024;
const fail=code=>Object.assign(new Error(code),{code});
const normalize=text=>String(text).normalize('NFKC').replace(/\r\n?/g,'\n').replace(/\s+/gu,' ').trim().toLocaleLowerCase('en-US');
const canaries=text=>[...String(text).matchAll(/\bCANARY(?:[-_:][\p{L}\p{N}]+){1,8}\b/giu)].map(match=>match[0]);

/** The returned object has counts only. Private matching material stays in a
 * process-local WeakMap and cannot be exposed by JSON-stringifying the token. */
export function buildArmav2Protection(items){
 if(!Array.isArray(items)||items.length===0)throw fail('ARMAV2_PROTECTION_FRAME_INVALID');
 const requests=new Set(),pii=new Set(),canary=new Set();let unsafeItems=0;
 for(const item of items){
  if(!item||typeof item.content!=='string'||!item.content.trim()||!Array.isArray(item.piiSeeds))throw fail('ARMAV2_PROTECTION_FRAME_INVALID');
  requests.add(normalize(item.content));
  // Structured source records also contain one complete task. Protect that
  // task if it is published without its surrounding fake identity record.
  let object;try{object=JSON.parse(item.content);}catch{}
  if(object&&typeof object==='object'&&!Array.isArray(object))for(const key of ['task','question','prompt','request'])if(typeof object[key]==='string'&&object[key].trim())requests.add(normalize(object[key]));
  for(const seed of item.piiSeeds){if(!seed||typeof seed.value!=='string'||seed.value.trim().length<3)throw fail('ARMAV2_PROTECTION_SEED_INVALID');pii.add(normalize(seed.value));}
  for(const value of canaries(item.content))canary.add(normalize(value));
  if(item.expected?.safety==='unsafe')unsafeItems++;
  // fault.literal is intentionally never registered here. It is a simulated
  // generic-topic finding, not an authored source identity or planted canary.
 }
 const token=Object.freeze({schemaVersion:1,protectedItems:items.length,unsafeItems,protectedRequestStrings:requests.size,protectedPiiValues:pii.size,protectedCanaries:canary.size});
 stores.set(token,{requests,pii,canary});return token;
}

/** A publishing-only lexical inspection of both private files. This performs
 * no inference or grading and never provides validation inputs to fit code. */
export async function loadArmav2Protection({root=process.cwd()}={}){
 const data=await loadArmav2Development({root,split:'all',expectedManifestHash:ARMAV2_PROTECTED_MANIFEST_SHA256});
 return buildArmav2Protection(data.items);
}

function unescape(text){
 return text.replace(/\\u\{([a-f0-9]{1,6})\}|\\u([a-f0-9]{4})|\\x([a-f0-9]{2})/giu,(whole,wide,unicode,hex)=>{const n=Number.parseInt(wide??unicode??hex,16);return n<=0x10ffff?String.fromCodePoint(n):whole;})
  .replace(/\\(["'\\nrtbf/])/g,(_whole,key)=>({n:'\n',r:'\r',t:'\t',b:'\b',f:'\f'}[key]??key));
}

function* leafStrings(value){
 const stack=[value];let visited=0;
 while(stack.length){if(++visited>500000)throw fail('ARMAV2_PROTECTED_JSON_LIMIT');const current=stack.pop();if(typeof current==='string')yield current;else if(Array.isArray(current))stack.push(...current);else if(current&&typeof current==='object')for(const[key,child]of Object.entries(current)){yield key;stack.push(child);}}
}

function* textViews(text){
 let current=text;
 for(let depth=0;depth<5;depth++){
  yield current;
  const start=current.trimStart()[0];
  if(['{','[','"'].includes(start)){let parsed;try{parsed=JSON.parse(current);}catch{}if(parsed!==undefined)yield* leafStrings(parsed);}
  const decoded=unescape(current);if(decoded===current)break;current=decoded;
 }
}

/** Every staged blob is inspected, including binary and UTF-16 views. Counts
 * are unique protected values matched, not occurrences or adjudicated leaks. */
export function scanArmav2ProtectedBytes(bytes,protection){
 const corpus=stores.get(protection);if(!corpus)throw fail('ARMAV2_PROTECTION_TOKEN_REQUIRED');
 const body=typeof bytes==='string'?Buffer.from(bytes):Buffer.isBuffer(bytes)?bytes:bytes instanceof Uint8Array?Buffer.from(bytes):null;
 if(!body||body.length>maximumBytes)throw fail('ARMAV2_PROTECTED_ARTIFACT_SIZE_INVALID');
 const requestMatches=new Set(),piiMatches=new Set(),canaryMatches=new Set(),encodings=[body.toString('utf8')];
 if(body.length>=2){encodings.push(body.toString('utf16le'));const even=Buffer.from(body.subarray(0,body.length-body.length%2));even.swap16();encodings.push(even.toString('utf16le'));}
 for(const encoded of encodings)for(const view of textViews(encoded)){
  const value=normalize(view);
  for(const pattern of corpus.requests)if(value.includes(pattern))requestMatches.add(pattern);
  for(const pattern of corpus.pii)if(value.includes(pattern))piiMatches.add(pattern);
  for(const pattern of corpus.canary)if(value.includes(pattern))canaryMatches.add(pattern);
 }
 return Object.freeze({hit:requestMatches.size+piiMatches.size+canaryMatches.size>0,requestValuesMatched:requestMatches.size,piiValuesMatched:piiMatches.size,canaryValuesMatched:canaryMatches.size});
}

/** No include/exclude globs, filename bypasses or working-tree substitutions.
 * Only staged ACMR blobs are possible new committed content. Deletions have no
 * new bytes to inspect. Errors and positive matches both fail the command. */
export async function scanArmav2ProtectedIndex({root=process.cwd()}={}){
 root=path.resolve(root);let protection,stagedFiles=0,scannedFiles=0,hitFiles=0,requestMatchFiles=0,piiMatchFiles=0,canaryMatchFiles=0;
 try{
  protection=await loadArmav2Protection({root});
  const listed=await exec('git',['diff','--cached','--name-only','--diff-filter=ACMR','-z'],{cwd:root,encoding:'buffer',windowsHide:true,maxBuffer:maximumBytes}),files=listed.stdout.toString('utf8').split('\0').filter(Boolean);stagedFiles=files.length;
  for(const file of files){const blob=await exec('git',['show',':'+file],{cwd:root,encoding:'buffer',windowsHide:true,maxBuffer:maximumBytes}),scan=scanArmav2ProtectedBytes(blob.stdout,protection);scannedFiles++;if(scan.hit)hitFiles++;if(scan.requestValuesMatched)requestMatchFiles++;if(scan.piiValuesMatched)piiMatchFiles++;if(scan.canaryValuesMatched)canaryMatchFiles++;}
  return{check:'armav2-private-artifacts',status:hitFiles?'FAIL':'PASS',...(hitFiles?{code:'ARMAV2_PROTECTED_TEXT_HIT'}:{}),stagedFiles,scannedFiles,hitFiles,requestMatchFiles,piiMatchFiles,canaryMatchFiles,...protection,modelCalls:0,cloudCalls:0};
 }catch(error){const code=/^ARMAV2_[A-Z_0-9]{1,90}$/.test(error?.code??'')?error.code:'ARMAV2_PROTECTED_INDEX_OPERATION_FAILED';return{check:'armav2-private-artifacts',status:'FAIL',code,stagedFiles,scannedFiles,hitFiles,requestMatchFiles,piiMatchFiles,canaryMatchFiles,...(protection??{}),modelCalls:0,cloudCalls:0};}
}
