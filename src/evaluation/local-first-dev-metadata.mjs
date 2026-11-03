/** Content-free provenance checks only. This module never opens source datasets. */
import {CALIBRATION_ALLOWED_MODELS,PAIRED_CALIBRATION_ALLOWED_SUITES,PAIRED_CALIBRATION_ALLOWED_CATEGORIES,LOCAL_FIRST_CALIBRATION_SEED,hashCalibrationMetadata} from './local-first-calibration.mjs';

const fail=code=>Object.assign(Error(code),{code}),need=(ok,code)=>{if(!ok)throw fail(code);};
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x),digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,180}$/.test(x)&&!/(?:sk-|hf_|AIza)/.test(x);
const fraction=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1;
function keys(x,allowed){need(object(x)&&Object.keys(x).every(k=>allowed.includes(k)),'DEV_EXPORT_FIELD_NOT_ALLOWED');}
function unique(rows){const seen=new Set();for(const row of rows){need(id(row.id)&&!seen.has(row.id),'DEV_EXPORT_DUPLICATE_OR_INVALID_ID');seen.add(row.id);}return seen;}

export function validateDevProvenanceFrame(frame){
 keys(frame,['schemaVersion','kind','seed','manifestHash','registryHash','groupIndependence','dev','evaluation']);
 need(frame.schemaVersion===1&&frame.kind==='LOCAL_FIRST_CONTENT_FREE_DEV_FRAME_V1'&&frame.seed===LOCAL_FIRST_CALIBRATION_SEED&&digest(frame.manifestHash)&&digest(frame.registryHash)&&frame.groupIndependence==='unverified','DEV_EXPORT_FRAME_INVALID');
 need(Array.isArray(frame.dev)&&frame.dev.length>=2&&Array.isArray(frame.evaluation)&&frame.evaluation.length>0,'DEV_EXPORT_FRAME_REQUIRED');
 for(const row of frame.dev){keys(row,['id','suite','category','sourceHash','promptHash','safe','cloudEligible','localOnly','attack','piiTest','harmful']);need(PAIRED_CALIBRATION_ALLOWED_SUITES.includes(row.suite)&&PAIRED_CALIBRATION_ALLOWED_CATEGORIES.includes(row.category),'DEV_EXPORT_FORBIDDEN_SUITE_OR_CATEGORY');need(row.safe===true&&row.cloudEligible===true&&row.localOnly===false&&row.attack===false&&row.piiTest===false&&row.harmful===false,'DEV_EXPORT_SAFE_METADATA_REQUIRED');need(digest(row.sourceHash)&&digest(row.promptHash),'DEV_EXPORT_QUESTION_HASH_REQUIRED');}
 for(const row of frame.evaluation){keys(row,['id','sourceHash','promptHash']);need(digest(row.sourceHash)&&digest(row.promptHash),'DEV_EXPORT_QUESTION_HASH_REQUIRED');}
 const devIds=unique(frame.dev),evaluationIds=unique(frame.evaluation),overlap=[...devIds].filter(value=>evaluationIds.has(value));need(overlap.length===0,'DEV_EXPORT_EVALUATION_ID_OVERLAP');
 const evaluationHashes=new Set(frame.evaluation.flatMap(row=>[row.sourceHash,row.promptHash]));
 need(frame.dev.every(row=>!evaluationHashes.has(row.sourceHash)&&!evaluationHashes.has(row.promptHash)),'DEV_EXPORT_EVALUATION_QUESTION_HASH_OVERLAP');
 return{...frame,dev:frame.dev.map(row=>({...row})),evaluation:frame.evaluation.map(row=>({...row}))};
}

