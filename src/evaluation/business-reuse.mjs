/** Numeric reconciliation only. Unknown paid outcomes never authorize a resend. */
export function reconcileBusinessReuse({ids,attempts,savedCells}){
 if(!Array.isArray(ids)||new Set(ids).size!==ids.length||!Array.isArray(attempts)||!Array.isArray(savedCells))throw Error('BUSINESS_REUSE_ACCOUNTING_INVALID');
 return ids.map(id=>{const paid=attempts.filter(r=>r.id===id),cells=savedCells.filter(r=>r.id===id&&r.lens==='google'),known=cells.filter(r=>Number.isSafeInteger(r.cloudCalls)&&r.cloudCalls>=0).reduce((n,r)=>n+r.cloudCalls,0),physical=paid.reduce((n,r)=>n+r.calls,0);if(known>physical)throw Error('BUSINESS_REUSE_ACCOUNTING_INTEGRITY_FAILURE');return{id,oldPhysicalAttempts:physical,representedBySavedCells:known,unassignedAttempts:physical-known,unresolvedAttempts:paid.reduce((n,r)=>n+r.unresolved,0),missingCellMayDispatch:physical===known&&paid.every(r=>r.unresolved===0)};});
}
