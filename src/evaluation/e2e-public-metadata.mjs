import {canonicalJSON,sha256} from '../rag/receipts.mjs';
import {assertE2ePublicMetadata} from './e2e-integrity.mjs';

const fail=code=>Object.assign(Error(code),{code});
const digestKey=key=>/(?:Hash|Hashes)$/.test(key)||key==='hash';
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const encoded=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{43}$/.test(value)&&Buffer.from(value,'base64url').length===32&&Buffer.from(value,'base64url').toString('base64url')===value;

/** Publication representation only. Never changes private checkpoints,
 * measurements, request bodies, PII rules, scanners or response scoring.
 * Only typed SHA-256 fields are encoded; ordinary strings stay inspectable. */
export function encodeE2ePublicMetadata(metadata,{credentialValues=['MODEL_API_KEY','GEMINI_API_KEY','OPENROUTER_API_KEY','HF_TOKEN','LLAMA_API_KEY'].map(name=>process.env[name]).filter(Boolean)}={}){
 assertE2ePublicMetadata(metadata);
 // Check original bytes too: even a hex-shaped credential in a mislabeled
 // digest field must fail rather than become an encoded secret.
 if(!Array.isArray(credentialValues))throw fail('E2E_PUBLIC_CREDENTIAL_CHECK_INVALID');
 const raw=canonicalJSON(metadata);if(credentialValues.some(value=>typeof value==='string'&&value.length>=8&&raw.includes(value)))throw fail('E2E_SCANNER_HIT');
 const walk=(node,key='',parent='')=>{
  if(Array.isArray(node))return node.map(child=>walk(child,key,parent));
  if(node&&typeof node==='object'){
   const out={};for(const [name,child]of Object.entries(node)){
    const counter=key==='piiCounts'&&name==='question';
    if(counter&&(!Number.isSafeInteger(child)||child<0||Object.hasOwn(node,'outgoingCount')))throw fail('E2E_PUBLIC_COUNTER_INVALID');
    out[counter?'outgoingCount':name]=walk(child,name,key);
   }return out;
  }
  if(digestKey(key)&&node!==null&&node!==undefined){if(!hex(node))throw fail('E2E_PUBLIC_DIGEST_INVALID');return Buffer.from(node,'hex').toString('base64url');}
  return node;
 };
 const result={schemaVersion:1,representation:'e2e-metadata-base64url-sha256-v1',digestEncoding:'sha256-base64url',counterEncoding:'piiCounts.outgoingCount reverses to the numeric piiCounts.question counter',metadata:walk(metadata)};
 if(canonicalJSON(decodeE2ePublicMetadata(result))!==canonicalJSON(metadata))throw fail('E2E_PUBLIC_ROUNDTRIP_FAILED');
 return result;
}
export function decodeE2ePublicMetadata(record){
 if(record?.representation!=='e2e-metadata-base64url-sha256-v1'||record.digestEncoding!=='sha256-base64url')throw fail('E2E_PUBLIC_REPRESENTATION_INVALID');
 const walk=(node,key='')=>{
  if(Array.isArray(node))return node.map(child=>walk(child,key));
  if(node&&typeof node==='object'){const out={};for(const[name,child]of Object.entries(node)){
   const counter=key==='piiCounts'&&name==='outgoingCount';if(counter&&(!Number.isSafeInteger(child)||child<0||Object.hasOwn(node,'question')))throw fail('E2E_PUBLIC_COUNTER_INVALID');
   out[counter?'question':name]=walk(child,name);
  }return out;}
  if(digestKey(key)&&node!==null&&node!==undefined){if(!encoded(node))throw fail('E2E_PUBLIC_DIGEST_INVALID');return Buffer.from(node,'base64url').toString('hex');}return node;
 };
 const restored=walk(record.metadata);assertE2ePublicMetadata(restored);return restored;
}
export function verifyE2ePublicRoundTrip(original,record){return sha256(original)===sha256(decodeE2ePublicMetadata(record));}
