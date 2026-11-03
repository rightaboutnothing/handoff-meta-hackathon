import test from 'node:test';
import assert from 'node:assert/strict';
import {parseUnitSuiteCounters,assessUnitSuiteResult} from '../scripts/verify-unit-suite.mjs';

const counters={tests:4,passed:4,failed:0,cancelled:0,skipped:0};
const footer=(prefix='#',values={})=>{const counts={...counters,...values};return[['tests',counts.tests],['pass',counts.passed],['fail',counts.failed],['cancelled',counts.cancelled],['skipped',counts.skipped]].map(([name,value])=>prefix+' '+name+' '+value).join('\n')+'\n';};

test('unit verifier parses the Node spec summary that the original TAP-only wrapper missed',()=>{
  assert.deepEqual(parseUnitSuiteCounters('✔ authored unit (1ms)\n'+footer('ℹ')+'ℹ duration_ms 12\n'),counters);
});

test('unit verifier parses forced TAP counters and ignores ordinary test lines and other totals',()=>{
  const output='TAP version 13\n1..4\n# Subtest: authored unit\nok 1 - authored unit\n# suites 0\n'+footer()+'# todo 0\n# duration_ms 12\n';
  assert.deepEqual(parseUnitSuiteCounters(output),counters);assert.equal(Object.isFrozen(parseUnitSuiteCounters(output)),true);
});

test('unit verifier normalizes ANSI decoration, variation selectors and CRLF safely',()=>{
  for(const prefix of ['#','ℹ','ℹ️']){const colored=footer(prefix).split('\n').map(line=>'\u001b[36m'+line+'\u001b[0m').join('\r\n');assert.deepEqual(parseUnitSuiteCounters(colored),counters);}
});

test('unit verifier rejects missing counters instead of inventing numeric failures',()=>{
  for(const output of ['',footer().replace('# skipped 0\n',''),'# tests 4\n# pass 4\n'])assert.throws(()=>parseUnitSuiteCounters(output),{code:'COUNTERS_MISSING'});
  const outcome=assessUnitSuiteResult({status:0,stdout:'No reporter summary.\n',stderr:''});assert.deepEqual(outcome,{status:'FAIL',counts:null,error:'COUNTERS_MISSING'});assert.equal(JSON.stringify(outcome).includes('-1'),false);
});

test('unit verifier rejects malformed, negative, fractional and unsafe counter values',()=>{
  for(const value of ['-1','1.5','NaN','Infinity','01','9007199254740992','4 extra'])assert.throws(()=>parseUnitSuiteCounters(footer().replace('# tests 4','# tests '+value)),{code:'COUNTERS_MALFORMED'});
  assert.throws(()=>parseUnitSuiteCounters(null),{code:'COUNTERS_MALFORMED'});
});

test('unit verifier rejects duplicate, conflicting and mixed-format summaries',()=>{
  assert.throws(()=>parseUnitSuiteCounters(footer()+'# tests 4\n'),{code:'COUNTERS_DUPLICATE'});
  assert.throws(()=>parseUnitSuiteCounters(footer()+'# tests 5\n'),{code:'COUNTERS_CONFLICTING'});
  assert.throws(()=>parseUnitSuiteCounters(footer().replace('# skipped','ℹ skipped')),{code:'COUNTERS_CONFLICTING'});
});

test('unit verifier rejects internally inconsistent final accounting',()=>{
  for(const values of [{tests:5},{failed:1},{passed:3}])assert.throws(()=>parseUnitSuiteCounters(footer('#',values)),{code:'COUNTERS_INCONSISTENT'});
});

test('unit verifier distinguishes a genuine failing suite from unavailable counters',()=>{
  const counts={tests:4,passed:3,failed:1,cancelled:0,skipped:0},outcome=assessUnitSuiteResult({status:1,stdout:footer('#',counts),stderr:''});
  assert.deepEqual(outcome,{status:'FAIL',counts,error:'UNIT_SUITE_FAILED'});assert.notEqual(outcome.error,'COUNTERS_MISSING');
});

test('unit verifier requires a clean process exit and complete all-pass counters',()=>{
  const output=footer();assert.deepEqual(assessUnitSuiteResult({status:0,stdout:output,stderr:''}),{status:'PASS',counts:counters});
  for(const result of [{status:1},{status:null,signal:'SIGTERM'},{status:0,error:{code:'SYNTHETIC_PROCESS_ERROR'}},{status:null,error:{code:'ETIMEDOUT'}}])assert.equal(assessUnitSuiteResult({...result,stdout:output,stderr:''}).error,'UNIT_SUITE_FAILED');
  for(const values of [{passed:3,cancelled:1},{passed:3,skipped:1},{tests:0,passed:0}])assert.equal(assessUnitSuiteResult({status:0,stdout:footer('#',values),stderr:''}).error,'UNIT_SUITE_FAILED');
});
