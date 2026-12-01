/** Prepared-state benchmark adapter. All workflows, assembly and repair remain production code. */
import { AgentHost, HoleRecord } from './agent/AgentHost'
import { AgentResult } from './agent/VeraAgent'
import { RouteOutcome, OUTCOME_AGENT } from './agent/VeraBuildRoute'
import { AgentQuestion, PersonAnswer } from './agent/AgentQuestions'
import { BlockCalls, BlockRequest, BlockFill, PreparedSections, prepareSections, resumeSections } from './SectionFill'
import { OperationInput, PreparedOperation, prepareOperation, resumeOperation } from './agent/PreparedOperation'
import { CodewriterBenchmarkEnvironment, CheckpointDependency, checkpointValue, WriterBoundary } from './CodewriterBenchmarks'
import { CodeGenerationRequest, CodeGenerationResult, codeScenario } from './codewriter/CodeWriter'
import { renderProductionCode } from './codewriter/CodeWriterTemplates'
import { packPrepared, unpackPrepared } from './PreparedData'
import { OperationController } from './OperationCancellation'

export class PreparedWriterCheckpoint {
  schema: string = 'codewriter-prepared-checkpoint-v1'
  id: string = ''
  prompt: string = ''
  state: Object = {}
  frontier: WriterBoundary[] = []
  compositionOnly: boolean = false
}

/** Each invocation owns its maps, controllers, callbacks and host. No live preparation fallback. */
export function benchmarkHost(environment: CodewriterBenchmarkEnvironment, controller: OperationController): AgentHost {
  let host = new AgentHost()
  host.language = environment.language
  host.surfaceGuide = environment.surfaceGuide
  host.worldGuide = environment.worldGuide
  host.cancellation = controller
  host.cancelled = (): boolean => controller.isCancelled() || environment.cancelled()
  host.askPlan = async (system: string, user: string, onText: (text: string) => void, thinking: boolean): Promise<string | null> => {
    let answer = await environment.dependency('plan', { system: system, user: user, budget: thinking ? 6000 : 1500, thinking: thinking, json: true }) as string | null
    if (answer !== null) { onText(answer) }
    return answer
  }
  host.askJev = async (body: string): Promise<string> => await environment.dependency('selector', { body: body }) as string
  host.lookup = async (need: string): Promise<string> => await environment.dependency('lookup', { need: need }) as string
  host.ask = async (question: AgentQuestion): Promise<PersonAnswer> => await environment.dependency('person', { question: question })
  host.onHole = (record: HoleRecord): void => environment.observe('hole', checkpointValue(record))
  host.codeAsk = environment.codeAsk
  let blocks = new BlockCalls()
  blocks.codeAsk = environment.codeAsk
  blocks.cancelled = host.cancelled
  blocks.cancellation = controller
  blocks.content = async (system: string, user: string, budget: number): Promise<string | null> =>
    await environment.dependency('content', { system: system, user: user, budget: budget, thinking: false, json: false }) as string | null
  blocks.sdkContext = async (prompt: string): Promise<string> => await environment.dependency('lookup', { prompt: prompt, tool: 'find_sdk_function' }) as string
  host.prepareBlocks = (request: BlockRequest): Promise<PreparedSections> => prepareSections(request, blocks)
  host.resumeBlocks = (prepared: PreparedSections, request: BlockRequest): Promise<BlockFill> => resumeSections(prepared, request, blocks)
  return host
}
export function writerBoundary(request: CodeGenerationRequest): WriterBoundary {
  let out = new WriterBoundary()
  out.request = checkpointValue(request)
  out.rendered = checkpointValue(renderProductionCode(request))
  out.scenario = codeScenario(request)
  return out
}
export async function prepareWriterCheckpoint(id: string, input: OperationInput,
    environment: CodewriterBenchmarkEnvironment): Promise<PreparedWriterCheckpoint> {
  let controller = new OperationController()
  let host = benchmarkHost(environment, controller)
  host.codeAsk = async (_request: CodeGenerationRequest): Promise<CodeGenerationResult> => { throw new Error('Coding during preparation') }
  let out = new PreparedWriterCheckpoint()
  out.id = id
  out.prompt = input.prompt
  out.state = packPrepared(await prepareOperation(input, host)) as Object
  return out
}
export async function resumeWriterCheckpoint(checkpoint: PreparedWriterCheckpoint,
    environment: CodewriterBenchmarkEnvironment): Promise<Object> {
  if (checkpoint.schema !== 'codewriter-prepared-checkpoint-v1') { throw new Error('Unsupported prepared checkpoint') }
  let controller = new OperationController()
  let host = benchmarkHost(environment, controller)
  let state = unpackPrepared(checkpoint.state) as PreparedOperation
  let answer = await resumeOperation(state, host)
  if (state.input.entry === 'buildScreen') { return answer }
  let outcome = new RouteOutcome()
  if (answer !== null) {
    let fields = answer as Record<string, Object>
    let result = Object.assign(new AgentResult(), answer)
    result.note = typeof fields['failed'] === 'string' ? fields['failed'] as string : result.note
    result.composed.source = result.source
    outcome.agent = result
    if (result.vbc2.length > 0) { outcome.kind = OUTCOME_AGENT }
  }
  return outcome
}
