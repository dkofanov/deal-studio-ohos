'use strict'
// Production-equivalent local writer transport. Deliberately independent of the historical experimental coders.
function localWriterTransport({base, model, timeoutMs = 120000}, fetchImpl = fetch) {
  const url = new URL(base)
  if (url.protocol !== 'http:' || !['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname) ||
      url.username || url.password || url.search || url.hash) throw Error('Local writer requires an explicit loopback HTTP endpoint')
  if (typeof model !== 'string' || !model.trim()) throw Error('Local writer requires an explicit model')
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) throw Error('Invalid local writer timeout')
  url.pathname = url.pathname.replace(/\/$/, '') + '/chat/completions'
  return async (system, user, budget, think, {signal, temperature = 0} = {}) => {
    if (!Number.isSafeInteger(budget) || budget < 1) throw Error('Invalid writer output budget')
    const timeout = AbortSignal.timeout(timeoutMs)
    const response = await fetchImpl(url.href, {method: 'POST', redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({model, stream: false, temperature, max_tokens: budget, truncate_prompt: false,
        chat_template_kwargs: {enable_thinking: think},
        messages: [{role: 'system', content: system}, {role: 'user', content: user}]})})
    if (!response.ok) throw Error('Local writer HTTP ' + response.status)
    const body = await response.json(), choice = body?.choices?.[0]
    if (body.model !== model || typeof choice?.message?.content !== 'string' || !['stop', 'length'].includes(choice.finish_reason)) {
      throw Error('Invalid local writer model/response/finish reason')
    }
    return {text: choice.message.content, finishReason: choice.finish_reason, model: body.model, usage: body.usage}
  }
}
module.exports = {localWriterTransport}
