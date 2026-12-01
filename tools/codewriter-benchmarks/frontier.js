'use strict'
// Probe with ALL coder responses withheld. No sibling is cancelled/serialized to find a convenient first request.
const assert=require('node:assert/strict')
const turn=()=>new Promise(resolve=>setImmediate(resolve))
async function probe(start,{boundary=x=>structuredClone(x),cancel=()=>{},timeoutMs=5000}={}) {
  const requests=[],pending=[],controller=new AbortController()
  let settled=false,value,error
  const ask=async request=>{
    const id=requests.length
    requests.push({id,boundary:boundary(request)})
    return new Promise((resolve,reject)=>pending.push({resolve,reject}))
  }
  const running=Promise.resolve().then(()=>start(ask,controller.signal)).then(result=>{settled=true;value=result},e=>{settled=true;error=e})
  // Supported production resumes have no detached timers: local checks are synchronous and every external dependency
  // must be tracked/rejected by start's environment. Yield through the host queue, not a race against one first call.
  const deadline=performance.now()+timeoutMs
  let previous=-1,stable=0
  while(!settled&&stable<3){
    if(performance.now()>deadline)throw Error('Frontier probe deadline')
    await turn()
    if(requests.length===previous)stable++;else{previous=requests.length;stable=0}
  }
  if(error)throw error
  if(!settled&&!pending.length)throw Error('Resume stalled before coding: unfinished preparation or untracked work')
  const frontier=requests.map(row=>row.boundary)
  controller.abort()
  cancel()
  pending.forEach(p=>p.reject(Object.assign(Error('Frontier probe complete'),{name:'OperationCancelledError'})))
  let timer
  try { await Promise.race([running,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Frontier continuation did not cancel cleanly')),timeoutMs)})]) }
  finally {clearTimeout(timer)}
  return {frontier,completed:settled&&pending.length===0,value}
}
async function verifyTwice(start,options){
  const a=await probe(start,options),b=await probe(start,options)
  assert.deepEqual(a.frontier,b.frontier,'Prepared state generated different initial frontiers')
  assert.equal(a.completed,b.completed)
  return a
}
module.exports={probe,verifyTwice}
