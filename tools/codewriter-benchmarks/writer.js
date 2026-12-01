'use strict'
const {path,packed,append,post,key,deepseekBody}=require('./lib')
function makeWriter(writer,directory,signal){const {codeScenario}=require(path.join(require('./lib').repo,'tools/vera-harness/source-loader')).loadVera('codewriter/CodeWriter');let calls=0;return async(rendered,request)=>{
    const seq=calls++,messages=[{role:'system',content:rendered.system},{role:'user',content:rendered.user}]
    const begin=performance.now(),log=path.join(directory,'calls.jsonl')
    append(log,{event:'request',seq,scenario:codeScenario(request),request:packed(request),template:rendered.template,outputContract:rendered.outputContract,
      promptPrefix:{format:'chat-messages-v1',messages,assistantPrefill:''},writer,budget:request.maxOutputTokens,thinking:request.thinking})
    try {
      if(request.kind==='conversation-turn'||request.kind==='native-program')throw Error('This benchmark transport supports the prepared agent contracts only; tool/native contracts require an explicit compatible adapter')
      let body,url,wire,prefix=null
      if(writer.transport==='cloud') {url=writer.endpoint;body=deepseekBody(rendered.system,rendered.user,request.maxOutputTokens,request.thinking)}
      else {
        // Obtain the native chat-templated prefix before decoding; exact text is logged, not estimated from prose.
        const nativeBase=writer.endpoint.replace(/\/v1\/?$/,'')
        const applied=await post(nativeBase+'/apply-template',{messages,add_generation_prompt:true,chat_template_kwargs:{enable_thinking:request.thinking}},null,signal)
        if(typeof applied.prompt!=='string')throw Error('Native server did not expose rendered prompt')
        const tokens=await post(nativeBase+'/tokenize',{content:applied.prompt,add_special:false},null,signal)
        if(!Array.isArray(tokens.tokens))throw Error('Native tokenizer returned no tokens')
        prefix={text:applied.prompt,inputTokens:tokens.tokens.length,context:writer.contextTokens}
        append(log,{event:'native-prefix',seq,...prefix})
        if(tokens.tokens.length+request.maxOutputTokens>writer.contextTokens)throw Error('Context reservation overflow: '+tokens.tokens.length+' + '+request.maxOutputTokens+' > '+writer.contextTokens)
        url=writer.endpoint.replace(/\/$/,'')+'/chat/completions'
        body={model:writer.model,stream:false,temperature:0,max_tokens:request.maxOutputTokens,truncate_prompt:false,chat_template_kwargs:{enable_thinking:request.thinking},messages}
      }
      wire=await post(url,body,writer.transport==='cloud'?key('ARKESTR_API_KEY'):null,signal,writer.timeoutMs)
      const choice=wire.choices?.[0]
      if(typeof choice?.message?.content!=='string')throw Error('Writer returned no string content')
      if(writer.transport==='local'&&(wire.model!==writer.model||!['stop','length'].includes(choice.finish_reason)))throw Error('Invalid local model/finish reason')
      append(log,{event:'response',seq,ms:performance.now()-begin,model:wire.model,text:choice.message.content,reasoning:choice.message.reasoning_content??null,finishReason:choice.finish_reason,usage:wire.usage,rawResponse:wire})
      return {text:choice.message.content,finishReason:choice.finish_reason,holeBodies:null}
    }catch(error){append(log,{event:'error',seq,ms:performance.now()-begin,error:error.message,response:error.response??null});throw error}

}}
module.exports={makeWriter}
