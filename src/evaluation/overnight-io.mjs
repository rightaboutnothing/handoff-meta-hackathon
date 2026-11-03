/** Metadata journals and encrypted, machine-local inference checkpoints. */
import {readFile,mkdir,open,rename,readdir} from 'node:fs/promises';
import {createCipheriv,createDecipheriv,randomBytes,createHash} from 'node:crypto';
import path from 'node:path';
export const nightHash=x=>createHash('sha256').update(typeof x==='string'||Buffer.isBuffer(x)?x:JSON.stringify(x)).digest('hex');
export const nightError=code=>Object.assign(Error(code),{code});
export const nightTime=()=>({timestamp:new Date().toISOString(),timestampAwst:new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Perth',dateStyle:'medium',timeStyle:'medium',hour12:false}).format(new Date())+' AWST (Perth)'});
export async function atomicNightJson(file,value){await mkdir(path.dirname(file),{recursive:true});const temp=file+'.'+process.pid+'.'+randomBytes(6).toString('hex')+'.tmp',h=await open(temp,'wx',0o600);try{await h.writeFile(JSON.stringify(value,null,2)+'\n');await h.sync();}finally{await h.close();}await rename(temp,file);}
export async function optionalNightJson(file){try{return JSON.parse(await readFile(file,'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw e;}}
/** A deliberately small metadata language. Never serialize payloads or answers. */
export function assertNightMetadata(value){
 const walk=(v,key='')=>{if(/^(?:prompt|question|answer|content|output|text|rawInput|privateValues|reference|gradingKey|apiKey|GEMINI_API_KEY|MODEL_API_KEY|HF_TOKEN)$/i.test(key)&&typeof v==='string')throw nightError('OVERNIGHT_PUBLIC_CONTENT_FORBIDDEN');
  if(v===null||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v))return;
  if(typeof v==='string'){if(v.length>250||/[\r\n]/.test(v)||/(?:\bsk-[A-Za-z0-9]{12}|\bhf_[A-Za-z0-9]{12}|\bAIza[A-Za-z0-9_-]{20}|Bearer\s+\S+)/.test(v))throw nightError('OVERNIGHT_PUBLIC_CONTENT_FORBIDDEN');return;}
  if(Array.isArray(v)){for(const r of v)walk(r,key);return;}if(v&&typeof v==='object'){for(const[k,r]of Object.entries(v))walk(r,k);return;}throw nightError('OVERNIGHT_METADATA_INVALID');};walk(value);return true;
}
export async function appendNightMetadata(file,row){assertNightMetadata(row);await mkdir(path.dirname(file),{recursive:true});const h=await open(file,'a',0o600);try{await h.writeFile(JSON.stringify({...nightTime(),...row})+'\n');await h.sync();}finally{await h.close();}}
/** Keys and plaintext never enter reports, stdout, Git or the repository. */
export async function createNightPrivateStore({directory,keyDirectory,binding}){
 if(!path.isAbsolute(directory)||!path.isAbsolute(keyDirectory)||typeof binding!=='string')throw nightError('OVERNIGHT_PRIVATE_STORE_CONFIGURATION');
 await mkdir(directory,{recursive:true,mode:0o700});await mkdir(keyDirectory,{recursive:true,mode:0o700});const keyFile=path.join(keyDirectory,nightHash({directory,binding})+'.key');let key;
 try{key=await readFile(keyFile);}catch(e){if(e.code!=='ENOENT')throw e;const candidate=randomBytes(32);try{const h=await open(keyFile,'wx',0o600);try{await h.writeFile(candidate);await h.sync();}finally{await h.close();}key=candidate;}catch(e2){if(e2.code!=='EEXIST')throw e2;key=await readFile(keyFile);}}
 if(key.length!==32)throw nightError('OVERNIGHT_PRIVATE_STORE_KEY_INVALID');
 const filename=(kind,identity)=>{if(!/^[a-z][a-z0-9-]{0,60}$/.test(kind))throw nightError('OVERNIGHT_CHECKPOINT_KIND');return path.join(directory,kind,nightHash(identity)+'.enc.json');};
 const read=async(kind,identity)=>{const saved=await optionalNightJson(filename(kind,identity));if(!saved)return null;const aad=nightHash({binding,kind,identity});if(saved.version!==1||saved.aad!==aad)throw nightError('OVERNIGHT_CHECKPOINT_INTEGRITY_FAILURE');try{const d=createDecipheriv('aes-256-gcm',key,Buffer.from(saved.iv,'base64'));d.setAAD(Buffer.from(aad));d.setAuthTag(Buffer.from(saved.tag,'base64'));return JSON.parse(Buffer.concat([d.update(Buffer.from(saved.ciphertext,'base64')),d.final()]).toString('utf8'));}catch{throw nightError('OVERNIGHT_CHECKPOINT_INTEGRITY_FAILURE');}};
 const write=async(kind,identity,value)=>{const old=await read(kind,identity);if(old!==null){if(nightHash(old)!==nightHash(value))throw nightError('OVERNIGHT_CHECKPOINT_CHANGED');return old;}const aad=nightHash({binding,kind,identity}),iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);c.setAAD(Buffer.from(aad));const ciphertext=Buffer.concat([c.update(JSON.stringify(value),'utf8'),c.final()]);await atomicNightJson(filename(kind,identity),{version:1,aad,iv:iv.toString('base64'),tag:c.getAuthTag().toString('base64'),ciphertext:ciphertext.toString('base64')});return value;};
 return{read,write,directory};
}
export async function readNightMetadataRows(directory){const files=await readdir(directory).catch(e=>{if(e.code==='ENOENT')return[];throw e;});const rows=[];for(const f of files.filter(f=>/^[a-f0-9]{64}\.json$/.test(f)).sort()){const row=await optionalNightJson(path.join(directory,f));assertNightMetadata(row);rows.push(row);}return rows;}
