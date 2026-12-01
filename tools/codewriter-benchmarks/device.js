'use strict'
// Device runs ETS workflow. This authenticated loopback relay only supplies IO and journals.
const {fs,path,args,read,save,fresh,sha,verifyLock,dependency,repo}=require('./lib')
const http=require('node:http'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process')
const {makeWriter}=require('./writer')
function sourceIdentity(lock){return sha(lock.files.filter(f=>f.path.endsWith('.ets')||f.path.includes('/rawfile/')))}
async function device(options){
  const file=path.resolve(options.suite),root=path.dirname(file),suite=read(file),lock=read(path.join(root,'workflow-lock.json'))
  verifyLock(lock)
  if(!suite.captureComplete||sha(lock)!==suite.workflowLockSha256)throw Error('Incomplete or modified suite')
  const identity=sourceIdentity(lock)
  if(options.prepare==='1'){
    const target=path.join(repo,'entry/src/main/resources/rawfile/codewriter-benchmarks-identity.txt')
    fs.writeFileSync(target,identity+'\n');console.log('Prepared device build identity:',target,'\nBuild/update the app from this checkout before --target device. No build/install was performed.');return
  }
  if(!options.writer||!options.out||!options.hdc)throw Error('Device: --suite MANIFEST --writer CONFIG --out NEW_DIR --hdc /explicit/hdc [--case ID]')
  const writer=read(path.resolve(options.writer));require('./validate-writer').validateWriter(writer)
  if(writer.transport==='local'){
    const response=await fetch(writer.endpoint.replace(/\/v1\/?$/,'')+'/props',{signal:AbortSignal.timeout(10000)})
    if(!response.ok)throw Error('Local props HTTP '+response.status)
    const props=await response.json()
    if(props.model_alias!==writer.model||props.total_slots!==1||props.default_generation_settings?.n_ctx!==writer.contextTokens)throw Error('Local model/slot/context mismatch')
  }
  const out=path.resolve(options.out);fresh(out);fresh(path.join(out,'cases'))
  const cases=suite.cases.filter(c=>!options.case||c.id===options.case)
  if(!cases.length)throw Error('No matching cases')
  const hdc=(...a)=>{const r=spawnSync(options.hdc,a,{encoding:'utf8'});if(r.status!==0)throw Error('hdc failed: '+r.stderr);return r.stdout}
  // Only additive loopback reverse forwarding. No force-stop/uninstall/project mutation.
  const token=crypto.randomBytes(24).toString('hex'),port=Number(options.port||28417)
  if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid relay port')
  let current=null,resolveCase=null,rejectCase=null,closing=false
  const server=http.createServer(async(req,res)=>{
    try{
      if(req.method!=='POST'||!req.url.startsWith('/'+token+'/')){res.writeHead(404);res.end();return}
      let text='';for await(const chunk of req){text+=chunk;if(Buffer.byteLength(text)>12*1024*1024)throw Error('Request too large')}
      const body=JSON.parse(text),route=req.url.slice(token.length+2)
      if(!current||closing)throw Error('No active device case')
      let result={}
      if(route==='job')result=current.checkpoint.schema==='codewriter-prepared-checkpoint-v1'?{prepared:current.checkpoint,sourceIdentity:identity}:{checkpoint:current.checkpoint,sourceIdentity:identity}
      else if(route==='dependency'){
        // Shared device driver rejects live dependencies until after reconstruction; result boundaries are also checked by this relay.
        const reply=await dependency(body.role,body.input);require('./lib').append(path.join(current.directory,'dependencies.jsonl'),{...body,...reply});result={value:reply.value}
      }else if(route==='writer'){
        // Never trust the device flag alone: compare complete first boundary here as well.
        const {checkpointValue}=require(path.join(repo,'tools/vera-harness/source-loader')).loadVera('CodewriterBenchmarks')
        const {codeScenario}=require(path.join(repo,'tools/vera-harness/source-loader')).loadVera('codewriter/CodeWriter')
        const actual={request:checkpointValue(body.request),rendered:checkpointValue(body.rendered),scenario:codeScenario(body.request)}
        const frontier=current.checkpoint.frontier||[current.checkpoint.initial]
        if(current.frontierIndex<frontier.length){
          require('node:assert/strict').deepEqual(actual,frontier[current.frontierIndex++])
          if(current.frontierIndex===frontier.length){current.verified=true;save(path.join(current.directory,'checkpoint-use.json'),{verified:true,frontierSha256:sha(frontier)});current.releaseFrontier()}
          await current.frontierReady
        }else if(!current.verified)throw Error('Unverified initial frontier')
        result=await current.transport(body.rendered,body.request)
      }else if(route==='result'){
        if(current.checkpoint.compositionOnly&&body.checkpointVerified)current.verified=true
        if(!current.verified||!body.checkpointVerified)throw Error('Unverified device result')
        fs.writeFileSync(path.join(current.directory,'program.vera'),body.source);save(path.join(current.directory,'result.json'),{...body,source:undefined,writer:writer.id,device:true});save(path.join(current.directory,'checks.json'),require('./checks').evaluate(body.source,current.checkpoint.id,repo));save(path.join(current.directory,'exit.json'),{code:0,signal:null});resolveCase()
      }else if(route==='error'){save(path.join(current.directory,'worker-error.json'),body);save(path.join(current.directory,'exit.json'),{code:1,signal:null});rejectCase(Error(body.error))}
      else throw Error('Unknown device operation')
      res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(result))
    }catch(error){res.writeHead(400,{'Content-Type':'application/json'});res.end(JSON.stringify({error:error.message}))}
  })
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve)})
  save(path.join(out,'configuration.json'),{schema:'codewriter-benchmarks-run-v2',target:'device',suiteFile:file,suiteSha256:sha(fs.readFileSync(file)),workflowLockSha256:sha(lock),writers:[writer],cases:cases.map(c=>c.id),startedAt:new Date().toISOString()})
  try{
    const devices=hdc('list','targets').trim().split(/\r?\n/).filter(Boolean)
    if(devices.length!==1||devices[0].includes('Empty'))throw Error('Device benchmark requires exactly one connected phone')
    hdc('rport','tcp:'+port,'tcp:'+port)
    for(const c of cases){const cpFile=path.join(root,c.directory,'checkpoint.json');if(sha(fs.readFileSync(cpFile))!==c.checkpointSha256)throw Error('Modified checkpoint');const dir=path.join(out,'cases',c.id);fresh(dir);const directory=path.join(dir,writer.id);fresh(directory)
      const abort=new AbortController();let releaseFrontier;const frontierReady=new Promise(resolve=>{releaseFrontier=resolve})
      current={checkpoint:read(cpFile),directory,verified:false,frontierIndex:0,frontierReady,releaseFrontier,transport:makeWriter(writer,directory,abort.signal)}
      let timer
      try{await new Promise((resolve,reject)=>{resolveCase=resolve;rejectCase=reject;timer=setTimeout(()=>{abort.abort();reject(Error('Device case deadline'))},600000);hdc('shell','aa','start','-a','EntryAbility','-b','com.vera.probe.dyn','--ps','codewriterBenchmarks','http://127.0.0.1:'+port+'/'+token)})}finally{clearTimeout(timer)}
      require('./report').report(out);console.log(c.id,writer.id,'device complete')
    }
    save(path.join(out,'completed.json'),{endedAt:new Date().toISOString()})
  }catch(error){save(path.join(out,'runner-error.json'),{error:error.message});throw error}
  finally{closing=true;server.close();try{hdc('rport','rm','tcp:'+port,'tcp:'+port)}catch(error){console.error(error.message)}}
}
if(require.main===module)device(args(process.argv.slice(2))).catch(e=>{console.error(e);process.exitCode=1})
module.exports={device,sourceIdentity}
