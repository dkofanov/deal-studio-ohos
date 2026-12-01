import { SectionWriterRequest } from './SectionWriter'
import { HoleRequest } from './HoleProvider'

/** Serializable inputs for one tool-enabled writing turn. The workflow, not the writer, runs tools and chooses the next turn. */
export class CodeConversation {
  messages: Record<string, Object>[] = []
  temperature: number = 0.2
  tools: string = 'off'
  uiTool: boolean = false
  searchTool: boolean = false
  round: number = 1
}
export class CodeToolCall {
  id: string = ''
  name: string = ''
  arguments: string = ''
}

/** The one writing boundary. Workflows own attempts, validation and budgets; providers own rendering and transport. */
export class CodeGenerationRequest {
  schema: string = 'vera-code-generation-v1'
  kind: string
  /** Optional logging identity, never writer selection. */
  scenario: string = ''
  /** Scenario-specific inputs, not separate provider APIs. Exactly one is set for these kinds. */
  section: SectionWriterRequest | null = null
  functionHoles: HoleRequest | null = null
  conversation: CodeConversation | null = null
  /** Original on-device sampler inputs; only used by native-program. */
  native: NativeCodeInput | null = null
  mode: string = 'initial'
  missedNeeds: string[] = []
  language: string = ''
  guide: string = ''
  languageStyle: string = 'standard'
  prompt: string = ''
  source: string = ''
  change: string = ''
  title: string = ''
  design: string = ''
  game: boolean = false
  world: boolean = false
  plain: boolean = false
  travel: string = 'none'
  worldGuide: string = ''
  phone: string = ''
  previous: string = ''
  problem: string = ''
  attempt: number = 0
  maxOutputTokens: number
  thinking: boolean
  constructor(kind: string, maxOutputTokens: number, thinking: boolean = false) {
    this.kind = kind
    this.maxOutputTokens = maxOutputTokens
    this.thinking = thinking
  }
}
export class NativeCodeInput {
  systemPrompt: string = ''
  userPrompt: string = ''
  grammar: string = ''
  temperature: number = 0.2
  topP: number = 0.95
  seed: number = 42
  previousSource: string = ''
  repairByEdit: boolean = false
  toolsOff: boolean = false
  uiSelected: string[] = []
  uiTool: boolean = true
}
export class RenderedCode {
  system: string = ''
  user: string = ''
  template: string = ''
  outputContract: string = ''
}
export class CodeGenerationResult {
  text: string | null = null
  /** Decoded function bodies. null means unavailable; an empty map means no usable bodies. Raw text is retained. */
  holeBodies: Map<string, string> | null = null
  finishReason: string = ''
  reasoning: string = ''
  toolCalls: CodeToolCall[] = []
  inputTokens: number = 0
  outputTokens: number = 0
  cacheHitTokens: number = 0
  prefillMs: number = 0
  thinkMs: number = 0
  toolRounds: number = 0
  provider: string = ''
  template: string = ''
  outputContract: string = ''
}
export type CodeRender = (request: CodeGenerationRequest) => RenderedCode
export type CodeTransport = (rendered: RenderedCode, request: CodeGenerationRequest) => Promise<CodeGenerationResult>
export type CodeDecode = (result: CodeGenerationResult, rendered: RenderedCode, request: CodeGenerationRequest) => CodeGenerationResult

/** Shared routing identity, never inferred from prompt text. */
export function codeScenario(request: CodeGenerationRequest): string {
  if (request.scenario.length > 0) { return request.scenario }
  if (request.kind === 'section') {
    if (request.section === null) { throw new Error('Section writing requires section input') }
    return request.section!.previous.length > 0 ? 'section-refine' : (request.section!.appPlan === null ? 'section' : 'app')
  }
  return request.kind === 'surface' ? (request.world ? 'world' : 'surface') :
    (request.kind === 'surface-edit' ? (request.world ? 'world-edit' : (request.plain ? 'program-edit' : 'surface-edit')) : request.kind)
}

/** The only workflow-facing writing interface. Rendering/transport/decoding stay inside the injected function. */
export type CodeAsk = (request: CodeGenerationRequest) => Promise<CodeGenerationResult>

export function createCodeAsk(id: string, render: CodeRender, transport: CodeTransport, decode: CodeDecode | null = null): CodeAsk {
  return async (request: CodeGenerationRequest): Promise<CodeGenerationResult> => {
    let rendered = render(request)
    let result = await transport(rendered, request)
    result.provider = id
    result.template = rendered.template
    result.outputContract = rendered.outputContract
    return decode === null ? result : decode!(result, rendered, request)
  }
}
