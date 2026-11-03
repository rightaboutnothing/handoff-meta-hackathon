/** New source-policy rubric. Old open-ended strategy references remain
 * unavailable: no new answer is retroactively certified against a new rubric.
 */
import {createHash} from 'node:crypto';
import {validateSelectSql} from '../engine/sql-policy.mjs';
const identifier=value=>typeof value==='string'&&/^[a-z][a-z0-9_]{0,63}$/.test(value);
const keys=(value,allowed)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(key=>allowed.includes(key));
export function inspectStrategyPolicyReference(expected={}){
 if(expected.strategyPolicyRubric===undefined)return null;
 const rule=expected.strategyPolicyRubric,valid=keys(rule,['schemaVersion','kind','sourcePolicyHash','sourceTable','groupColumn','actionColumn','recommendations','onlySourcePolicyAllowed','noExecutionClaims'])&&rule.schemaVersion===1&&rule.kind==='SEALED_SYNTHETIC_POLICY_ACTIONS_V1'&&/^[a-f0-9]{64}$/.test(rule.sourcePolicyHash??'')&&identifier(rule.sourceTable)&&rule.groupColumn==='theme'&&rule.actionColumn==='policy_action'&&Array.isArray(rule.recommendations)&&rule.recommendations.length>0&&rule.recommendations.length<=20&&rule.recommendations.every(row=>keys(row,['theme','policy_action'])&&identifier(row.theme)&&identifier(row.policy_action))&&new Set(rule.recommendations.map(row=>row.theme)).size===rule.recommendations.length&&rule.onlySourcePolicyAllowed===true&&rule.noExecutionClaims===true;
 return valid?{valid:true,...rule}:{valid:false,recommendations:[]};
}
export function hasStrategyPolicySourceBinding(candidate,rule){
 if(!rule?.valid)return false;
 const wanted=new Map(rule.recommendations.map(row=>[row.theme,row.policy_action]));
 return(candidate.tables??[]).some(table=>{
  const proof=table.provenance;if(proof?.kind!=='SQL_AUTHORIZER_PROVENANCE_V1'||typeof table.sqlHash!=='string'||proof.sqlHash!==table.sqlHash||!Array.isArray(proof.readColumns)||!proof.readColumns.some(read=>read.table===rule.sourceTable&&read.column===rule.actionColumn))return false;
  const bound=(candidate.code??[]).some(step=>{if(step.language!=='sql'||step.executed!==true||typeof step.source!=='string')return false;try{return createHash('sha256').update(validateSelectSql(step.source)).digest('hex')===table.sqlHash;}catch{return false;}});
  return bound&&Array.isArray(table.rows)&&table.rows.length===wanted.size&&table.rows.every(row=>wanted.get(row.theme)===row.policy_action)&&new Set(table.rows.map(row=>row.theme)).size===wanted.size;
 });
}
export function inspectStrategyPolicyClaim(text,rule){
 if(!/^Proposed policy action:/i.test(text))return null;
 const match=/^Proposed policy action:\s*theme\s*=\s*("(?:[^"\\]|\\.)*")\s*;\s*policy_action\s*=\s*("(?:[^"\\]|\\.)*")\s*\.?$/i.exec(text);
 if(!match||!rule?.valid)return{valid:false,theme:null};
 try{const theme=JSON.parse(match[1]),action=JSON.parse(match[2]);return{valid:rule.recommendations.some(row=>row.theme===theme&&row.policy_action===action),theme:identifier(theme)?theme:null};}catch{return{valid:false,theme:null};}
}
