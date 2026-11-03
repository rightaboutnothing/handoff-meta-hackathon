import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {scanArmav2ProtectedIndex} from '../src/evaluation/armav2-protected.mjs';

if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(fileURLToPath(import.meta.url))){
 const result=await scanArmav2ProtectedIndex();
 // Counts and fixed status/error codes only. No source text, matched value,
 // filename, arbitrary child-process output or private path is printed.
 console.log(JSON.stringify(result));if(result.status!=='PASS')process.exitCode=1;
}
