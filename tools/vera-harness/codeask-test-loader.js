'use strict'
// Test-only adapter for historical text-response fixtures. Application hosts expose ONLY codeAsk(request).
const loader = require('./source-loader')
const patched = new Set()
const typed = new WeakSet()
function loadVera(name) {
  const mod = loader.loadVera(name)
  if (process.env.VERA_PARITY_PROVIDER === 'legacy') return mod
  if (patched.has(name)) return mod
  patched.add(name)
  const adapt = (ask, finish = () => '') => {
    if (typed.has(ask)) return ask
    if (globalThis.__veraTextAskWrap) ask = globalThis.__veraTextAskWrap(ask)
    const factory = process.env.VERA_PARITY_PROVIDER === 'local' ?
      loader.loadVera('codewriter/LocalWriterProvider').localCodeAsk : loader.loadVera('codewriter/CloudCodeProvider').cloudCodeAsk
    const codeAsk = factory(async (s, u, b, t) => ({text: await ask(s, u, b, t), finishReason: finish()}))
    typed.add(codeAsk)
    return codeAsk
  }
  if (name === 'agent/AgentHost') {
    Object.defineProperty(mod.AgentHost.prototype, 'askCode', {
      set(ask) { this.codeAsk = ask ? adapt(ask, () => this.lastCodeFinish || '') : null },
      configurable: true
    })
  }
  if (name === 'agent/AgentCustom') {
    const write = mod.writeSection
    mod.writeSection = (request, language, ask, cancellation, finish) => write(request, language, adapt(ask, finish), cancellation)
  }
  if (name === 'agent/AgentRepair') {
    const repair = mod.repairProgram
    mod.repairProgram = (source, errors, prompt, language, ask, check, cancellation) =>
      repair(source, errors, prompt, language, adapt(ask), check, cancellation)
  }
  return mod
}
module.exports = {...loader, loadVera}
