'use strict'
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict')
const repo = path.resolve(process.env.VERA_REPO_ROOT || path.join(__dirname,'../..'))
const sha = value => crypto.createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : stable(value)).digest('hex')
function packed(value) {
  if (value === undefined) return {$undefined:true}
  if (value instanceof Map) return {$map:[...value].map(([k,v])=>[packed(k),packed(v)])}
  if (Array.isArray(value)) return value.map(packed)
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k=>[k,packed(value[k])]))
  return value
}
function stable(value) { return JSON.stringify(packed(value)) }
function save(file, value) { fs.writeFileSync(file, JSON.stringify(value,null,2)+'\n',{mode:0o600}) }
function read(file) { return JSON.parse(fs.readFileSync(file,'utf8')) }
function append(file,value) { fs.appendFileSync(file,JSON.stringify(value)+'\n',{mode:0o600}) }
function fresh(dir) { fs.mkdirSync(dir,{recursive:false,mode:0o700}) }
function args(argv) {
  const out={}
  for(let i=0;i<argv.length;i++) {const k=argv[i];if(!k.startsWith('--')||out[k.slice(2)]!==undefined)throw Error('Invalid/duplicate option '+k);const v=argv[++i];if(!v||v.startsWith('--'))throw Error('Missing value for '+k);out[k.slice(2)]=v}
  return out
}
function lock() {
  const files=[]
  function scan(dir) {for(const e of fs.readdirSync(path.join(repo,dir),{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))) {const f=path.join(dir,e.name);if(e.isDirectory())scan(f);else if(e.name.endsWith('.ets'))files.push({path:f,sha256:sha(fs.readFileSync(path.join(repo,f)))})}}
  scan('entry/src/main/ets/vera')
  for(const f of ['entry/src/main/ets/entryability/EntryAbility.ets','entry/src/main/ets/components/LaunchTrust.ets','entry/src/main/ets/pages/GeneratePage.ets'])files.push({path:f,sha256:sha(fs.readFileSync(path.join(repo,f)))})
  for(const name of ['vera-skill.txt','vera-surface-skill.txt','vera-world-skill.txt']) {const f='entry/src/main/resources/rawfile/'+name;files.push({path:f,sha256:sha(fs.readFileSync(path.join(repo,f)))})}
  for(const f of ['tools/vera-harness/source-loader.js','tools/vera-harness/src/VeraSdkIndex.ts','tools/vera-harness/writer-transport.js'])files.push({path:f,sha256:sha(fs.readFileSync(path.join(repo,f)))})
  const engineFiles=['lib.js','production-adapter.js','writer.js','checks.js','run.js','worker.js','capture.js','device.js','validate-writer.js','codewriter-benchmarks.js','frontier.js'].map(f=>({path:f,sha256:sha(fs.readFileSync(path.join(__dirname,f)))}))
  return {schema:'vera-writer-workflow-lock-v1',files,engineFiles,settings:{epoch:1767268800000,timezone:'UTC',randomSeed:324508639,temperature:0,planningModel:'deepseek-flash',selectorModel:'jev-latest',search:false,deviceLookup:false,personAnswer:null,route:'buildScreen',widget:false}}
}
function verifyLock(expected) {assert.deepEqual(lock(),expected,'Workflow implementation/settings changed; create a new suite, do not recapture silently')}
function determinism(settings) {
  process.env.TZ=settings.timezone
  const RealDate=Date
  function FixedDate(...args) {if(!new.target)return new RealDate(settings.epoch).toString();return Reflect.construct(RealDate,args.length?args:[settings.epoch],new.target)}
  Object.setPrototypeOf(FixedDate,RealDate);FixedDate.prototype=RealDate.prototype;FixedDate.now=()=>settings.epoch;globalThis.Date=FixedDate
  let seed=settings.randomSeed
  Math.random=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return(seed>>>0)/4294967296}
}
async function post(url,body,key,signal,timeoutMs=120000) {
  const response=await fetch(url,{method:'POST',redirect:'error',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(timeoutMs)]):AbortSignal.timeout(timeoutMs),headers:{'Content-Type':'application/json',...(key?{Authorization:'Bearer '+key}:{})},body:JSON.stringify(body)})
  const text=await response.text()
  let value;try{value=JSON.parse(text)}catch{value={raw:text}}
  if(!response.ok)throw Object.assign(Error('HTTP '+response.status+' '+JSON.stringify(value).slice(0,600)),{status:response.status,response:value})
  return value
}
function key(name) {if(!process.env[name])throw Error('Missing '+name);return process.env[name]}
function deepseekBody(system,user,budget,thinking,json=false) {return {model:'deepseek-flash',stream:false,temperature:0,max_tokens:budget,thinking:{type:thinking?'enabled':'disabled'},...(thinking?{reasoning_effort:'low'}:{}),...(json?{response_format:{type:'json_object'}}:{}),messages:[{role:'system',content:system},{role:'user',content:user}]}}
async function dependency(role,input,signal) {
  if(role==='plan'||role==='content') {
    const body=deepseekBody(input.system,input.user,input.budget,input.thinking,input.json)
    const wire=await post('https://api.deepseek.com/chat/completions',body,key('ARKESTR_API_KEY'),signal)
    if(typeof wire.choices?.[0]?.message?.content!=='string')throw Error('Invalid cloud dependency response')
    return {value:wire.choices[0].message.content,wire}
  }
  if(role==='selector') {const wire=await post('https://api.typesafe.ai/v1/systemone',JSON.parse(input.body),key('TYPESAFE_API_KEY'),signal,30000);return {value:JSON.stringify(wire),wire}}
  if(role==='lookup')return {value:'',wire:null}
  if(role==='person')return {value:null,wire:null}
  throw Error('Unsupported dependency '+role)
}
module.exports={fs,path,assert,repo,sha,stable,packed,save,read,append,fresh,args,lock,verifyLock,determinism,post,key,deepseekBody,dependency}
