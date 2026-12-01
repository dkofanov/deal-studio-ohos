'use strict'
const {fs,path,args,read,save,fresh,lock,sha}=require('./lib'),{spawn}=require('node:child_process')
const options=args(process.argv.slice(2)),out=path.resolve(options.out||''),input=path.resolve(options.requests||'')
if(!options.out||!options.requests)throw Error('capture.js --requests COHORT.json --out NEW_SUITE_DIR')
fresh(out);fresh(path.join(out,'cases'))
const workflowLock=lock();save(path.join(out,'workflow-lock.json'),workflowLock)
const corpus=read(input),tasks=Array.isArray(corpus)?corpus:corpus.rows
if(!Array.isArray(tasks)||new Set(tasks.map(t=>t.id)).size!==tasks.length||tasks.some(t=>!/^[-a-zA-Z0-9_]+$/.test(t.id)||typeof t.prompt!=='string'))throw Error('Invalid requests')
const manifest={schema:'codewriter-benchmarks-suite-v2',id:'codewriter-benchmarks',version:path.basename(out),captureComplete:false,workflowLockSha256:sha(workflowLock),source:{path:input,sha256:sha(fs.readFileSync(input))},cases:[]}
function run(jobFile,logFile) {return new Promise(resolve=>{const fd=fs.openSync(logFile,'wx',0o600);const child=spawn(process.execPath,[path.join(__dirname,'worker.js'),'--job',jobFile],{stdio:['ignore',fd,fd]});fs.closeSync(fd);const timer=setTimeout(()=>{child.kill('SIGTERM');setTimeout(()=>child.kill('SIGKILL'),3000).unref()},300000);child.on('exit',(code,signal)=>{clearTimeout(timer);resolve({code,signal})})})}
;(async()=>{
  for(const task of tasks) {
    const directory=path.join(out,'cases',task.id);fresh(directory)
    fs.writeFileSync(path.join(directory,'request.txt'),task.prompt+'\n')
    const job=path.join(directory,'capture-job.json');save(job,{mode:'capture',task,workflowLock,directory})
    const exit=await run(job,path.join(directory,'capture.log'));save(path.join(directory,'capture-exit.json'),exit)
    const cpFile=path.join(directory,'checkpoint.json')
    if(exit.code!==0||!fs.existsSync(cpFile)) {manifest.cases.push({id:task.id,status:'capture-error'});save(path.join(out,'manifest.json'),manifest);throw Error('Capture failed '+task.id+'; retained partial suite')}
    const checkpoint=read(cpFile)
    manifest.cases.push({id:task.id,prompt:task.prompt,directory:'cases/'+task.id,status:checkpoint.compositionOnly?'composition-only':'writer',checkpointSha256:sha(fs.readFileSync(cpFile))})
    save(path.join(out,'manifest.json'),manifest)
    console.log(task.id,checkpoint.compositionOnly?'composition-only':'writer '+checkpoint.frontier.map(b=>b.scenario).join(','))
  }
  manifest.captureComplete=true;save(path.join(out,'manifest.json'),manifest)
})().catch(error=>{console.error(error);process.exitCode=1})
