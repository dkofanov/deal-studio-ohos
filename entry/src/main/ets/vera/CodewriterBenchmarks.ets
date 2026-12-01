/** Shared checkpoint reincarnation driver. No Node or device APIs and no alternative workflow.
 * Replays preparation dependencies into buildScreen, rebuilding its real objects/closures, verifies
 * the complete first writing boundary, then continues that SAME live invocation with the writer.
 */
import { AgentHost, HoleRecord } from './agent/AgentHost'
import { AgentRequest } from './agent/VeraAgent'
import { RouteRequest, RouteOutcome, buildScreen } from './agent/VeraBuildRoute'
import { AgentQuestion, PersonAnswer } from './agent/AgentQuestions'
import { BlockCalls, BlockRequest, BlockFill, fillSections } from './SectionFill'
import { CodeAsk, CodeGenerationRequest, CodeGenerationResult, RenderedCode, codeScenario } from './codewriter/CodeWriter'
import { renderProductionCode, decodeProductionCode } from './codewriter/CodeWriterTemplates'
import { OperationController } from './OperationCancellation'
import { composeEnabled, composePlanEnabled, customSectionsEnabled } from './VeraCompose'
import { wholeScreenEnabled } from './agent/VeraBuildRoute'
import { alignIsEnabled, alignIsWide } from './agent/AgentAlign'
import { surfaceRouteEnabled } from './agent/AgentSurface'
import { templateSelectEnabled } from './VeraTemplateSelectFlag'

/** Stable data encoding; callbacks/live host instances are deliberately never serialized. */
export function checkpointValue(value: Object | null | undefined): Object {
  if (value === undefined) { return { '$undefined': true } }
  if (value === null) { return null as Object }
  if (value instanceof Map) {
    let rows: Object[] = []
    ;(value as Map<string, Object>).forEach((v: Object, k: string): void => { rows.push([checkpointValue(k), checkpointValue(v)]) })
    return { '$map': rows }
  }
  if (Array.isArray(value)) { return value.map((v: Object): Object => checkpointValue(v)) }
  if (typeof value !== 'object') { return value }
  let out: Record<string, Object> = {}
  for (let k of Object.keys(value).sort()) { out[k] = checkpointValue((value as Record<string, Object>)[k]) }
  return out
}
function equalCheckpoint(a: Object | null, b: Object | null, message: string): void {
  if (JSON.stringify(checkpointValue(a)) !== JSON.stringify(checkpointValue(b))) { throw new Error(message) }
}
export class CheckpointDependency {
  role: string = ''
  input: Object = {}
  value: string | number | null = null
}
export class WriterBoundary {
  request: Object = {}
  rendered: Object = {}
  scenario: string = ''
}
export class CodewriterCheckpoint {
  schema: string = 'codewriter-benchmarks-checkpoint-v2'
  entry: string = 'buildScreen'
  id: string = ''
  prompt: string = ''
  /** Route controls are immutable; reject app sessions with conflicting development flags. */
  controls: string = 'compose,plan,custom,whole,align,wide,surface,templates'
  preparation: CheckpointDependency[] = []
  initial: WriterBoundary | null = null
  /** A shared baseline, not a provider success. */
  compositionOnly: boolean = false
}
export type BenchmarkDependency = (role: string, input: Record<string, Object>) => Promise<string | number | null>
export class CodewriterBenchmarkEnvironment {
  language: string = ''
  surfaceGuide: string = ''
  worldGuide: string = ''
  dependency: BenchmarkDependency = async (_role: string, _input: Record<string, Object>): Promise<string | number | null> => { throw new Error('No benchmark dependency adapter') }
  codeAsk: CodeAsk | null = null
  cancelled: () => boolean = (): boolean => false
  /** Called after exact boundary verification, before the first inference. */
  verified: (boundary: WriterBoundary | null, count: number) => void = (_boundary: WriterBoundary | null, _count: number): void => {}
  observe: (event: string, value: Object) => void = (_event: string, _value: Object): void => {}
}
export class CodewriterBenchmarkResult {
  checkpoint: CodewriterCheckpoint = new CodewriterCheckpoint()
  outcome: RouteOutcome | null = null
  verified: boolean = false
  writerCalls: number = 0
}

/** null checkpoint captures; otherwise reincarnates its preparation and resumes at its boundary.
 * Reincarnation is deterministic dependency replay, NOT re-planning with fresh model answers.
 * Every branch owns its host, maps, requests, call stack, cancellation and provider wrappers.
 */
