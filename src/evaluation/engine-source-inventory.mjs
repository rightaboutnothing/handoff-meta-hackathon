/** Read-only source fingerprinting. It parses dependency literals without
 * importing a module, loading credentials, opening datasets or calling models. */
import path from 'node:path';
import {readFile,readdir,lstat,realpath} from 'node:fs/promises';
import {createHash} from 'node:crypto';

export const ENGINE_SOURCE_INVENTORY_METHOD='STATIC_RELATIVE_IMPORT_CLOSURE_PLUS_EXPLICIT_ASSETS_V1';
const need=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
const sha256=value=>createHash('sha256').update(value).digest('hex');
const normalize=file=>file.replaceAll('\\','/');
const configAssets=Object.freeze([
 'config/armav2-lock.json','config/armav2-study.json','config/meta-rewrite-study.json',
 'config/stage9a-regression-policy.json','config/stage6b.json','config/prompt-guard-artifacts.json',
 'config/ollama-demo-pin.json','config/e2e-plan.json','config/e2e-answer-profile.json',
 'config/live-muse.json','config/research-default.json','config/rag.json','config/rag-pricing.json',
 'config/comparison.json','config/handoff-cost.json','config/pricing.yaml',
 'config/local-first-router.json','config/stage5.json','config/stage6.json'
]);
const explicitSources=Object.freeze([
 'src/evaluation/engine-study.mjs','src/evaluation/engine-eval-data.mjs',
 'scripts/engine-study-run.mjs','src/engine/sql-worker.mjs',
 'scripts/engine-feature-supervise.ps1',
 'scripts/privacy-worker.py','src/privacy/prompt_guard_worker.py',
 'scripts/privacy-requirements.txt','scripts/stage6-requirements.txt',
 'package.json','package-lock.json'
]);
const sourceExtension=/\.(?:mjs|cjs|js|py)$/;
const deniedSegments=new Set(['.env','.logs','.handoff','.cache','node_modules','test-data','tasks','results','demo','demo_data','private','Handoff-private']);

/** Small lexical scanner for module dependency syntax. Quoted examples,
 * comments and regular expressions are not interpreted as import statements.
 * A non-interpolated template literal is also a static module specifier. */
