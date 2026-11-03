/** Authenticated loopback API. Production/cloud dispatch is never exposed. */
import http from 'node:http';
import {randomBytes,timingSafeEqual,randomUUID} from 'node:crypto';
import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import path from 'node:path';

const allowedStages=new Set(['queued','screening','tokenizing','planning','running_code','retrying','checking_results','writing_findings','verifying','escalation_proposed','complete','blocked']);
const fail=code=>Object.assign(Error(code),{code});
const safeCode=error=>/^[A-Z][A-Z0-9_]{0,80}$/.test(error?.code??'')?error.code:'ENGINE_TASK_FAILED';
function authenticated(header,token){
 if(typeof header!=='string'||!header.startsWith('Bearer '))return false;
 const actual=Buffer.from(header.slice(7)),expected=Buffer.from(token);
 return actual.length===expected.length&&timingSafeEqual(actual,expected);
}
async function bodyOf(req){
 const chunks=[];let size=0;
 for await(const chunk of req){size+=chunk.length;if(size>1024*1024)throw fail('ENGINE_REQUEST_TOO_LARGE');chunks.push(chunk);}
 let body;try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw fail('ENGINE_JSON_REQUIRED');}
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(key=>!['question','files','strategy','stream','requestId'].includes(key)))throw fail('ENGINE_REQUEST_SHAPE');
 if(typeof body.question!=='string'||!body.question.trim()||body.question.length>16384)throw fail('ENGINE_QUESTION_REQUIRED');
 if(body.files!==undefined&&(!Array.isArray(body.files)||body.files.length>20||body.files.some(file=>typeof file!=='string'||!path.isAbsolute(file)||file.includes('\0'))))throw fail('ENGINE_SELECTED_FILES_INVALID');
 if(body.strategy!==undefined&&typeof body.strategy!=='boolean'||body.stream!==undefined&&typeof body.stream!=='boolean')throw fail('ENGINE_REQUEST_SHAPE');
 if(body.requestId!==undefined&&(typeof body.requestId!=='string'||!/^[A-Za-z0-9_.:-]{1,100}$/.test(body.requestId)))throw fail('ENGINE_REQUEST_ID_INVALID');
 return body;
}
export function createEngineHandler({engine,token,allowOrigins=['http://127.0.0.1:4174','http://127.0.0.1:4173','https://handoff.local'],port}={}){
 if(!engine||typeof token!=='string'||token.length<24)throw fail('ENGINE_SERVICE_CONFIGURATION');
 const origins=new Set(allowOrigins),requests=new Map();
 return async(req,res)=>{
  const json=(status,value)=>{res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});res.end(JSON.stringify(value));};
  try{
   const host=String(req.headers.host??'');
   if(!/^127\.0\.0\.1:\d+$/.test(host)||port!==undefined&&host!==`127.0.0.1:${port}`)return json(403,{code:'ENGINE_HOST_DENIED'});
   const origin=req.headers.origin;if(origin!==undefined&&!origins.has(origin))return json(403,{code:'ENGINE_ORIGIN_DENIED'});
   if(origin){res.setHeader('access-control-allow-origin',origin);res.setHeader('vary','Origin');}
   if(req.method==='OPTIONS'){
    if(!origin||!['POST','GET'].includes(req.headers['access-control-request-method']))return json(403,{code:'ENGINE_PREFLIGHT_DENIED'});
    res.writeHead(204,{'access-control-allow-methods':'GET, POST','access-control-allow-headers':'authorization, content-type','access-control-max-age':'300'});return res.end();
   }
   if(!authenticated(req.headers.authorization,token))return json(401,{code:'ENGINE_AUTH_REQUIRED'});
   const endpoint=req.url;if(!['/ask','/analyze','/health','/history','/savings'].includes(endpoint))return json(404,{code:'ENGINE_ENDPOINT_UNKNOWN'});
   if(req.method==='GET'){
    if(endpoint==='/health')return json(200,{service:'Handoff local engine',status:'ready',...await engine.health?.(),dispatchEnabled:false,productionDispatchEnabled:false,metaApiEnabled:false});
    if(endpoint==='/history')return json(200,{items:await engine.history()});
    if(endpoint==='/savings')return json(200,await engine.savings());
    return json(405,{code:'ENGINE_METHOD_DENIED'});
   }
   if(req.method!=='POST'||!['/ask','/analyze'].includes(endpoint))return json(405,{code:'ENGINE_METHOD_DENIED'});
   if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']??''))return json(415,{code:'ENGINE_JSON_REQUIRED'});
   const body=await bodyOf(req),requestId=body.requestId??randomUUID();
   if(endpoint==='/analyze'&&!body.files?.length)throw fail('ENGINE_SELECTED_FILES_REQUIRED');
   const fingerprint=JSON.stringify([endpoint,body.question,body.files??[],body.strategy??false]);
   let slot=requests.get(requestId);
   if(slot&&slot.fingerprint!==fingerprint)return json(409,{code:'ENGINE_REQUEST_ID_REUSED'});
   // A completed request must re-enter the private owner, which binds cache
   // identity to selected file bytes. Path-only HTTP memoization is unsafe.
   if(slot?.done){requests.delete(requestId);slot=null;}
   const streaming=body.stream===true;let finished=false;
   const progress=value=>{const stage=value?.stage;if(streaming&&!finished&&allowedStages.has(stage))res.write(`event: progress\ndata: ${JSON.stringify({stage,...(Number.isSafeInteger(value.attempt)?{attempt:value.attempt}:{}),requestId})}\n\n`);};
   if(streaming){res.writeHead(200,{'content-type':'text/event-stream; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','connection':'keep-alive'});res.write(': Handoff local progress\n\n');}
   if(!slot){
    if(requests.size>=1000){const done=[...requests].find(([,v])=>v.done);if(done)requests.delete(done[0]);else throw fail('ENGINE_BUSY');}
    slot={fingerprint,done:false};requests.set(requestId,slot);
    const operation=endpoint==='/analyze'?engine.analyze.bind(engine):engine.ask.bind(engine);
    slot.promise=Promise.resolve().then(()=>operation(body.question,{files:body.files??[],strategy:body.strategy??false,onProgress:progress,requestId})).finally(()=>{slot.done=true;});
   }
   const result=await slot.promise;finished=true;
   if(streaming){res.write(`event: result\ndata: ${JSON.stringify({requestId,...result,dispatchEnabled:false})}\n\n`);res.end();}else json(200,{requestId,...result,dispatchEnabled:false});
  }catch(error){const value={status:'error',code:safeCode(error),dispatchEnabled:false};if(res.headersSent){res.write(`event: error\ndata: ${JSON.stringify(value)}\n\n`);res.end();}else json(error.code==='ENGINE_REQUEST_TOO_LARGE'?413:400,value);}
 };
}
export async function startEngineService({engine,stateDirectory,port=0,allowOrigins,createServer=http.createServer}={}){
 if(!path.isAbsolute(stateDirectory??'')||!Number.isInteger(port)||port<0||port>65535)throw fail('ENGINE_SERVICE_CONFIGURATION');
 const token=randomBytes(32).toString('base64url');let actualPort;
 const handler=createEngineHandler({engine,token,allowOrigins});
 const server=createServer((req,res)=>{if(actualPort&&req.headers.host!==`127.0.0.1:${actualPort}`){res.writeHead(403);res.end();return;}void handler(req,res);});
 server.requestTimeout=600000;server.headersTimeout=15000;
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',()=>{server.off('error',reject);resolve();});});actualPort=server.address().port;
 const file=path.join(stateDirectory,'engine.json');
 try{
  await mkdir(stateDirectory,{recursive:true,mode:0o700});
  try{const previous=await readFile(file);await writeFile(path.join(stateDirectory,`engine.previous.${Date.now()}.${randomUUID()}.json`),previous,{mode:0o600,flag:'wx'});}catch(e){if(e.code!=='ENOENT')throw e;}
  const tmp=file+'.'+randomUUID()+'.tmp';await writeFile(tmp,JSON.stringify({schemaVersion:1,baseUrl:`http://127.0.0.1:${actualPort}`,port:actualPort,token,dispatchEnabled:false,productionDispatchEnabled:false,metaApiEnabled:false}),{mode:0o600,flag:'wx'});await rename(tmp,file);
 }catch(error){await new Promise(r=>server.close(r));throw error;}
 return Object.freeze({port:actualPort,host:'127.0.0.1',dispatchEnabled:false,configurationPath:file,close:()=>new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()))});
}
