/** Evaluation processes may use already-provided environment credentials, but
 * must never open a dotenv file. The ordinary application keeps its loader. */
export function loadEnvironmentFileUnlessProcessOnly(loader,options,{environment=process.env}={}){
 if(typeof loader!=='function')throw Object.assign(Error('ENVIRONMENT_LOADER_REQUIRED'),{code:'ENVIRONMENT_LOADER_REQUIRED'});
 if(environment.HANDOFF_ENV_SOURCE==='process-only')return{source:'process-only',dotenvRead:false};
 loader(options);return{source:'dotenv',dotenvRead:true};
}