export async function codewriterBenchmarks(id: string, prompt: string, checkpoint: CodewriterCheckpoint | null,
    environment: CodewriterBenchmarkEnvironment): Promise<CodewriterBenchmarkResult> {
  if (!composeEnabled() || !composePlanEnabled() || !customSectionsEnabled() || !wholeScreenEnabled() ||
      !alignIsEnabled() || !alignIsWide() || !surfaceRouteEnabled() || !templateSelectEnabled()) {
    throw new Error('Codewriter benchmarks require the locked production route controls; no app settings were changed')
  }
  if (checkpoint !== null && (checkpoint.controls !== 'compose,plan,custom,whole,align,wide,surface,templates' || checkpoint.schema !== 'codewriter-benchmarks-checkpoint-v2' || checkpoint.entry !== 'buildScreen' ||
      checkpoint.id !== id || checkpoint.prompt !== prompt)) { throw new Error('Unsupported or mismatched codewriter checkpoint') }
  let result = new CodewriterBenchmarkResult()
  result.checkpoint.id = id
  result.checkpoint.prompt = prompt
  let captured = false
  let continuing = false
  let cursor = 0
  let fatal = ''
  let controller = new OperationController()
  let host = new AgentHost()
  host.cancellation = controller
  host.cancelled = (): boolean => captured || fatal.length > 0 || environment.cancelled()
  host.language = environment.language
  host.surfaceGuide = environment.surfaceGuide
  host.worldGuide = environment.worldGuide
  function fail(message: string): never { fatal = message; controller.cancel(); throw new Error(message) }
  async function dependency(role: string, input: Record<string, Object>): Promise<string | number | null> {
    if (host.cancelled()) { throw new Error('Benchmark cancelled') }
    if (checkpoint !== null && !continuing) {
      let row = checkpoint.preparation[cursor++]
      if (row === undefined) { return fail('Preparation replay exhausted') }
      try { equalCheckpoint({ role: role, input: checkpointValue(input) }, { role: row.role, input: row.input }, 'Preparation dependency diverged at ' + (cursor - 1).toString()) }
      catch (e) { return fail((e as Error).message) }
      return row.value
    }
    let row = new CheckpointDependency()
    row.role = role
    row.input = checkpointValue(input)
    // Reserve transcript position before await so parallel calls preserve invocation order.
    if (checkpoint === null) { result.checkpoint.preparation.push(row) }
    row.value = await environment.dependency(role, input)
    return row.value
  }
  host.askPlan = async (system: string, user: string, onText: (text: string) => void, thinking: boolean): Promise<string | null> => {
    let answer = await dependency('plan', { system: system, user: user, budget: thinking ? 6000 : 1500, thinking: thinking, json: true }) as string | null
    if (answer !== null) { onText(answer) }
    return answer
  }
  host.askJev = async (body: string): Promise<string> => await dependency('selector', { body: body }) as string
  host.lookup = async (need: string): Promise<string> => await dependency('lookup', { need: need }) as string
  host.ask = async (question: AgentQuestion): Promise<PersonAnswer> => await dependency('person', { question: question })
  host.onHole = (record: HoleRecord): void => environment.observe('hole', checkpointValue(record))
  let codeAsk: CodeAsk = async (request: CodeGenerationRequest): Promise<CodeGenerationResult> => {
      let rendered = renderProductionCode(request)
      if (fatal.length > 0) { throw new Error(fatal) }
      if (host.cancelled()) { throw new Error('Benchmark cancelled before writing') }
      let boundary = new WriterBoundary()
      boundary.request = checkpointValue(request)
      boundary.rendered = checkpointValue(rendered)
      boundary.scenario = codeScenario(request)
      if (checkpoint === null) {
        result.checkpoint.initial = boundary
        captured = true
        controller.cancel()
        throw new Error('Captured codewriter boundary')
      }
      if (!continuing) {
        if (cursor !== checkpoint.preparation.length) { return fail('Unused preparation dependencies at writer boundary') }
        try { equalCheckpoint(boundary, checkpoint.initial, 'Initial coding request differs from checkpoint') }
        catch (e) { return fail((e as Error).message) }
        continuing = true
        result.verified = true
        environment.verified(boundary, cursor)
      }
      if (environment.codeAsk === null) { return fail('No benchmark writer configured') }
      result.writerCalls++
      // Selected writer stays the same through all ordinary repairs/fallbacks. Its renderer/decoder owns its contract.
      return await environment.codeAsk!(request)
    }
  host.codeAsk = codeAsk
  let blocks = new BlockCalls()
  blocks.codeAsk = codeAsk
  blocks.cancelled = host.cancelled
  blocks.cancellation = controller
  blocks.content = async (system: string, user: string, budget: number): Promise<string | null> =>
    await dependency('content', { system: system, user: user, budget: budget, thinking: false, json: false }) as string | null
  blocks.sdkContext = async (prompt: string): Promise<string> => await dependency('lookup', { prompt: prompt, tool: 'find_sdk_function' }) as string
  host.fillBlocks = (request: BlockRequest): Promise<BlockFill> => fillSections(request, blocks)
  let route = new RouteRequest()
  route.agent = new AgentRequest()
  route.agent.prompt = prompt
  route.agent.widget = false
  result.outcome = await buildScreen(route, host)
  // Production catches many errors. Replay violations must never become ordinary repair/fallback inputs.
  if (fatal.length > 0) { throw new Error(fatal) }
  if (checkpoint === null) {
    if (!captured) { result.checkpoint.compositionOnly = true }
  } else if (!continuing) {
    if (checkpoint.initial !== null || !checkpoint.compositionOnly || cursor !== checkpoint.preparation.length) {
      throw new Error('Workflow ended before the checkpoint boundary')
    }
    result.verified = true
    environment.verified(null, cursor)
  }
  return result
}