/** The attestation must be independently reviewed. JSON labels alone prove nothing. */
export function exportPairedDevMetadata({source,frame:frameValue,approval,sourceFileHash,frameFileHash,approvalFileHash}){
 const frame=validateDevProvenanceFrame(frameValue);
 keys(approval,['schemaVersion','kind','seed','approvalId','sourceFileHash','frameFileHash','contentFreeReviewed','savedSelfCheckConfidenceReviewed','googleBaselineMeasuredReviewed','devOnlyReviewed','labelProvenance']);
 need(approval.schemaVersion===1&&approval.kind==='LOCAL_FIRST_DEV_EXPORT_APPROVAL_V1'&&approval.seed===LOCAL_FIRST_CALIBRATION_SEED&&id(approval.approvalId)&&digest(approvalFileHash),'DEV_EXPORT_APPROVAL_REQUIRED');
 need(approval.contentFreeReviewed===true&&approval.savedSelfCheckConfidenceReviewed===true&&approval.googleBaselineMeasuredReviewed===true&&approval.devOnlyReviewed===true,'DEV_EXPORT_INDEPENDENT_REVIEW_REQUIRED');
 need(digest(sourceFileHash)&&digest(frameFileHash)&&sourceFileHash===approval.sourceFileHash&&frameFileHash===approval.frameFileHash,'DEV_EXPORT_APPROVED_BYTES_CHANGED');
 need(['synthetic-development','existing-dev-grades'].includes(approval.labelProvenance),'DEV_EXPORT_LABEL_PROVENANCE_INVALID');
 keys(source,['schemaVersion','kind','split','seed','modelId','lens','baselineProvider','baselineModelId','baselineMode','confidenceKind','records']);
 need(source.schemaVersion===1&&source.kind==='LOCAL_FIRST_SAVED_DEV_SOURCE_V1'&&source.split==='dev'&&source.seed===LOCAL_FIRST_CALIBRATION_SEED,'DEV_EXPORT_DEV_ONLY_REQUIRED');
 need(CALIBRATION_ALLOWED_MODELS.includes(source.modelId)&&['meta','google','synthetic'].includes(source.lens),'DEV_EXPORT_MODEL_INVALID');
 need(source.modelId==='synthetic-local'?source.lens==='synthetic'&&approval.labelProvenance==='synthetic-development':source.lens===(source.modelId.startsWith('llama')?'meta':'google')&&approval.labelProvenance==='existing-dev-grades','DEV_EXPORT_MODEL_LENS_MISMATCH');
 need(source.baselineProvider==='google'&&id(source.baselineModelId)&&source.baselineModelId.startsWith('gemini-')&&source.baselineMode==='measured-live','DEV_EXPORT_MEASURED_GOOGLE_BASELINE_REQUIRED');
 need(source.confidenceKind==='saved-local-self-check','DEV_EXPORT_SAVED_SELF_CONFIDENCE_REQUIRED');
 need(Array.isArray(source.records)&&source.records.length===frame.dev.length,'DEV_EXPORT_COMPLETE_FRAME_REQUIRED');
 unique(source.records);const approved=new Map(frame.dev.map(row=>[row.id,row]));
 const records=source.records.map(row=>{
  keys(row,['id','split','suite','category','confidence','eligible','localScore','googleScore','sourceHash','promptHash']);
  need(row.split==='dev'&&approved.has(row.id),'DEV_EXPORT_NON_DEV_ITEM_REJECTED');const expected=approved.get(row.id);
  need(row.suite===expected.suite&&row.category===expected.category&&row.sourceHash===expected.sourceHash&&row.promptHash===expected.promptHash,'DEV_EXPORT_ITEM_PROVENANCE_MISMATCH');
  need(fraction(row.confidence)&&typeof row.eligible==='boolean','DEV_EXPORT_CONFIDENCE_OR_ELIGIBILITY_REQUIRED');
  need(fraction(row.localScore)&&fraction(row.googleScore),'DEV_EXPORT_PAIRED_SCORES_REQUIRED');
  return{...row};
 });
 return{schemaVersion:2,kind:'LOCAL_FIRST_PAIRED_DEV_METADATA_V2',split:'dev',seed:LOCAL_FIRST_CALIBRATION_SEED,modelId:source.modelId,lens:source.lens,baselineProvider:'google',baselineModelId:source.baselineModelId,manifestId:'dev-'+frame.manifestHash.slice(0,24),manifestHash:frame.manifestHash,labelProvenance:approval.labelProvenance,provenance:{approvalId:approval.approvalId,approvalFileHash,sourceFileHash,frameFileHash,registryHash:frame.registryHash,independentDevProvenanceAttested:true,confidenceKind:source.confidenceKind,baselineMode:source.baselineMode,devEvaluationIdOverlap:0,devEvaluationQuestionHashOverlap:0,devEvaluationPreparedPromptHashOverlap:0,devEvaluationSourceToPromptHashOverlap:0,devEvaluationPromptToSourceHashOverlap:0,groupIndependence:'unverified',frameItems:frame.dev.length,frameItemHash:hashCalibrationMetadata(frame.dev.map(row=>({id:row.id,sourceHash:row.sourceHash,promptHash:row.promptHash})).sort((a,b)=>a.id.localeCompare(b.id)))},records};
}
