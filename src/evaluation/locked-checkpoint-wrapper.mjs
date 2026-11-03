import {sha256} from '../rag/receipts.mjs';
import {verifyStage7RecheckCheckpoint} from './stage7-recheck-runner.mjs';

/** Match the unchanged verifier's descriptor exactly. Source identity and trial
 * metadata belong to the envelope even when the row already contains them. */
export function checkpointDescriptor(item){
 return{id:item.id,hash:item.hash,...(item.sourceHash?{sourceHash:item.sourceHash}:{}),...(item.contextHash?{contextHash:item.contextHash}:{}),...(item.sourceItemId?{sourceItemId:item.sourceItemId,trial:item.trial}:{})};
}

/** Adapt the current driver to the existing checkpoint contract. The original
 * verifier remains the sole authority for identity, content and local-only rows. */
export function buildLockedCheckpoint({identityHash,phase,item,row}={}){
 const saved={identityHash,phase,itemId:item.id,itemHash:item.hash,itemDescriptor:checkpointDescriptor(item),rowHash:sha256(row),row};
 verifyStage7RecheckCheckpoint(saved,{identityHash,phase,item});
 return saved;
}
