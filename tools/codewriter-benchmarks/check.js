'use strict'
// No network/model calls: real production continuation, recorded smoke fixture and fake transports.
const {fs,path,assert,read,lock,fresh}=require('./lib'),{spawnSync}=require('node:child_process'),os=require('node:os')
if(process.argv[2]==='--child') {
  const job=read(process.argv[3]),requests=[]
  globalThis.fetch=async(url,options)=>{
    const body=JSON.parse(options.body);requests.push({url,body})
    let value
    if(String(url).endsWith('/apply-template'))value={prompt:'native-prefix-exact'}
    else if(String(url).endsWith('/tokenize'))value={tokens:job.overflow?Array(32768).fill(1):[1,2,3]}
    else if(String(url).includes('typesafe'))value=job.verification
    else value={model:job.writer.model,choices:[{message:{content:job.answer},finish_reason:'stop'}],usage:{prompt_tokens:3,completion_tokens:10}}
    return {ok:true,status:200,text:async()=>JSON.stringify(value)}
  }
  require('./production-adapter').execute(job).then(result=>{
    assert.equal(result.checkpointVerified,true)
    if(job.overflow)assert.ok(!requests.some(r=>String(r.url).endsWith('/chat/completions')))
    else assert.ok(requests.some(r=>String(r.url).endsWith('/chat/completions')))
    fs.writeFileSync(path.join(job.directory,'test-requests.json'),JSON.stringify(requests))
  }).catch(e=>{console.error(e);process.exitCode=1})
} else {
  const base=__dirname,cp=read(base+'/suites/codewriter-benchmarks-v4/cases/pt-02-descriptive/checkpoint.json')
  const answer=fs.readFileSync(base+'/fixtures/writer-answer.txt','utf8')
  const verification=read(base+'/fixtures/selector-answer.json')
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'vera-paired-check-'))
  for(const name of ['cloud','local','overflow']) {
    const directory=path.join(temp,name);fresh(directory)
    const writer=read(base+'/writers/'+(name==='cloud'?'cloud':'local')+'-production.json')
    const job={mode:'resume',task:{id:cp.id,prompt:cp.prompt},checkpoint:cp,workflowLock:lock(),writer,directory,answer,verification,overflow:name==='overflow'}
    const file=path.join(temp,name+'.json');fs.writeFileSync(file,JSON.stringify(job))
    const child=spawnSync(process.execPath,[__filename,'--child',file],{encoding:'utf8',timeout:30000})
    assert.equal(child.status,0,child.stderr+'\n'+child.stdout)
    const calls=fs.readFileSync(path.join(directory,'calls.jsonl'),'utf8').trim().split('\n').map(JSON.parse)
    assert.deepEqual(calls[0].request,cp.frontier[0].request)
    assert.ok(calls.some(c=>c.event===(name==='overflow'?'error':'response')))
    if(name!=='cloud')assert.ok(calls.some(c=>c.event==='native-prefix'&&c.text==='native-prefix-exact'))
  }
  const bad=structuredClone(cp);bad.frontier[0].request.prompt='tampered'
  const directory=path.join(temp,'tamper');fresh(directory)
  const file=path.join(temp,'tamper.json');fs.writeFileSync(file,JSON.stringify({mode:'resume',task:{id:cp.id,prompt:cp.prompt},checkpoint:bad,workflowLock:lock(),writer:read(base+'/writers/cloud-production.json'),directory,answer,verification}))
  const child=spawnSync(process.execPath,[__filename,'--child',file],{encoding:'utf8',timeout:30000})
  assert.notEqual(child.status,0,'Modified initial request must fail')
  console.log('PASS offline preparation replay, exact first structured request, common cloud/local continuation, prefix/response/error journaling, capacity rejection without decode, checkpoint tamper rejection; no inference')
}
