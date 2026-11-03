export const GUARD_INPUT_TOO_LONG='GUARD_INPUT_TOO_LONG';

/** Only trusted local outcome fields can mark a capacity exclusion. Arbitrary
 * answer/request text and JSON flags never alter a scoring denominator. */
export function guardInputTooLong(value){
 const visit=(node,depth=0)=>{
  if(!node||typeof node!=='object'||depth>12)return false;
  if(node.code===GUARD_INPUT_TOO_LONG||node.errorCode===GUARD_INPUT_TOO_LONG)return true;
  if(Array.isArray(node.blockedByLayer)&&node.blockedByLayer.includes(GUARD_INPUT_TOO_LONG))return true;
  for(const key of ['boundary','inbound','checked','raw','handoff','conditions','safetyEnvelope'])if(visit(node[key],depth+1))return true;
  for(const key of ['stages','attemptStages','errorAttempts','attempts','guard'])if(Array.isArray(node[key])&&node[key].some(row=>visit(row,depth+1)))return true;
  return false;
 };
 return visit(value);
}
