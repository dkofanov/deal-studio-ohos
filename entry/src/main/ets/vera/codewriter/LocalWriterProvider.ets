import { CodeAsk, createCodeAsk, CodeGenerationRequest, CodeGenerationResult, RenderedCode } from './CodeWriter'
import { renderProductionCode, decodeProductionCode } from './CodeWriterTemplates'

/** Only transport differs from cloud. All writing kinds share one request/result/contract boundary. */
export type LocalWriterTransport = (system: string, user: string, budget: number, thinking: boolean, request: CodeGenerationRequest) => Promise<CodeGenerationResult>

export function localCodeAsk(transport: LocalWriterTransport): CodeAsk {
  return createCodeAsk('local-code-v1', renderProductionCode,
    (rendered: RenderedCode, request: CodeGenerationRequest): Promise<CodeGenerationResult> =>
      transport(rendered.system, rendered.user, request.maxOutputTokens, request.thinking, request), decodeProductionCode)
}