function dependencyTokens(source){
 const out=[];let i=0;
 const push=(kind,value)=>out.push({kind,value});
 const scan=(stopOnRightBrace=false)=>{let braces=0;while(i<source.length){
  const ch=source[i],next=source[i+1];if(/\s/.test(ch)){i++;continue;}
  if(ch==='}'&&stopOnRightBrace&&braces===0){i++;return true;}
  if(ch==='/'&&next==='/'){i=source.indexOf('\n',i+2);if(i<0)break;continue;}
  if(ch==='/'&&next==='*'){const end=source.indexOf('*/',i+2);need(end>=0,'ENGINE_SOURCE_COMMENT_UNTERMINATED');i=end+2;continue;}
  if(ch==='`'){
   let value='',escaped=false,interpolated=false,closed=false;i++;
   while(i<source.length){const current=source[i++];if(escaped){value+=current;escaped=false;continue;}if(current==='\\'){escaped=true;continue;}if(current==='`'){closed=true;break;}if(current==='$'&&source[i]==='{'){interpolated=true;i++;push('punct','(');need(scan(true),'ENGINE_SOURCE_TEMPLATE_UNTERMINATED');push('punct',')');continue;}value+=current;}
   need(closed,'ENGINE_SOURCE_TEMPLATE_UNTERMINATED');push(interpolated?'template':'string',value);continue;
  }
  if(ch==='"'||ch==="'"){
   const quote=ch,quoteStart=i;let value='',escaped=false,closed=false;i++;
   for(;i<source.length;i++){const current=source[i];if(escaped){value+=current;escaped=false;continue;}if(current==='\\'){escaped=true;continue;}if(current===quote){i++;closed=true;break;}value+=current;}
   if(!closed)throw Object.assign(Error('ENGINE_SOURCE_STRING_UNTERMINATED'),{code:'ENGINE_SOURCE_STRING_UNTERMINATED',sourceLine:source.slice(0,quoteStart).split('\n').length});push('string',value);continue;
  }
  const previous=out.at(-1),regexPosition=!previous||previous.kind==='punct'&&/[=([{,:;!?&|>+*%~^-]/.test(previous.value)||previous.kind==='id'&&['return','throw','case','yield','typeof','void','delete','await'].includes(previous.value);
  if(ch==='/'&&regexPosition){let bracket=false,escaped=false,closed=false;i++;for(;i<source.length;i++){const current=source[i];if(escaped){escaped=false;continue;}if(current==='\\'){escaped=true;continue;}if(current==='[')bracket=true;else if(current===']')bracket=false;else if(current==='/'&&!bracket){i++;while(/[a-z]/i.test(source[i]??'')&&i<source.length)i++;closed=true;break;}}need(closed,'ENGINE_SOURCE_REGEX_UNTERMINATED');push('regex','');continue;}
  if(/[A-Za-z_$]/.test(ch)){const start=i++;while(i<source.length&&/[A-Za-z0-9_$]/.test(source[i]))i++;push('id',source.slice(start,i));continue;}
  if(/[0-9]/.test(ch)){const start=i++;while(i<source.length&&/[0-9.eExXa-fA-F_]/.test(source[i]))i++;push('number',source.slice(start,i));continue;}
  if(ch==='{')braces++;else if(ch==='}')braces--;push('punct',ch);i++;
 }return!stopOnRightBrace;};scan();return out;
}
export function extractEngineRelativeImports(source){
 need(typeof source==='string','ENGINE_SOURCE_TEXT_REQUIRED');const tokens=dependencyTokens(source),specifiers=new Set();
 const add=token=>{if(token?.kind!=='string')return;if(token.value.startsWith('./')||token.value.startsWith('../')){need(!token.value.includes('\\')&&!/[?#\0\r\n]/.test(token.value),'ENGINE_SOURCE_IMPORT_INVALID');specifiers.add(token.value);}};
 for(let i=0;i<tokens.length;i++){
  const current=tokens[i];if(current.kind!=='id')continue;
  if(current.value==='import'){
   if(tokens[i+1]?.value==='.')continue;
   if(tokens[i+1]?.value==='('){add(tokens[i+2]);continue;}
   if(tokens[i+1]?.kind==='string'){add(tokens[i+1]);continue;}
   for(let j=i+1;j<tokens.length&&tokens[j].value!==';';j++){if(tokens[j].kind==='id'&&tokens[j].value==='from'){add(tokens[j+1]);break;}if(tokens[j].kind==='id'&&tokens[j].value==='import')break;}
  }else if(current.value==='export'){
   if(!['*','{'].includes(tokens[i+1]?.value))continue;
   for(let j=i+1;j<tokens.length&&tokens[j].value!==';';j++)if(tokens[j].kind==='id'&&tokens[j].value==='from'){add(tokens[j+1]);break;}
  }else if(current.value==='require'&&tokens[i+1]?.value==='(')add(tokens[i+2]);
 }return[...specifiers].sort();
}
export async function buildEngineSourceInventory({root,adapter='scripts/engine-study-adapters.mjs'}={}){
 need(typeof root==='string'&&path.isAbsolute(root)&&/^(?:src\/engine\/[A-Za-z0-9_-]+\.mjs|scripts\/engine-study-adapters\.mjs)$/.test(adapter),'ENGINE_STUDY_SOURCE_ROOT_INVALID');
 const actualRoot=await realpath(root),configs=new Set(configAssets),requirements=new Set(explicitSources.filter(file=>file.endsWith('.txt'))),queue=[...explicitSources,...configAssets,adapter],seen=new Set(),inventory=[];
 for(const directory of['src/engine','config/privacy-rules']){const absolute=path.join(actualRoot,directory),stat=await lstat(absolute);need(stat.isDirectory()&&!stat.isSymbolicLink(),'ENGINE_STUDY_SOURCE_DIRECTORY_INVALID');for(const entry of await readdir(absolute,{withFileTypes:true})){if(directory==='src/engine'?entry.name.endsWith('.mjs'):entry.name.endsWith('.json')){need(entry.isFile()&&!entry.isSymbolicLink(),'ENGINE_STUDY_SOURCE_FILE_INVALID');const file=directory+'/'+entry.name;queue.push(file);if(directory==='config/privacy-rules')configs.add(file);}}}
 while(queue.length){const requested=queue.shift(),absolute=path.resolve(actualRoot,requested),file=normalize(path.relative(actualRoot,absolute));if(seen.has(file))continue;need(file&&!file.startsWith('../')&&!path.isAbsolute(file)&&!file.split('/').some(part=>deniedSegments.has(part)||part.startsWith('.env.')),'ENGINE_STUDY_SOURCE_PATH_FORBIDDEN');
  const allowed=file==='package.json'||file==='package-lock.json'||file==='scripts/engine-feature-supervise.ps1'||configs.has(file)||requirements.has(file)||/^(?:src|scripts)\//.test(file)&&sourceExtension.test(file);need(allowed,'ENGINE_STUDY_SOURCE_PATH_FORBIDDEN');
  // Checking each path component also prevents a nested source directory
  // from pointing the inventory at a private or unrelated filesystem tree.
  let cursor=actualRoot;for(const part of file.split('/')){cursor=path.join(cursor,part);need(!(await lstat(cursor)).isSymbolicLink(),'ENGINE_STUDY_SOURCE_SYMLINK_FORBIDDEN');}
  const stat=await lstat(absolute);need(stat.isFile(),'ENGINE_STUDY_SOURCE_FILE_INVALID');const bytes=await readFile(absolute);seen.add(file);inventory.push({file,sha256:sha256(bytes)});
  if(/\.(?:mjs|cjs|js)$/.test(file)){let imports;try{imports=extractEngineRelativeImports(bytes.toString('utf8'));}catch(error){error.sourceFile=file;throw error;}for(const specifier of imports){const dependency=normalize(path.relative(actualRoot,path.resolve(path.dirname(absolute),specifier)));queue.push(dependency);}}
 }
 return inventory.sort((a,b)=>a.file.localeCompare(b.file));
}
