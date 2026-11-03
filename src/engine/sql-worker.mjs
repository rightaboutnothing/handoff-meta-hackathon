/** Trusted SQL worker. No generated source code, extensions or shell execution. */
import {executeSqlInMemory,SQL_LIMITS} from './sql-policy.mjs';
import {fileURLToPath} from 'node:url';import path from 'node:path';
import net from 'node:net';import tls from 'node:tls';import http from 'node:http';import https from 'node:https';import dgram from 'node:dgram';import dns from 'node:dns';import child from 'node:child_process';import {syncBuiltinESMExports} from 'node:module';
const deny=()=>{throw Object.assign(Error('ENGINE_SANDBOX_CAPABILITY_DENIED'),{code:'ENGINE_SANDBOX_CAPABILITY_DENIED'});};
export function installSqlWorkerFences(dependencies={net,tls,http,https,dgram,dns,child,global:globalThis,sync:syncBuiltinESMExports}){
 const {net:network,tls:secure,http:web,https:secureWeb,dgram:datagram,dns:nameservice,child:processes,global:globals,sync}=dependencies;
 for(const[owner,names]of [[network,['connect','createConnection','createServer']],[secure,['connect','createServer']],[web,['request','get','createServer']],[secureWeb,['request','get','createServer']],[datagram,['createSocket']],[nameservice,['lookup','resolve','resolve4','resolve6','reverse']],[nameservice.promises,['lookup','resolve','resolve4','resolve6','reverse']],[processes,['spawn','spawnSync','exec','execSync','execFile','execFileSync','fork']]])for(const name of names)if(typeof owner[name]==='function')owner[name]=deny;
 network.Socket.prototype.connect=deny;network.Server.prototype.listen=deny;globals.fetch=async()=>deny();globals.WebSocket=class{constructor(){deny();}};sync();
}
async function main(){installSqlWorkerFences();let input='',bytes=0;for await(const chunk of process.stdin){bytes+=chunk.length;if(bytes>SQL_LIMITS.maxInputBytes+SQL_LIMITS.maxSqlBytes+4096)throw Object.assign(Error('ENGINE_SANDBOX_INPUT_LIMIT'),{code:'ENGINE_SANDBOX_INPUT_LIMIT'});input+=chunk.toString('utf8');}const request=JSON.parse(input),result=executeSqlInMemory({...request,trustedSourceTransport:true});process.stdout.write(JSON.stringify(result));}
// Direct invocation only; importing the file does not alter the parent process.
if(process.argv[1]&&path.resolve(fileURLToPath(import.meta.url))===path.resolve(process.argv[1]))main().catch(error=>{process.stdout.write(JSON.stringify({status:'error',code:/^ENGINE_[A-Z0-9_]+$/.test(error.code??'')?error.code:'ENGINE_SANDBOX_EXECUTION_FAILED'}));process.exitCode=1;});
