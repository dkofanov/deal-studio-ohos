import { CodeAsk, createCodeAsk, CodeGenerationRequest, CodeGenerationResult, RenderedCode } from './CodeWriter'

/** Function-hole input carried by CodeGenerationRequest.functionHoles. No wire JSON or composition tokens. */
export class HoleTask {
  key: string
  /** Complete, instance-resolved header, including `function`, without braces. */
  signature: string
  purpose: string
  usesSdk: boolean
  constructor(key: string, signature: string, purpose: string, usesSdk: boolean) {
    this.key = key
    this.signature = signature
    this.purpose = purpose
    this.usesSdk = usesSdk
  }
}

export class HoleFeedback {
  hole: string
  message: string
  constructor(hole: string, message: string) {
    this.hole = hole
    this.message = message
  }
}

export class HoleRequest {
  requirement: string
  /** Only functions requested on this attempt; repairs exclude already-good functions. */
  holes: HoleTask[]
  sdkContext: string
  attempt: number
  /** Previous bodies and compiler diagnostics for the requested functions only. */
  previous: Map<string, string>
  errors: HoleFeedback[]
  constructor(requirement: string, holes: HoleTask[], sdkContext: string = '', attempt: number = 0,
      previous: Map<string, string> = new Map<string, string>(), errors: HoleFeedback[] = []) {
    this.requirement = requirement
    this.holes = holes
    this.sdkContext = sdkContext
    this.attempt = attempt
    this.previous = previous
    this.errors = errors
  }
}

/** Historical callback only; production uses CodeAsk. null means unavailable, an empty map means no usable answer. */
export type HoleGenerate = (request: HoleRequest) => Promise<Map<string, string> | null>
/** Text transport used by the cloud adapter, not by the hole core. */
export type HoleTextAsk = (system: string, user: string) => Promise<string | null>

/** Explicit adapter for historical body-map coders/tests. Every call still crosses the common writing boundary. */
export function legacyHoleProvider(generate: HoleGenerate): CodeAsk {
  return createCodeAsk('legacy-hole-bodies-v1', (request: CodeGenerationRequest): RenderedCode => {
    if (request.kind !== 'function-holes' || request.functionHoles === null) {
      throw new Error('Legacy hole provider only supports function-holes')
    }
    let rendered = new RenderedCode()
    rendered.template = 'legacy-hole-bodies-v1'
    rendered.outputContract = 'hole-bodies-map-v1'
    return rendered
  }, async (_rendered: RenderedCode, request: CodeGenerationRequest): Promise<CodeGenerationResult> => {
    let result = new CodeGenerationResult()
    result.holeBodies = await generate(request.functionHoles!)
    return result
  })
}
