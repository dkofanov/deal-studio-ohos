'use strict'
// Reconstructs preparation by exact dependency replay, then lets the original ETS call stack continue.
// No planning/assembly/checking/retry implementation is copied here.
const {fs,path,assert,repo,stable,packed,sha,save,append,determinism,dependency,post,key,deepseekBody}=require('./lib')
async function execute({mode,task,workflowLock,checkpoint,writer,directory,signal}) {
  determinism(workflowLock.settings)
  const {loadVera}=require(path.join(repo,'tools/vera-harness/source-loader'))
  const {createCodeAsk,codeScenario}=loadVera('codewriter/CodeWriter')
  const {renderProductionCode,decodeProductionCode}=loadVera('codewriter/CodeWriterTemplates')
  const {codewriterBenchmarks,CodewriterBenchmarkEnvironment}=loadVera('CodewriterBenchmarks')
  const environment=new CodewriterBenchmarkEnvironment()
  environment.cancelled=()=>Boolean(signal?.aborted)
  environment.language=fs.readFileSync(path.join(repo,'entry/src/main/resources/rawfile/vera-skill.txt'),'utf8').replace('{{UI_CATALOG}}',loadVera('VeraUiCatalog').describeCatalogForPrompt()).replace('{{UI_TOOL_NOTE}}\n','')
  environment.surfaceGuide=fs.readFileSync(path.join(repo,'entry/src/main/resources/rawfile/vera-surface-skill.txt'),'utf8')
  environment.worldGuide=fs.readFileSync(path.join(repo,'entry/src/main/resources/rawfile/vera-world-skill.txt'),'utf8')
  const started=performance.now();let firstCallMs=null,calls=0
  environment.dependency=async(role,input)=>{
    const begin=performance.now()
    try {const reply=await dependency(role,input,signal);append(path.join(directory,'dependencies.jsonl'),{role,input:packed(input),...reply,ms:performance.now()-begin});return reply.value}
    catch(error){append(path.join(directory,'dependencies.jsonl'),{role,input:packed(input),error:error.message,ms:performance.now()-begin});throw error}
  }
  environment.verified=(boundary,count)=>{firstCallMs=performance.now();save(path.join(directory,'checkpoint-use.json'),{id:checkpoint.id,initialSha256:boundary?sha(boundary):null,verified:true,compositionOnly:boundary===null,preparationReplayed:count})}
  environment.observe=(event,value)=>append(path.join(directory,event+'s.jsonl'),value)
  const transport=require('./writer').makeWriter(writer,directory,signal)
  environment.codeAsk=createCodeAsk(writer?.id||'capture',renderProductionCode,async(rendered,request)=>{calls++;return transport(rendered,request)},decodeProductionCode)
  let execution,error=null
  async function preparedExecution(){
    const {resumeWriterCheckpoint,writerBoundary}=loadVera('PreparedCodewriterBenchmark')
    const {verifyTwice}=require('./frontier')
    const liveDependency=environment.dependency,writerAsk=environment.codeAsk
    let supplied=false,fatal=''
    environment.dependency=async(role,input)=>{fatal='External dependency before coder response: '+role;throw Error(fatal)}
    const proof=await verifyTwice(async (ask,probeSignal)=>{
      environment.codeAsk=ask
      environment.cancelled=()=>probeSignal.aborted||Boolean(signal?.aborted)
      return resumeWriterCheckpoint(checkpoint,environment)
    },{boundary:writerBoundary})
    if(fatal)throw Error(fatal)
    assert.deepEqual(packed(proof.frontier),packed(checkpoint.frontier),'Complete initial frontier differs')
    assert.equal(proof.completed,checkpoint.compositionOnly,'Composition-only classification differs')
    environment.cancelled=()=>Boolean(signal?.aborted)
    environment.verified(proof.frontier[0]||null,0)
    let index=0,release
    const barrier=new Promise(resolve=>{release=resolve})
    if(checkpoint.frontier.length===0)release()
    environment.dependency=async(role,input)=>{
      if(!supplied){fatal='External dependency before coder response: '+role;throw Error(fatal)}
      return liveDependency(role,input)
    }
    environment.codeAsk=async request=>{
      if(index<checkpoint.frontier.length){
        try{assert.deepEqual(packed(writerBoundary(request)),packed(checkpoint.frontier[index++]))}catch(error){fatal='Actual initial frontier differs';throw error}
        if(index===checkpoint.frontier.length)release()
      }else if(!supplied){fatal='Unexpected request outside initial frontier';throw Error(fatal)}
      await barrier
      const answer=await writerAsk(request)
      supplied=true
      return answer
    }
    const outcome=await resumeWriterCheckpoint(checkpoint,environment)
    if(fatal)throw Error(fatal)
    assert.equal(index,checkpoint.frontier.length,'Initial frontier not exhausted')
    return {outcome,verified:true}
  }
  async function capturePrepared(){
    const {prepareWriterCheckpoint,resumeWriterCheckpoint,writerBoundary}=loadVera('PreparedCodewriterBenchmark')
    const {OperationInput}=loadVera('agent/PreparedOperation')
    const input=Object.assign(new OperationInput(),task.operation||{entry:'buildScreen',prompt:task.prompt})
    const frozen=await prepareWriterCheckpoint(task.id,input,environment)
    let fatal=''
    environment.dependency=async role=>{fatal='Unfinished preparation before coding: '+role;throw Error(fatal)}
    const proof=await require('./frontier').verifyTwice(async (ask,probeSignal)=>{environment.codeAsk=ask;environment.cancelled=()=>probeSignal.aborted||Boolean(signal?.aborted);return resumeWriterCheckpoint(frozen,environment)},{boundary:writerBoundary})
    if(fatal)throw Error(fatal)
    frozen.frontier=proof.frontier;frozen.compositionOnly=proof.completed
    return {checkpoint:frozen}
  }
  try{execution=mode==='capture'?await capturePrepared():checkpoint?.schema==='codewriter-prepared-checkpoint-v1'?await preparedExecution():await codewriterBenchmarks(task.id,task.prompt,checkpoint,environment)}
  catch(e){if(mode==='capture'||firstCallMs===null)throw e;error=e.message;execution={outcome:null,verified:true}}
  if(mode==='capture')return {checkpoint:execution.checkpoint}
  const outcome=execution.outcome,firstVerified=execution.verified
  const agent=outcome?.agent,source=agent?.composed?.source||agent?.source||''
  fs.writeFileSync(path.join(directory,'program.vera'),source)
  const result={id:task.id,writer:writer.id,checkpointVerified:firstVerified,served:Boolean(agent?.vbc2),route:outcome?.kind||'error',error,note:agent?.note||outcome?.reason||'',errors:agent?.errors||'',writerCalls:calls,
    reconstructionAndRunMs:performance.now()-started,continuationMs:firstCallMs===null?0:performance.now()-firstCallMs,custom:agent?.custom?{attempts:agent.custom.attempts,failed:agent.custom.failed,missed:agent.custom.missed}:null}
  save(path.join(directory,'result.json'),result)
  return result
}
module.exports={execute}
