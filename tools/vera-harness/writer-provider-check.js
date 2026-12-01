'use strict'
const assert = require('node:assert/strict')
const {loadVera} = require('./source-loader')
const {CodeGenerationRequest, codeScenario} = loadVera('codewriter/CodeWriter')
const {SectionWriterRequest} = loadVera('codewriter/SectionWriter')
const {HoleRequest, HoleTask} = loadVera('codewriter/HoleProvider')
const {localCodeAsk} = loadVera('codewriter/LocalWriterProvider')
const {cloudCodeAsk} = loadVera('codewriter/CloudCodeProvider')
const {AgentHost} = loadVera('agent/AgentHost')
const {localWriterTransport} = require('./writer-transport')

;(async () => {
  const calls = []
  const transport = async (...args) => { calls.push(args); return {text: 'candidate', finishReason: 'length'} }
  const codeLocal = localCodeAsk(transport), codeCloud = cloudCodeAsk(transport)
  for (const kind of ['program-repair', 'surface', 'surface-edit', 'widget', 'program-rewrite']) {
    for (const world of [false, true]) {
      const request = Object.assign(new CodeGenerationRequest(kind, 12000, true),
        {language: 'language', prompt: 'request', source: 'source', change: 'change', guide: 'guide', worldGuide: '3D guide', world})
      const a = await codeCloud(request), b = await codeLocal(request)
      assert.deepEqual(calls.at(-1), calls.at(-2))
      assert.deepEqual({...a, provider: ''}, {...b, provider: ''})
      assert.equal(b.finishReason, 'length')
      assert.equal(calls.at(-1)[2], 12000)
    }
  }
  const task = new SectionWriterRequest()
  task.language = 'language'; task.prompt = 'request'; task.program = 'program'
  for (const mode of ['initial', 'edit', 'rewrite']) {
    const request = Object.assign(new CodeGenerationRequest('section', 16000, true),
      {section: task, mode, previous: 'old section', problem: 'diagnostic'})
    const a = await codeCloud(request), b = await codeLocal(request)
    assert.deepEqual(calls.at(-1), calls.at(-2))
    assert.deepEqual({...a, provider: ''}, {...b, provider: ''})
  }
  const unifiedCalls = []
  const holeTransport = async (system, user, budget, think, request) => {
    unifiedCalls.push({system, user, budget, think, request})
    return {text: '{"holes":{"testHole":"return true;","unrequested":"return false;"}}', finishReason: 'stop'}
  }
  const holes = new HoleRequest('test requirement', [new HoleTask('testHole', 'function testHole(): boolean', 'test purpose', false)])
  const holeRequest = Object.assign(new CodeGenerationRequest('function-holes', 500), {functionHoles: holes})
  const cloudBodies = await cloudCodeAsk(holeTransport)(holeRequest)
  const localBodies = await localCodeAsk(holeTransport)(holeRequest)
  assert.deepEqual(unifiedCalls[0], unifiedCalls[1])
  assert.deepEqual(cloudBodies.holeBodies, new Map([['testHole', 'return true;']]))
  assert.deepEqual({...cloudBodies, provider: ''}, {...localBodies, provider: ''})
  assert.equal(cloudBodies.outputContract, 'hole-bodies-json-v1')
  assert.equal(cloudBodies.text, '{"holes":{"testHole":"return true;","unrequested":"return false;"}}')
  assert.equal(cloudBodies.finishReason, 'stop')
  const unavailable = await cloudCodeAsk(async () => ({text: null, finishReason: ''}))(holeRequest)
  assert.equal(unavailable.holeBodies, null)
  const unusable = await localCodeAsk(async () => ({text: 'not JSON', finishReason: 'length'}))(holeRequest)
  assert.equal(unusable.holeBodies.size, 0)
  assert.equal(unusable.finishReason, 'length')
  await assert.rejects(codeLocal(new CodeGenerationRequest('section', 100)), /requires only section/)
  await assert.rejects(codeLocal(new CodeGenerationRequest('function-holes', 100)), /requires functionHoles/)
  await assert.rejects(codeLocal(Object.assign(new CodeGenerationRequest('widget', 100), {section: task})), /only valid/)
  await assert.rejects(codeLocal(new CodeGenerationRequest('unknown', 100)), /Unsupported/)
  const host = new AgentHost()
  assert.equal(host.codeAsk, null)
  for (const removed of ['codeProvider', 'codeWriters', 'writerFor', 'generateCode', 'askCode', 'lastCodeFinish']) {
    assert.equal(removed in host, false, removed + ' is not part of the workflow API')
  }
  host.codeAsk = codeCloud
  const sectionRequest = Object.assign(new CodeGenerationRequest('section', 16000, true), {section: task})
  assert.equal((await host.codeAsk(sectionRequest)).provider, 'cloud-code-v1')
  assert.equal((await host.codeAsk(holeRequest)).holeBodies.size, 0)
  assert.equal(codeScenario(Object.assign(new CodeGenerationRequest('section', 100),
    {section: Object.assign(new SectionWriterRequest(), {previous: 'existing section'})})), 'section-refine')
  assert.equal(codeScenario(Object.assign(new CodeGenerationRequest('section', 100),
    {section: Object.assign(new SectionWriterRequest(), {appPlan: {screens: []}})})), 'app')
  assert.equal(codeScenario(Object.assign(new CodeGenerationRequest('surface', 100), {world: true})), 'world')
  assert.equal(codeScenario(Object.assign(new CodeGenerationRequest('surface-edit', 100), {plain: true})), 'program-edit')
  assert.equal(codeScenario(Object.assign(new CodeGenerationRequest('widget', 100), {scenario: 'explicit-widget'})), 'explicit-widget')
  host.codeAsk = codeLocal
  assert.equal((await host.codeAsk(holeRequest)).provider, 'local-code-v1')

  let wire
  const ask = localWriterTransport({base: 'http://127.0.0.1:1234/v1', model: 'test-model'}, async (url, options) => {
    wire = {url, ...options, body: JSON.parse(options.body)}
    return {ok: true, json: async () => ({model: 'test-model', choices: [{message: {content: 'raw'}, finish_reason: 'length'}]})}
  })
  const answer = await ask('exact system', 'exact user', 12000, true)
  assert.equal(wire.url, 'http://127.0.0.1:1234/v1/chat/completions')
  assert.deepEqual(wire.body.messages, [{role: 'system', content: 'exact system'}, {role: 'user', content: 'exact user'}])
  assert.equal(wire.body.max_tokens, 12000)
  assert.equal(wire.body.truncate_prompt, false)
  assert.equal(wire.body.chat_template_kwargs.enable_thinking, true)
  assert.equal(answer.finishReason, 'length')
  for (const base of ['http://example.com/v1', 'http://secret@localhost/v1', 'http://localhost/v1?key=x']) {
    assert.throws(() => localWriterTransport({base, model: 'test-model'}), /loopback/)
  }
  const controller = new AbortController(); controller.abort()
  await assert.rejects(localWriterTransport({base: 'http://127.0.0.1:1234/v1', model: 'test-model'}, async (_url, options) => {
    options.signal.throwIfAborted()
  })('s', 'u', 100, false, {signal: controller.signal}))
  await assert.rejects(localWriterTransport({base: 'http://127.0.0.1:1234/v1', model: 'test-model'}, async () => ({ok: false, status: 413}))('s', 'u', 100, false), /HTTP 413/)
  console.log('PASS production-only local/cloud render and contract parity, unchanged budgets/thinking/finish reasons, single typed callback injection, transport/cancellation errors; no inference')
})().catch(error => { console.error(error); process.exitCode = 1 })
