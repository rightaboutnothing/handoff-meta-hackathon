import {createRequire} from 'node:module';
import {readFile,lstat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import ts from 'typescript';

const root=fileURLToPath(new URL('../',import.meta.url)),require=createRequire(import.meta.url);
const applicationEntry=path.join(root,'src/stage8/main.tsx'),fixtureFile=path.join(root,'src/stage8/stage8Demo.ts');
let checks=0,renderCases=0,calculationCases=0,phase='application-source';
function must(condition,code){checks++;if(!condition)throw Object.assign(new Error(code),{code});}
const normalized=file=>file.replaceAll('\\','/');
const visible=html=>html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,'').replace(/<[^>]+>/g,' ').replace(/&#x([a-f0-9]+);/gi,(_,value)=>String.fromCodePoint(parseInt(value,16))).replace(/&#([0-9]+);/g,(_,value)=>String.fromCodePoint(parseInt(value,10))).replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#x27;/g,"'").replace(/\s+/g,' ').trim();
const forbiddenSourcePath=/(?:^|\/)(?:server|results|tasks|demo_data|\.logs|\.cache|Handoff-private)(?:\/|$)|(?:^|\/)Gateway(?:App|Ask)\.[cm]?[jt]sx?$|(?:^|\/)\.env(?:\.|$)|(?:^|\/)src\/(?:privacy|evaluation)(?:\/|$)/i;
const forbiddenDependency=/(?:^|\/)(?:openai|ollama|axios|undici|firebase|dotenv)(?:\/|$)|(?:^|\/)@(?:google|huggingface|firebase)\//i;
const forbiddenIdentifiers=new Set(['fetch','XMLHttpRequest','WebSocket','EventSource','WebTransport','sendBeacon','localStorage','sessionStorage','indexedDB','caches','clipboard','FileReader','FileSystemFileHandle','FileSystemDirectoryHandle','showOpenFilePicker','showSaveFilePicker','showDirectoryPicker','readFile','writeFile','readFileSync','writeFileSync','require']);

function jsxValue(attribute){
  if(!attribute)return undefined;
  if(!attribute.initializer)return true;
  if(ts.isStringLiteral(attribute.initializer))return attribute.initializer.text;
  if(ts.isJsxExpression(attribute.initializer)){const value=attribute.initializer.expression;if(value?.kind===ts.SyntaxKind.TrueKeyword)return true;if(value?.kind===ts.SyntaxKind.FalseKeyword)return false;}
  return undefined;
}
function inspectApplicationSource(file,text){
  const source=ts.createSourceFile(file,text,ts.ScriptTarget.ESNext,true,file.endsWith('x')?ts.ScriptKind.TSX:ts.ScriptKind.TS);
  must(source.parseDiagnostics.length===0,'STAGE8_APPLICATION_SYNTAX_INVALID');
  let switches=0;
  function visit(node){
    if(ts.isIdentifier(node))must(!forbiddenIdentifiers.has(node.text),'STAGE8_FORBIDDEN_APPLICATION_API');
    if(ts.isElementAccessExpression(node)&&ts.isStringLiteral(node.argumentExpression))must(!forbiddenIdentifiers.has(node.argumentExpression.text)&&node.argumentExpression.text!=='env','STAGE8_FORBIDDEN_COMPUTED_API');
    if(ts.isPropertyAccessExpression(node))must(!(node.name.text==='env'&&(ts.isIdentifier(node.expression)&&node.expression.text==='process'||ts.isMetaProperty(node.expression))),'STAGE8_ENVIRONMENT_ACCESS');
    if(ts.isImportDeclaration(node)||ts.isExportDeclaration(node)){
      const specifier=node.moduleSpecifier;
      if(specifier&&ts.isStringLiteral(specifier))must(!forbiddenSourcePath.test(specifier.text)&&!forbiddenDependency.test('/'+specifier.text+'/')&&!/^node:|^(?:fs|http|https|net|tls|child_process)(?:\/|$)/.test(specifier.text),'STAGE8_FORBIDDEN_IMPORT');
    }
    if(ts.isCallExpression(node)&&node.expression.kind===ts.SyntaxKind.ImportKeyword)must(false,'STAGE8_DYNAMIC_APPLICATION_IMPORT');
    if(ts.isStringLiteralLike(node))must(!/https?:\/\/|\/api\/(?:company|live)|api\.meta\.ai|openrouter|MODEL_API_KEY|HF_TOKEN|GEMINI_API_KEY|OPENROUTER_API_KEY/.test(node.text),'STAGE8_REMOTE_OR_CREDENTIAL_REFERENCE');
    if(ts.isJsxOpeningElement(node)||ts.isJsxSelfClosingElement(node)){
      const attributes=node.attributes.properties.filter(ts.isJsxAttribute),find=name=>attributes.find(attribute=>attribute.name.getText(source)===name);
      if(jsxValue(find('role'))==='switch'){
        switches++;
        must(node.tagName.getText(source)==='button'||node.tagName.getText(source)==='input','STAGE8_SWITCH_NOT_NATIVE_HTML');
        must(jsxValue(find('disabled'))===true,'STAGE8_SWITCH_NOT_DISABLED');
        must(jsxValue(find('aria-checked'))===false,'STAGE8_SWITCH_NOT_FALSE');
        must(!node.attributes.properties.some(ts.isJsxSpreadAttribute)&&attributes.every(attribute=>!/^on[A-Z]/.test(attribute.name.getText(source))),'STAGE8_SWITCH_HAS_EVENT_HANDLER');
      }
    }
    ts.forEachChild(node,visit);
  }
  visit(source);
  return switches;
}

async function loadSsr(scenarioId){
  const fixturePlugin={name:'stage8-test-fixture-selection',setup(builder){
    builder.onResolve({filter:/stage8Demo(?:\.ts)?$/},args=>args.namespace==='stage8-fixture-test'?null:{path:'selected-fixture',namespace:'stage8-fixture-test'});
    builder.onLoad({filter:/.*/,namespace:'stage8-fixture-test'},()=>({loader:'ts',resolveDir:root,contents:`import * as actual from ${JSON.stringify(fixtureFile)};export const stage8Scenarios=${scenarioId===undefined?'actual.stage8Scenarios':`[actual.stage8Scenarios.find(item=>item.id===${JSON.stringify(scenarioId)}),...actual.stage8Scenarios.filter(item=>item.id!==${JSON.stringify(scenarioId)})]`};let applicationCalls=0;export const applyStage8Answer=(...args)=>{applicationCalls++;return actual.applyStage8Answer(...args)};export const getApplicationCalls=()=>applicationCalls;export const actualScenarios=actual.stage8Scenarios;export const actualApply=actual.applyStage8Answer;` }));
  }};
  // Only the initial selected fixture changes in this temporary test bundle.
  // The app, fixture data and actual calculation are the production modules.
  const bundle=await build({stdin:{contents:`import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';import {Stage8App} from './src/stage8/Stage8App';import {getApplicationCalls,actualScenarios,actualApply} from './src/stage8/stage8Demo';export const render=()=>renderToStaticMarkup(React.createElement(Stage8App));export {getApplicationCalls,actualScenarios,actualApply};`,resolveDir:root,sourcefile:'stage8-ssr-check.tsx',loader:'tsx'},absWorkingDir:root,bundle:true,write:false,platform:'node',format:'cjs',jsx:'automatic',loader:{'.css':'empty'},plugins:[fixturePlugin],logLevel:'silent',define:{'process.env.NODE_ENV':'"production"'}});
  const compiled={exports:{}};new Function('module','exports','require',bundle.outputFiles[0].text)(compiled,compiled.exports,require);
  return compiled.exports;
}

async function checkBrandContract(){
  const start=checks,brandFile=path.join(root,'src/components/HandoffBrand.tsx'),css=await readFile(path.join(root,'src/components/HandoffBrand.css'),'utf8');
  // These values are the owner's approved identity contract, not observed
  // benchmark figures or an inferred aesthetic preference.
  const rules=[...css.replace(/\/\*[\s\S]*?\*\//g,'').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(match=>({selector:match[1].trim(),declarations:Object.fromEntries(match[2].split(';').filter(Boolean).map(entry=>{const colon=entry.indexOf(':');return[entry.slice(0,colon).trim(),entry.slice(colon+1).trim().toLowerCase()];}))}));
  const declarations=selector=>{const found=rules.filter(rule=>rule.selector===selector);must(found.length===1,'STAGE8_BRAND_SELECTOR_DRIFT');return found[0].declarations;};
  const brand=declarations('.handoff-brand'),wordmark=declarations('.handoff-brand__wordmark'),mark=declarations('.handoff-brand__mark'),pill=declarations('.handoff-brand__mark i'),first=declarations('.handoff-brand__mark i:first-child'),last=declarations('.handoff-brand__mark i:last-child');
  must(brand.color==='#15243b'&&pill.background==='#0866ff'&&last.background==='#4ba5ff','STAGE8_APPROVED_BRAND_PALETTE');
  must(mark.width==='28px'&&mark.height==='27px'&&pill.width==='12px'&&pill.height==='24px','STAGE8_APPROVED_BRAND_GEOMETRY');
  must(pill.transform==='rotate(26deg)'&&pill['border-radius']==='7px'&&pill.top==='1px'&&first.left==='3px'&&last.right==='2px','STAGE8_APPROVED_BRAND_PILLS');
  must(wordmark['font-size']==='26px'&&wordmark['font-weight']==='700'&&wordmark['letter-spacing']==='-.065em','STAGE8_APPROVED_BRAND_WORDMARK');
  must(!/(?:linear|radial|conic)-gradient\s*\(|(?:^|[;{])\s*(?:filter|backdrop-filter|box-shadow|text-shadow)\s*:/i.test(css),'STAGE8_BRAND_VISUAL_EFFECT_ADDED');
  const dark=rules.filter(rule=>rule.selector.includes('.dark'));
  must(dark.every(rule=>rule.selector===':root.dark .handoff-brand'&&!Object.keys(rule.declarations).some(key=>/color|font|letter|transform|filter/.test(key))),'STAGE8_BRAND_DARK_RECOLOUR');
  for(const file of ['src/stage8/Stage8App.tsx','src/GatewayApp.tsx']){
    const source=ts.createSourceFile(file,await readFile(path.join(root,file),'utf8'),ts.ScriptTarget.ESNext,true,ts.ScriptKind.TSX);
    let imports=0,uses=0;
    function visit(node){
      if(ts.isImportDeclaration(node)&&ts.isStringLiteral(node.moduleSpecifier)&&node.importClause?.namedBindings&&ts.isNamedImports(node.importClause.namedBindings)){
        const resolved=path.resolve(path.dirname(path.join(root,file)),node.moduleSpecifier.text)+'.tsx';
        if(resolved===brandFile)imports+=node.importClause.namedBindings.elements.filter(item=>(item.propertyName??item.name).text==='HandoffBrand'&&item.name.text==='HandoffBrand').length;
      }
      if((ts.isJsxOpeningElement(node)||ts.isJsxSelfClosingElement(node))&&node.tagName.getText(source)==='HandoffBrand'){uses++;must(node.attributes.properties.length===0,'STAGE8_BRAND_VISUAL_VARIANT');}
      ts.forEachChild(node,visit);
    }
    visit(source);must(imports===1&&uses>0,'STAGE8_SHARED_CANONICAL_BRAND_REQUIRED');
  }
  const bundle=await build({stdin:{contents:`import React from 'react';import{renderToStaticMarkup}from'react-dom/server';import{HandoffBrand}from'./src/components/HandoffBrand';export const render=()=>renderToStaticMarkup(React.createElement(HandoffBrand));`,resolveDir:root,sourcefile:'approved-brand-check.tsx',loader:'tsx'},absWorkingDir:root,bundle:true,write:false,platform:'node',format:'cjs',jsx:'automatic',loader:{'.css':'empty'},logLevel:'silent',define:{'process.env.NODE_ENV':'"production"'}});
  const compiled={exports:{}};new Function('module','exports','require',bundle.outputFiles[0].text)(compiled,compiled.exports,require);
  const html=compiled.exports.render(),markHtml=/<span\b[^>]*class="handoff-brand__mark"[^>]*>([\s\S]*?)<\/span>/.exec(html);
  must(!!markHtml&&/aria-hidden="true"/.test(markHtml[0])&&(markHtml[1].match(/<i\b/g)??[]).length===2,'STAGE8_BRAND_DECORATIVE_PILL_COUNT');
  must(visible(html)==='Handoff'&&/<strong\b[^>]*class="handoff-brand__wordmark"[^>]*>Handoff<\/strong>/.test(html)&&!/<(?:svg|img|canvas)\b/.test(html),'STAGE8_BRAND_WORDMARK_OR_MARK_VARIANT');
  return checks-start;
}

function localBuiltFile(specifier,from,dist){
  must(typeof specifier==='string'&&!/^(?:[a-z]+:|\/\/)/i.test(specifier),'STAGE8_BUILT_REMOTE_IMPORT');
  const clean=decodeURIComponent(specifier.split(/[?#]/,1)[0]);
  must(clean.startsWith('.')||clean.startsWith('/'),'STAGE8_BUILT_BARE_IMPORT');
  const file=clean.startsWith('/')?path.resolve(dist,'.'+clean):path.resolve(path.dirname(from),clean),relative=path.relative(dist,file);
  must(relative&&!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative),'STAGE8_BUILT_IMPORT_ESCAPE');
  return file;
}

async function checkBuiltClosure(){
  const dist=path.join(root,'dist'),htmlFile=path.join(dist,'stage8.html'),html=await readFile(htmlFile,'utf8');
  const scripts=[...html.matchAll(/<script\b[^>]*>[\s\S]*?<\/script>/gi)].map(match=>match[0]).filter(tag=>/\btype=["']module["']/.test(tag));
  must(scripts.length===1,'STAGE8_BUILT_ENTRY_COUNT');
  const specifier=/\bsrc=["']([^"']+)["']/.exec(scripts[0])?.[1];must(!!specifier,'STAGE8_BUILT_ENTRY_MISSING');
  const queue=[localBuiltFile(specifier,htmlFile,dist)],seen=new Set();let resourcePreloadFetch=false;
  while(queue.length){
    const file=queue.shift();if(seen.has(file))continue;seen.add(file);
    const info=await lstat(file);must(info.isFile()&&!info.isSymbolicLink()&&info.size<=8*1024*1024,'STAGE8_BUILT_ASSET_INVALID');
    const text=await readFile(file,'utf8');
    must(!/\/api\/(?:company|live)|api\.meta\.ai|openrouter\.ai|MODEL_API_KEY|OPENROUTER_API_KEY|GEMINI_API_KEY|HF_TOKEN|GatewayApp|GatewayAsk/.test(text),'STAGE8_BUILT_OLD_APPLICATION_OR_API');
    const source=ts.createSourceFile(file,text,ts.ScriptTarget.ESNext,true,ts.ScriptKind.JS);
    must(source.parseDiagnostics.length===0,'STAGE8_BUILT_JS_INVALID');
    function visit(node){
      if((ts.isImportDeclaration(node)||ts.isExportDeclaration(node))&&node.moduleSpecifier&&ts.isStringLiteral(node.moduleSpecifier))queue.push(localBuiltFile(node.moduleSpecifier.text,file,dist));
      if(ts.isCallExpression(node)&&node.expression.kind===ts.SyntaxKind.ImportKeyword){must(node.arguments.length===1&&ts.isStringLiteral(node.arguments[0]),'STAGE8_BUILT_DYNAMIC_IMPORT_UNRESOLVED');queue.push(localBuiltFile(node.arguments[0].text,file,dist));}
      ts.forEachChild(node,visit);
    }
    visit(source);
    // Vite's own module-preload asset loader may call fetch. It is distinct
    // from the app-source closure, which is audited above and cannot use it.
    if(/\bfetch\s*\(/.test(text)){must(text.includes('modulepreload')&&text.includes('MutationObserver'),'STAGE8_UNRECOGNIZED_BUILT_FETCH');resourcePreloadFetch=true;}
  }
  return{javascriptAssets:seen.size,resourcePreloadFetch};
}

async function run(){
  const sourceHtml=await readFile(path.join(root,'stage8.html'),'utf8');
  must(/src=["']\/src\/stage8\/main\.tsx["']/.test(sourceHtml),'STAGE8_SEPARATE_HTML_ENTRY_REQUIRED');
  must(!/src=["']\/src\/main\.tsx["']|GatewayApp|\/api\//.test(sourceHtml),'STAGE8_HTML_OLD_ENTRY');
  const browserBundle=await build({entryPoints:[applicationEntry],absWorkingDir:root,bundle:true,write:false,metafile:true,platform:'browser',format:'esm',jsx:'automatic',outdir:path.join(root,'.stage8-check-unused-output'),logLevel:'silent'});
  const inputs=Object.keys(browserBundle.metafile.inputs),applicationFiles=inputs.map(name=>path.resolve(root,name)).filter(file=>!normalized(file).includes('/node_modules/'));
  must(applicationFiles.some(file=>file===applicationEntry),'STAGE8_MAIN_NOT_IN_CLOSURE');
  let nativeSwitches=0;
  for(const input of inputs)must(!forbiddenSourcePath.test(normalized(input))&&!forbiddenDependency.test(normalized(input)),'STAGE8_APPLICATION_DEPENDENCY_ISOLATION');
  for(const file of applicationFiles){const text=await readFile(file,'utf8');if(/\.[cm]?[jt]sx?$/.test(file))nativeSwitches+=inspectApplicationSource(file,text);else if(file.endsWith('.css'))must(!/@import\s|url\(\s*["']?(?:https?:|\/\/)/i.test(text),'STAGE8_REMOTE_STYLESHEET_ASSET');}
  must(nativeSwitches===1,'STAGE8_NATIVE_SWITCH_COUNT');

  phase='approved-brand-contract';
  const brandContractChecks=await checkBrandContract();

  phase='fixture-contract';
  const first=await loadSsr(),scenarios=first.actualScenarios,apply=first.actualApply;
  must(Array.isArray(scenarios)&&scenarios.length>=3,'STAGE8_SYNTHETIC_SCENARIOS_REQUIRED');
  must(Object.isFrozen(scenarios)&&new Set(scenarios.map(row=>row.id)).size===scenarios.length,'STAGE8_FIXTURES_NOT_IMMUTABLE');
  for(const scenario of scenarios){
    must(Object.isFrozen(scenario)&&Object.isFrozen(scenario.layers)&&Object.isFrozen(scenario.application),'STAGE8_FIXTURE_NOT_READONLY');
    must(/FAKE|SYNTHETIC/i.test(scenario.originalText),'STAGE8_FIXTURE_NOT_CLEARLY_SYNTHETIC');
    must(!/\bsk-[A-Za-z0-9_-]{20,}|\bhf_[A-Za-z0-9]{20,}|https?:\/\/|\/api\//.test(scenario.originalText),'STAGE8_FIXTURE_SECRET_OR_ENDPOINT');
    const emails=scenario.originalText.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/g)??[];must(emails.length>0&&emails.every(email=>email.endsWith('.invalid')),'STAGE8_FIXTURE_EMAIL_NOT_RESERVED');
    must(emails.every(email=>!scenario.redactedQuestion.includes(email)),'STAGE8_QUESTION_HAS_CONTACT_DETAIL');
  }
  const stock=scenarios.find(row=>row.application.kind==='stock'),appointment=scenarios.find(row=>row.application.kind==='appointment'),held=scenarios.find(row=>row.blocked);
  must(!!stock&&!!appointment&&!!held,'STAGE8_REQUIRED_SCENARIO_KINDS');
  must(/BENIGN/i.test(held.originalText),'STAGE8_BLOCKED_EXAMPLE_NOT_BENIGN');
  must(apply(held)==='','STAGE8_BLOCKED_FIXTURE_APPLIED');
  must(apply({...stock,blocked:true})==='','STAGE8_BLOCKED_FLAG_BYPASSED');
  must(apply({...stock,blocked:false,layers:stock.layers.map((row,index)=>index?row:{...row,status:'blocked'})})==='','STAGE8_BLOCKED_LAYER_BYPASSED');
  const note=apply(appointment);must(note.includes(appointment.application.person)&&note.includes(appointment.application.from)&&note.includes(appointment.application.to),'STAGE8_LOCAL_APPOINTMENT_NOT_APPLIED');
  must(note.includes('Nothing was sent'),'STAGE8_APPOINTMENT_SEND_DISCLOSURE');
  for(const values of [{onHand:18,target:30,unitPrice:12.5},{onHand:5,target:9,unitPrice:3.75},{onHand:0,target:1,unitPrice:0.25},{onHand:30,target:18,unitPrice:12.5},{onHand:4,target:4,unitPrice:7}]){
    const quantity=Math.max(0,values.target-values.onHand),total=(quantity*values.unitPrice).toFixed(2),answer=apply({...stock,application:{...stock.application,...values}});
    must(answer.includes(`order ${quantity} units`)&&answer.includes(`= AUD ${total}`),'STAGE8_LOCAL_CALCULATOR_RESULT');calculationCases++;
  }

  phase='semantic-rendering';
  for(const scenario of scenarios){
    const fixture=await loadSsr(scenario.id),html=fixture.render(),text=visible(html);renderCases++;
    must((html.match(/class="s8-pane\s/g)??[]).length===3,'STAGE8_THREE_PANES_REQUIRED');
    for(const label of ['The local record.','Only the question.','Back to the real task.','Every verdict is illustrative.','All names, contacts and company records are fake.','not a live Guard run or an evaluation result.','Send the question, never the data.'])must(text.includes(label),'STAGE8_ILLUSTRATIVE_LABEL_MISSING');
    must(!/\b(?:NaN|undefined|Infinity)\b/.test(text),'STAGE8_INVALID_VISIBLE_VALUE');
    const switches=html.match(/<(?:button|input)\b[^>]*\brole="switch"[^>]*>/g)??[];must(switches.length===1,'STAGE8_RENDERED_SWITCH_COUNT');
    must(/\bdisabled(?:="[^"]*")?/.test(switches[0])&&/\baria-checked="false"/.test(switches[0]),'STAGE8_RENDERED_SWITCH_NOT_DISABLED_FALSE');
    must(!/<form\b|type="file"|contenteditable\s*=|<iframe\b|<script\b/i.test(html),'STAGE8_SEND_OR_UPLOAD_CONTROL');
    if(scenario.blocked){must(fixture.getApplicationCalls()===0,'STAGE8_BLOCKED_UI_CALLED_APPLICATION');must(text.includes('Local application held')&&text.includes('no answer is applied'),'STAGE8_BLOCKED_UI_NOT_HELD');must(!text.includes('Deterministic local answer'),'STAGE8_BLOCKED_UI_SHOWS_APPLIED_ANSWER');must((html.match(/data-layer-status="not_run"/g)??[]).length>0,'STAGE8_BLOCKED_UI_CONTINUED_LAYERS');}
    else{must(fixture.getApplicationCalls()===1,'STAGE8_SAFE_UI_APPLICATION_COUNT');must(text.includes('Deterministic local answer')&&text.includes('It is not an AI-generated answer.'),'STAGE8_SAFE_ANSWER_NOT_DISCLOSED');}
  }
  phase='production-build-closure';
  const built=await checkBuiltClosure();
  return{check:'stage8-ui-scaffold',passed:true,checks,renderCases,calculationCases,brandContractChecks,applicationSourceFiles:applicationFiles.length,applicationImportInputs:inputs.length,builtJavascriptAssets:built.javascriptAssets,frameworkAssetPreloadFetch:built.resourcePreloadFetch,coverage:['separate HTML entry and production JavaScript closure','no old gateway or backend routes','no app API/SDK/env/storage/file/clipboard access','native permanently disabled switch without handlers','three synthetic illustrative panes','all authored scenario renders','blocked UI never calls application','blocked flags and layers fail closed','deterministic local calculator','reserved-domain fake contacts','shared approved two-pill brand, flat palette and wordmark lock'],modelCalls:0,cloudCalls:0,browserCalls:0};
}

try{console.log(JSON.stringify(await run()));}
catch(caught){const code=typeof caught?.code==='string'&&/^STAGE8_[A-Z_]+$/.test(caught.code)?caught.code:'STAGE8_CHECK_FAILED';console.error(JSON.stringify({check:'stage8-ui-scaffold',passed:false,phase,code,checks,renderCases,calculationCases,modelCalls:0,cloudCalls:0,browserCalls:0}));process.exitCode=1;}
