'use strict'
// Independent JSON resumes, entire frontier, no network/model/preparation calls.
const {fs,path,assert,read,sha,verifyLock,determinism,repo,args,packed}=require('./lib'),{spawnSync}=require('node:child_process')
async function child(checkpoint){
  const lock=read(path.join(__dirname,'suites/codewriter-benchmarks-v4/workflow-lock.json'));determinism(lock.settings)
  globalThis.fetch=()=>{throw Error('Network forbidden')}
  const {loadVera}=require(path.join(repo,'tools/vera-harness/source-loader'))
  const {CodewriterBenchmarkEnvironment}=loadVera('CodewriterBenchmarks')
  const {resumeWriterCheckpoint,writerBoundary}=loadVera('PreparedCodewriterBenchmark')
  const env=new CodewriterBenchmarkEnvironment()
  env.dependency=async role=>{throw Error('Unexpected pre-response dependency '+role)}
  const proof=await require('./frontier').verifyTwice(async (ask,signal)=>{
    env.cancelled=()=>signal.aborted
    env.codeAsk=ask
    return resumeWriterCheckpoint(JSON.parse(JSON.stringify(checkpoint)),env)
  },{boundary:writerBoundary})
  assert.deepEqual(packed(proof.frontier),packed(checkpoint.frontier))
  assert.equal(proof.completed,checkpoint.compositionOnly)
}
if(require.main===module){const o=args(process.argv.slice(2));if(o.checkpoint)child(read(o.checkpoint)).catch(e=>{console.error(e);process.exitCode=1})
else{
  const root=path.join(__dirname,'suites/codewriter-benchmarks-v4'),m=read(root+'/manifest.json');verifyLock(read(root+'/workflow-lock.json'));assert.equal(m.captureComplete,true)
  for(const c of m.cases){const file=path.join(root,c.directory,'checkpoint.json');assert.equal(sha(fs.readFileSync(file)),c.checkpointSha256);const r=spawnSync(process.execPath,[__filename,'--checkpoint',file],{encoding:'utf8',timeout:30000});assert.equal(r.status,0,c.id+' '+r.stderr);console.log('PASS',c.id,c.status)}
  console.log('PASS all prepared states roundtrip/resume with exact complete frontier and no model calls')
}}
