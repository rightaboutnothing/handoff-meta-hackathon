/** Export already content-free saved metadata. Never extracts text-bearing stores. */
import {readFile,lstat,realpath,mkdir,open} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {exportPairedDevMetadata} from '../src/evaluation/local-first-dev-metadata.mjs';

const need=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});},hash=x=>createHash('sha256').update(x).digest('hex');
const inside=(root,target)=>{const rel=path.relative(root,target);return rel!==''&&rel!=='..'&&!rel.startsWith('..'+path.sep)&&!path.isAbsolute(rel);};
const parse=x=>JSON.parse(x.toString('utf8').replace(/^\uFEFF/,''));
function metadataPath(root,name,suffix){need(typeof name==='string','DEV_EXPORT_PATH_REQUIRED');const file=path.resolve(root,name),parts=path.relative(root,file).split(path.sep);need(inside(root,file)&&!parts.some(x=>/^(?:tasks|test-data|tests|test|test-split|eval|evaluation|eval-split|attack|attacks|pii|privacy)$/i.test(x)),'DEV_EXPORT_PROTECTED_PATH_REJECTED');need(!/(?:sk-|hf_|AIza)/.test(path.basename(file)),'DEV_EXPORT_METADATA_FILENAME_REQUIRED');need(new RegExp('^[A-Za-z0-9][A-Za-z0-9_.-]*\\.'+suffix+'\\.json$').test(path.basename(file)),'DEV_EXPORT_METADATA_FILENAME_REQUIRED');return file;}
async function regular(root,file,suffix){const stat=await lstat(file);need(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<50*1024*1024,'DEV_EXPORT_REGULAR_METADATA_FILE_REQUIRED');metadataPath(root,await realpath(file),suffix);return readFile(file);}

export async function runDevMetadataExport({root=process.cwd(),sourceFile,frameFile,approvalFile,outputFile,verifyOnly=false}={}){
 root=await realpath(path.resolve(root));const sourcePath=metadataPath(root,sourceFile,'dev-source-metadata'),framePath=metadataPath(root,frameFile,'dev-provenance'),approvalPath=metadataPath(root,approvalFile,'dev-approval');
 const approvalRaw=await regular(root,approvalPath,'dev-approval'),approval=parse(approvalRaw);
 // Review must predate this tool. It cannot safely discover or strip raw text.
 need(approval?.kind==='LOCAL_FIRST_DEV_EXPORT_APPROVAL_V1'&&approval.contentFreeReviewed===true&&approval.savedSelfCheckConfidenceReviewed===true&&approval.googleBaselineMeasuredReviewed===true&&approval.devOnlyReviewed===true&&/^[a-f0-9]{64}$/.test(approval.sourceFileHash??'')&&/^[a-f0-9]{64}$/.test(approval.frameFileHash??''),'DEV_EXPORT_INDEPENDENT_REVIEW_REQUIRED');
 const sourceRaw=await regular(root,sourcePath,'dev-source-metadata'),frameRaw=await regular(root,framePath,'dev-provenance');
 need(hash(sourceRaw)===approval.sourceFileHash&&hash(frameRaw)===approval.frameFileHash,'DEV_EXPORT_APPROVED_BYTES_CHANGED');
 const exported=exportPairedDevMetadata({source:parse(sourceRaw),frame:parse(frameRaw),approval,sourceFileHash:hash(sourceRaw),frameFileHash:hash(frameRaw),approvalFileHash:hash(approvalRaw)});
 const result={status:verifyOnly?'VALIDATED_NOT_EXPORTED':'EXPORTED',modelId:exported.modelId,lens:exported.lens,records:exported.records.length,manifestHash:exported.manifestHash,sourceFileHash:hash(sourceRaw),frameFileHash:hash(frameRaw),approvalFileHash:hash(approvalRaw),modelCalls:0,cloudCalls:0,spendUsd:0};
 if(verifyOnly)return result;
 const output=metadataPath(root,outputFile,'dev-metadata'),relative=path.relative(root,output);need(['.logs','results'].includes(relative.split(path.sep)[0]),'DEV_EXPORT_OUTPUT_DIRECTORY_REQUIRED');await mkdir(path.dirname(output),{recursive:true});const canonicalOutput=metadataPath(root,path.join(await realpath(path.dirname(output)),path.basename(output)),'dev-metadata');need(['.logs','results'].includes(path.relative(root,canonicalOutput).split(path.sep)[0]),'DEV_EXPORT_OUTPUT_SYMLINK_REJECTED');
 const handle=await open(output,'wx',0o600);try{await handle.writeFile(JSON.stringify(exported,null,2)+'\n');await handle.sync();}finally{await handle.close();}
 return{...result,outputFile:output};
}

async function main(){const args=process.argv.slice(2),v={};for(let i=0;i<args.length;i++){const flag=args[i];if(flag==='--verify-only'){need(!v[flag],'DEV_EXPORT_ARGUMENTS_INVALID');v[flag]=true;continue;}need(['--source','--frame','--approval','--output'].includes(flag)&&typeof args[i+1]==='string'&&!Object.hasOwn(v,flag),'DEV_EXPORT_ARGUMENTS_INVALID');v[flag]=args[++i];}console.log(JSON.stringify(await runDevMetadataExport({sourceFile:v['--source'],frameFile:v['--frame'],approvalFile:v['--approval'],outputFile:v['--output'],verifyOnly:v['--verify-only']===true})));}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url)main().catch(error=>{console.log(JSON.stringify({status:'BLOCKED',code:/^[A-Z][A-Z_0-9]{0,100}$/.test(error?.code??'')?error.code:'DEV_EXPORT_IO_FAILURE',modelCalls:0,cloudCalls:0,spendUsd:0}));process.exitCode=2;});
