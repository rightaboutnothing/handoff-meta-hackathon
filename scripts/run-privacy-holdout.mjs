import {runPrivacyHoldout} from '../src/evaluation/privacy-holdout-runner.mjs';
const args=process.argv.slice(2);let runId;
if(args.length){if(args.length!==2||args[0]!=='--run-id'){console.error('Use --run-id <timestamp-privacy-holdout> to resume a saved local holdout.');process.exit(1);}runId=args[1];}
try{const report=await runPrivacyHoldout({runId});console.log(JSON.stringify({runId:report.runId,status:report.status,cloudCalls:0,spendUsd:0,stage7:'NOT_REASSESSED',report:'results/'+report.runId+'/report.json',summary:'results/'+report.runId+'/summary.md'}));}
catch(error){const code=/^[A-Z][A-Z_0-9]{0,79}$/.test(error?.code??'')?error.code:'LOCAL_HOLDOUT_UNAVAILABLE';console.error('The local privacy holdout stopped safely ('+code+'). Check metadata-only progress; no private content or credentials are printed.');process.exitCode=1;}
