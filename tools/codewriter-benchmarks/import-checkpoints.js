'use strict'
// Upgrade historical capture by OFFLINE replay through the shared driver, never new planning/inference.
const {fs,path,args,read,save,fresh,sha,lock,repo,assert,determinism}=require('./lib')
async function upgrade(input,out){
  fresh(out);fresh(path.join(out,'cases'));const old=read(path.join(input,'manifest.json')),workflowLock=lock();save(path.join(out,'workflow-lock.json'),workflowLock)
  const manifest={schema:'codewriter-benchmarks-suite-v2',id:'codewriter-benchmarks',version:path.basename(out),captureComplete:false,workflowLockSha256:sha(workflowLock),source:{path:input,manifestSha256:sha(fs.readFileSync(path.join(input,'manifest.json'))),method:'offline preparation replay; original first boundary equality verified; no inference'},cases:[]}
  // New process per case: no module-global mutable state shared across cases.
  const {spawnSync}=require('node:child_process')
  for(const c of old.cases){const directory=path.join(out,'cases',c.id);fresh(directory);fs.writeFileSync(path.join(directory,'request.txt'),c.prompt+'\n')
    const source=path.join(input,c.directory,'checkpoint.json');if(sha(fs.readFileSync(source))!==c.checkpointSha256)throw Error('Historical checkpoint changed')
    const child=spawnSync(process.execPath,[__filename,'--checkpoint',source,'--out',directory],{encoding:'utf8',timeout:30000})
    fs.writeFileSync(path.join(directory,'import.log'),child.stdout+child.stderr);if(child.status!==0)throw Error('Offline checkpoint reincarnation failed: '+c.id+' '+child.stderr)
    const file=path.join(directory,'checkpoint.json'),cp=read(file)
    manifest.cases.push({id:c.id,prompt:c.prompt,directory:'cases/'+c.id,status:cp.initial?'writer':'composition-only',checkpointSha256:sha(fs.readFileSync(file))});save(path.join(out,'manifest.json'),manifest)
  }
  manifest.captureComplete=true;save(path.join(out,'manifest.json'),manifest);console.log('Imported',manifest.cases.length,'checkpoints without network/inference')
}
async function one(file,out){const old=read(file);determinism(lock().settings);const {loadVera}=require(path.join(repo,'tools/vera-harness/source-loader'));const {CodewriterBenchmarkEnvironment,codewriterBenchmarks}=loadVera('CodewriterBenchmarks');let cursor=0
  const env=new CodewriterBenchmarkEnvironment()
  env.language=fs.readFileSync(path.join(repo,'entry/src/main/resources/rawfile/vera-skill.txt'),'utf8').replace('{{UI_CATALOG}}',loadVera('VeraUiCatalog').describeCatalogForPrompt()).replace('{{UI_TOOL_NOTE}}\n','')
  env.surfaceGuide=fs.readFileSync(path.join(repo,'entry/src/main/resources/rawfile/vera-surface-skill.txt'),'utf8');env.worldGuide=fs.readFileSync(path.join(repo,'entry/src/main/resources/rawfile/vera-world-skill.txt'),'utf8')
  env.dependency=async(role,input)=>{const row=old.preparation[cursor++];assert.ok(row,'Historical tape exhausted');assert.deepEqual({role,input:require('./lib').packed(input)},{role:row.role,input:row.input});return row.value}
  globalThis.fetch=()=>{throw Error('Network forbidden during checkpoint import')}
  const result=await codewriterBenchmarks(old.id,old.prompt,null,env);assert.equal(cursor,old.preparation.length);assert.deepEqual(require('./lib').packed(result.checkpoint.initial),old.initial);save(path.join(out,'checkpoint.json'),result.checkpoint);save(path.join(out,'import.json'),{historicalCheckpointSha256:sha(fs.readFileSync(file)),dependenciesReplayed:cursor,initialBoundaryIdentical:true})
}
if(require.main===module){const o=args(process.argv.slice(2));(o.checkpoint?one(o.checkpoint,o.out):upgrade(path.resolve(o.input),path.resolve(o.out))).catch(e=>{console.error(e);process.exitCode=1})}
