'use strict'
// Exercise actual device ETS adapter in a host simulation. No phone/native API validation claimed.
const {fs,path,assert,repo,read,sha}=require('./lib')
const {loadVera}=require(path.join(repo,'tools/vera-harness/source-loader'))
const cp=read(path.join(__dirname,'suites/codewriter-benchmarks-v4/cases/pt-02-descriptive/checkpoint.json'))
const answer=fs.readFileSync(path.join(__dirname,'fixtures/writer-answer.txt'),'utf8'),selector=JSON.stringify(read(path.join(__dirname,'fixtures/selector-answer.json')))
const skill=name=>fs.readFileSync(path.join(repo,'entry/src/main/resources/rawfile',name),'utf8')
let writerCalls=0,results=[],errors=[],native=[]
const fakeMgr={getRawFileContent:async name=>new Uint8Array(Buffer.from(name==='codewriter-benchmarks-identity.txt'?'fixture-source':skill(name)))}
// LlamaEngine rawfile decoder uses TextDecoder through ArkTS util.
globalThis.__veraModules={'@kit.ArkTS':{util:{TextDecoder:{create:()=>({decodeToString:bytes=>Buffer.from(bytes).toString('utf8')})}}}}
globalThis.__veraHttp=()=>({destroy(){},async request(url,options){
  native.push(url);const body=JSON.parse(options.extraData);let value={}
  if(url.endsWith('/job'))value={prepared:structuredClone(cp),sourceIdentity:'fixture-source'}
  else if(url.endsWith('/writer')){writerCalls++;assert.equal(body.verified,true);if(writerCalls===1){const {checkpointValue}=loadVera('CodewriterBenchmarks');assert.deepEqual(checkpointValue(body.request),cp.frontier[0].request);assert.deepEqual(checkpointValue(body.rendered),cp.frontier[0].rendered)}value={text:answer,finishReason:'stop',holeBodies:null}}
  else if(url.endsWith('/dependency')){assert.ok(writerCalls>0,'No fresh planning during reconstruction');assert.equal(body.role,'selector');value={value:selector}}
  else if(url.endsWith('/result'))results.push(body)
  else if(url.endsWith('/error'))errors.push(body)
  else throw Error('Unexpected request '+url)
  return {responseCode:200,result:JSON.stringify(value)}
}})
;(async()=>{
  const {runCodewriterBenchmarksDevice}=loadVera('CodewriterBenchmarksDevice')
  const base='http://127.0.0.1:28417/'+'a'.repeat(48)
  await runCodewriterBenchmarksDevice(base,fakeMgr)
  assert.deepEqual(errors,[]);assert.equal(results.length,1);assert.equal(results[0].checkpointVerified,true);assert.ok(writerCalls>0)
  await assert.rejects(runCodewriterBenchmarksDevice('http://evil.example:80/'+'a'.repeat(48),fakeMgr),/loopback/)
  console.log('PASS actual device ETS adapter in host simulation: shared checkpoint reconstruction, exact first request, device-local workflow execution, transport relay, results and endpoint guard; no device/build/inference')
})().catch(e=>{console.error(e);process.exitCode=1})
