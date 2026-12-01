'use strict'
function validateWriter(w){
  if(!/^[-a-zA-Z0-9_]+$/.test(w.id)||!['cloud','local'].includes(w.transport)||w.template!=='production-v1'||w.contract!=='production-v1'||!Number.isSafeInteger(w.timeoutMs)||w.timeoutMs<1)throw Error('Unsupported writer configuration')
  if(w.transport==='local'){const u=new URL(w.endpoint);if(u.protocol!=='http:'||!['localhost','127.0.0.1','[::1]'].includes(u.hostname)||u.username||u.password||u.search||u.hash)throw Error('Local endpoint must be loopback');if(w.contextTokens!==32768)throw Error('Expected explicit 32768-token local context')}
  else if(w.endpoint!=='https://api.deepseek.com/chat/completions'||w.model!=='deepseek-flash')throw Error('Unsupported cloud configuration')
}
module.exports={validateWriter}
