'use strict'
// A new baseline; never overwrites legacy checkpoints/source identities.
const {fs,path,read,save,sha,fresh,lock}=require('./lib')
const {migrate}=require('./check-prepared')
async function main(){
  const old=path.join(__dirname,'suites/codewriter-benchmarks-v3'),root=path.join(__dirname,'suites/codewriter-benchmarks-v4')
  require('./lib').determinism(lock().settings)
  fresh(root);fresh(root+'/cases')
  const manifest=read(old+'/manifest.json')
  for(const row of manifest.cases){
    const directory=path.join(root,row.directory);fs.mkdirSync(directory,{recursive:true})
    const checkpoint=await migrate(read(path.join(old,row.directory,'checkpoint.json')))
    save(directory+'/checkpoint.json',checkpoint)
    fs.copyFileSync(path.join(old,row.directory,'request.txt'),directory+'/request.txt')
    save(directory+'/migration.json',{from:'codewriter-benchmarks-v3',checkpointSha256:row.checkpointSha256,method:'Exact dependency-input replay into production prepareOperation; JSON roundtrip; two independent withheld-response frontiers; production prompt parity except new null task fields; no model calls'})
    row.checkpointSha256=sha(fs.readFileSync(directory+'/checkpoint.json'))
  }
  manifest.version='codewriter-benchmarks-v4'
  manifest.source={version:'codewriter-benchmarks-v3',manifestSha256:sha(fs.readFileSync(old+'/manifest.json')),method:'Offline explicit prepared-state migration; legacy files unchanged'}
  const identity=lock();save(root+'/workflow-lock.json',identity);manifest.workflowLockSha256=sha(identity)
  save(root+'/manifest.json',manifest)
}
main().catch(e=>{console.error(e);process.exitCode=1})
