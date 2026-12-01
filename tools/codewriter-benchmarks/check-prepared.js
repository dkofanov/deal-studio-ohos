'use strict'
const {assert,fs,path,repo,read,packed}=require('./lib')
const {loadVera}=require('../vera-harness/source-loader')
const {CodewriterBenchmarkEnvironment}=loadVera('CodewriterBenchmarks')
const {prepareWriterCheckpoint,resumeWriterCheckpoint,writerBoundary}=loadVera('PreparedCodewriterBenchmark')
const {OperationInput}=loadVera('agent/PreparedOperation')
const {verifyTwice}=require('./frontier')
async function migrate(old){
  const env=new CodewriterBenchmarkEnvironment()
  env.language=fs.readFileSync(path.join(repo,'entry/src/main/resources/rawfile/vera-skill.txt'),'utf8').replace('{{UI_CATALOG}}',loadVera('VeraUiCatalog').describeCatalogForPrompt()).replace('{{UI_TOOL_NOTE}}\n','')
  env.surfaceGuide=fs.readFileSync(path.join(repo,'entry/src/main/resources/rawfile/vera-surface-skill.txt'),'utf8')
  env.worldGuide=fs.readFileSync(path.join(repo,'entry/src/main/resources/rawfile/vera-world-skill.txt'),'utf8')
  let cursor=0
  env.dependency=async(role,input)=>{
    const row=old.preparation[cursor++]
    assert.ok(row,'New preparation dependency: '+role)
    assert.deepEqual(packed({role,input}),packed({role:row.role,input:row.input}),'Preparation diverged at '+(cursor-1))
    return row.value
  }
  const input=Object.assign(new OperationInput(),{prompt:old.prompt})
  const cp=await prepareWriterCheckpoint(old.id,input,env)
  assert.equal(cursor,old.preparation.length,'Unused legacy preparation')
  let deps=0
  env.dependency=async(role)=>{deps++;throw Error('External call before coding: '+role)}
  const probe=await verifyTwice(async (ask,signal)=>{
    env.cancelled=()=>signal.aborted
    env.codeAsk=ask
    return resumeWriterCheckpoint(JSON.parse(JSON.stringify(cp)),env)
  },{boundary:writerBoundary})
  assert.equal(deps,0)
  env.cancelled=()=>false
  cp.frontier=probe.frontier
  cp.compositionOnly=probe.completed
  assert.equal(cp.compositionOnly,old.compositionOnly)
  if(old.initial){const expected=structuredClone(old.initial);expected.request.conversation=null;expected.request.native=null;assert.deepEqual(packed(cp.frontier),[expected])}
  return cp
}
async function main(){
  globalThis.fetch=async()=>{throw Error('Network forbidden')}
  const root=path.join(__dirname,'suites/codewriter-benchmarks-v3'),manifest=read(root+'/manifest.json')
  for(const row of manifest.cases){await migrate(read(path.join(root,row.directory,'checkpoint.json')));console.log('PASS prepared roundtrip/frontier',row.id)}
  const observed=[]
  const parallel=await verifyTwice(async ask=>{
    await Promise.all([ask({id:'a'}),Promise.resolve().then(()=>ask({id:'b'}))])
    observed.push('response supplied')
  })
  assert.deepEqual(parallel.frontier,[{id:'a'},{id:'b'}]);assert.deepEqual(observed,[])
  console.log('PASS complete parallel frontier with responses withheld; no inference')
  // Coder errors/responses are causal: a malformed answer may induce repair, unlike a valid answer.
  const {CodeGenerationResult}=loadVera('codewriter/CodeWriter')
  const induced=await migrate(read(path.join(root,'cases/pt-02-descriptive/checkpoint.json')))
  for(const malformed of [false,true]){
    const env=new CodewriterBenchmarkEnvironment();let calls=0,dependencies=0
    env.dependency=async(role)=>{assert.ok(calls>0);dependencies++;assert.equal(role,'selector');return JSON.stringify(read(path.join(__dirname,'fixtures/selector-answer.json')))}
    env.codeAsk=async()=>{calls++;const result=new CodeGenerationResult();result.text=malformed?'not code':fs.readFileSync(path.join(__dirname,'fixtures/writer-answer.txt'),'utf8');return result}
    await resumeWriterCheckpoint(induced,env)
    assert.ok(calls>=1)
    if(malformed)assert.ok(calls>1,'Malformed coder response must induce ordinary repair/fallback')
  }
  console.log('PASS induced dependencies/repairs occur only after a supplied coder response')
  const {prepareOperation,resumeOperation}=loadVera('agent/PreparedOperation')
  const {benchmarkHost}=loadVera('PreparedCodewriterBenchmark')
  const {OperationController}=loadVera('OperationCancellation')
  const {packPrepared,unpackPrepared}=loadVera('PreparedData')
  const source=fs.readFileSync(path.join(__dirname,'../../docs/examples/shanghai-layover.vera'),'utf8')
  for(const entry of ['editProgram','writeWidget','settleProgram','editSection','runAgent','legacy-program','native-program']){
    const env=new CodewriterBenchmarkEnvironment();env.language='test language';env.codeAsk=async()=>{throw Error('Coding during preparation')}
    env.dependency=async role=>{if(entry==='editSection'&&role==='lookup')return '';throw Error('Unexpected dependency '+role)}
    const input=Object.assign(new OperationInput(),{entry,source:entry==='settleProgram'?'broken':source,prompt:'fixture',change:'Show a count'})
    if(entry==='legacy-program'||entry==='native-program'){
      input.generation=Object.assign(new (loadVera('LlamaEngine').GenerateRequest)(),{systemPrompt:'test language',userPrompt:'a counter',maxTokens:1234})
    }
    if(entry==='editSection'){
      const {Composition,Block}=loadVera('VeraComposition'),{parseSection}=loadVera('agent/AgentCustom')
      const c=new Composition(),b=new Block('custom',new Map(),new Map())
      b.literal=parseSection(fs.readFileSync(path.join(__dirname,'fixtures/writer-answer.txt'),'utf8'));assert.ok(b.literal);c.blocks.push(b);input.composition=c
    }
    if(entry==='runAgent'){
      const old=read(path.join(root,'cases/hf-05-descriptive/checkpoint.json'));input.prompt=old.prompt
      let cursor=old.preparation[0].input.system?.includes('You decide how an app request')?1:0
      env.dependency=async(role,request)=>{
        // Direct agent omits only the optional outer surface classifier (this case is not surface-gated).
        const row=old.preparation[cursor++];assert.deepEqual(packed({role,input:request}),packed({role:row.role,input:row.input}));return row.value
      }
    }
    const prepared=await prepareOperation(input,benchmarkHost(env,new OperationController()))
    const encoded=JSON.stringify(packPrepared(prepared))
    const proof=await verifyTwice(async (ask,signal)=>{env.cancelled=()=>signal.aborted;env.codeAsk=ask;return resumeOperation(unpackPrepared(JSON.parse(encoded)),benchmarkHost(env,new OperationController()))},{boundary:writerBoundary})
    assert.equal(proof.frontier.length,1,entry)
    assert.equal(JSON.stringify(packPrepared(prepared)),encoded,'resume mutated frozen state')
    console.log('PASS operation frontier',entry)
  }
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1})
module.exports={migrate}
