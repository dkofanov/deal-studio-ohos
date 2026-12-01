import { CodeAsk, createCodeAsk, CodeRender, CodeGenerationRequest, CodeGenerationResult, RenderedCode } from './CodeWriter'
import { renderProductionCode, decodeProductionCode } from './CodeWriterTemplates'

export type CodeTextAsk = (system: string, user: string, budget: number, think: boolean) => Promise<string | null>

export function cloudCodeAsk(transport: (system: string, user: string, budget: number, think: boolean, request: CodeGenerationRequest) => Promise<CodeGenerationResult>,
    render: CodeRender = renderProductionCode): CodeAsk {
  return createCodeAsk('cloud-code-v1', render,
    (rendered: RenderedCode, request: CodeGenerationRequest): Promise<CodeGenerationResult> =>
      transport(rendered.system, rendered.user, request.maxOutputTokens, request.thinking, request), decodeProductionCode)
}

/** Explicit compatibility adapter for hosts not yet supplying a provider definition. */
export function legacyCodeAsk(ask: CodeTextAsk, finish: () => string = (): string => ''): CodeAsk {
  return cloudCodeAsk(async (system: string, user: string, budget: number, think: boolean): Promise<CodeGenerationResult> => {
    let result = new CodeGenerationResult()
    result.text = await ask(system, user, budget, think)
    result.finishReason = finish()
    return result
  })
}
