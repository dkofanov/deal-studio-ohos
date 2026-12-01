/** Development-only device environment for the shared reincarnation driver.
 * Host loopback relay owns credentials/transport/journals, NOT workflow execution.
 * No project store writes, UI automation, uninstall, or replacement of saved apps.
 */
import { http } from '@kit.NetworkKit'
import { resourceManager } from '@kit.LocalizationKit'
import { loadRawfileText } from './LlamaEngine'
import { CodewriterCheckpoint, CodewriterBenchmarkEnvironment, codewriterBenchmarks, checkpointValue, WriterBoundary } from './CodewriterBenchmarks'
import { createCodeAsk, CodeGenerationRequest, CodeGenerationResult, RenderedCode } from './codewriter/CodeWriter'
import { renderProductionCode, decodeProductionCode } from './codewriter/CodeWriterTemplates'
import { describeCatalogForPrompt } from './VeraUiCatalog'
import { hilog } from '@kit.PerformanceAnalysisKit'
import { PreparedWriterCheckpoint, resumeWriterCheckpoint, writerBoundary } from './PreparedCodewriterBenchmark'
import { RouteOutcome } from './agent/VeraBuildRoute'

class DeviceJob {
  checkpoint: CodewriterCheckpoint = new CodewriterCheckpoint()
  prepared: PreparedWriterCheckpoint | null = null
  sourceIdentity: string = ''
}
let running = false
async function relay(base: string, route: string, body: Object): Promise<string> {
  let request = http.createHttp()
  try {
    let answer = await request.request(base + route, { method: http.RequestMethod.POST,
      header: { 'Content-Type': 'application/json' }, extraData: JSON.stringify(body),
      expectDataType: http.HttpDataType.STRING, connectTimeout: 10000, readTimeout: 180000 })
    if (answer.responseCode !== 200) { throw new Error('Codewriter relay HTTP ' + answer.responseCode.toString()) }
    return answer.result as string
  } finally { request.destroy() }
}
export async function runCodewriterBenchmarksDevice(base: string, mgr: resourceManager.ResourceManager): Promise<void> {
  // Native caller is checked by EntryAbility. No arbitrary LAN service/credential destination.
  if (!/^http:\/\/127\.0\.0\.1:[0-9]+\/[a-f0-9]{48}$/.test(base)) { throw new Error('Expected capability-protected loopback benchmark relay') }
  if (running) { throw new Error('Codewriter benchmark already running') }
  running = true
  try {
    let job = JSON.parse(await relay(base, '/job', {})) as DeviceJob
    let identity = (await loadRawfileText(mgr, 'codewriter-benchmarks-identity.txt')).trim()
    if (identity.length === 0 || identity !== job.sourceIdentity) { throw new Error('Device workflow identity differs; prepare and build this suite implementation first') }
    let environment = new CodewriterBenchmarkEnvironment()
    environment.language = (await loadRawfileText(mgr, 'vera-skill.txt')).replace('{{UI_CATALOG}}', describeCatalogForPrompt()).replace('{{UI_TOOL_NOTE}}\n', '')
    environment.surfaceGuide = await loadRawfileText(mgr, 'vera-surface-skill.txt')
    environment.worldGuide = await loadRawfileText(mgr, 'vera-world-skill.txt')
    environment.dependency = async (role: string, input: Record<string, Object>): Promise<string | number | null> => {
      let answer = JSON.parse(await relay(base, '/dependency', { role: role, input: input })) as Record<string, Object>
      return answer['value'] as string | number | null
    }
    // Do not fire-and-forget logging: verification and all requests are acknowledged before inference.
    let verified = false
    environment.verified = (_boundary: WriterBoundary | null, _count: number): void => { verified = true }
    environment.codeAsk = createCodeAsk('codewriter-benchmarks-device', renderProductionCode,
      async (rendered: RenderedCode, request: CodeGenerationRequest): Promise<CodeGenerationResult> => {
        let answer = JSON.parse(await relay(base, '/writer', { rendered: checkpointValue(rendered), request: checkpointValue(request), verified: verified })) as CodeGenerationResult
        return answer
      }, decodeProductionCode)
    let execution
    if (job.prepared !== null && job.prepared !== undefined) {
      let checkpoint = job.prepared!
      let originalAsk = environment.codeAsk!
      let originalDependency = environment.dependency
      let supplied = false
      let fatal = ''
      let index = 0
      let release: () => void = (): void => {}
      let barrier = new Promise<void>((resolve): void => { release = resolve })
      if (checkpoint.frontier.length === 0) { release() }
      environment.dependency = async (role: string, input: Record<string, Object>): Promise<string | number | null> => {
        if (!supplied) { fatal = 'External dependency before coder response: ' + role; throw new Error(fatal) }
        return originalDependency(role, input)
      }
      environment.codeAsk = async (request: CodeGenerationRequest): Promise<CodeGenerationResult> => {
        let at = index++
        if (!supplied && at >= checkpoint.frontier.length) { fatal = 'Unexpected initial writer request'; throw new Error(fatal) }
        if (at < checkpoint.frontier.length && JSON.stringify(checkpointValue(writerBoundary(request))) !==
            JSON.stringify(checkpointValue(checkpoint.frontier[at]))) { fatal = 'Device initial frontier differs'; throw new Error(fatal) }
        if (index === checkpoint.frontier.length) { verified = true; release() }
        await barrier
        let answer = await originalAsk(request)
        supplied = true
        return answer
      }
      let outcome = await resumeWriterCheckpoint(checkpoint, environment) as RouteOutcome
      if (fatal.length > 0) { throw new Error(fatal) }
      if (index < checkpoint.frontier.length) { throw new Error('Device initial frontier incomplete') }
      execution = { outcome: outcome, verified: true, writerCalls: index }
      job.checkpoint = new CodewriterCheckpoint()
      job.checkpoint.id = checkpoint.id
    } else {
      execution = await codewriterBenchmarks(job.checkpoint.id, job.checkpoint.prompt, job.checkpoint, environment)
    }
    let agent = execution.outcome !== null ? execution.outcome!.agent : null
    let source = agent !== null ? (agent!.composed.source || agent!.source) : ''
    await relay(base, '/result', { id: job.checkpoint.id, checkpointVerified: execution.verified,
      served: agent !== null && agent!.vbc2.length > 0, route: execution.outcome !== null ? execution.outcome!.kind : '',
      writerCalls: execution.writerCalls, source: source, note: agent !== null ? agent!.note : '' })
  } catch (e) {
    try { await relay(base, '/error', { error: (e as Error).message }) } catch (_ignored) {}
    hilog.error(0, 'VERA', 'Codewriter benchmarks failed: ' + (e as Error).message)
  } finally { running = false }
}
