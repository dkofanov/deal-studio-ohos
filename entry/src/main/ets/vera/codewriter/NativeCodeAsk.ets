import { engine, GenerateRequest, GenerateResult, TokenCallback } from '../LlamaEngine'
import { OperationCancellation, throwIfCancelled } from '../OperationCancellation'
import { CodeAsk, CodeGenerationRequest, CodeGenerationResult, NativeCodeInput, createCodeAsk } from './CodeWriter'
import { renderProductionCode } from './CodeWriterTemplates'

/** Streaming/cancellation are operation-scoped effects, not serialized task fields. */
export function nativeCodeAsk(onToken: TokenCallback, cancellation?: OperationCancellation): CodeAsk {
  return createCodeAsk('on-device', renderProductionCode, async (_rendered, task: CodeGenerationRequest): Promise<CodeGenerationResult> => {
    if (task.kind !== 'native-program' || task.native === null) { throw new Error('Native writer requires native-program input') }
    throwIfCancelled(cancellation)
    let input = task.native!
    let request = Object.assign(new GenerateRequest(), input)
    request.maxTokens = task.maxOutputTokens
    let unsubscribe = cancellation !== undefined ? cancellation.onCancel((): void => engine.stop()) : (): void => {}
    try {
      let answer = engine.generate(request, onToken)
      throwIfCancelled(cancellation)
      return Object.assign(new CodeGenerationResult(), answer)
    } finally { unsubscribe() }
  })
}

/** Compatibility data conversion only; workflow policies remain at the caller. */
export function nativeCodeRequest(request: GenerateRequest): CodeGenerationRequest {
  let task = new CodeGenerationRequest('native-program', request.maxTokens)
  task.native = Object.assign(new NativeCodeInput(), request)
  return task
}
export function nativeGenerateResult(answer: CodeGenerationResult): GenerateResult {
  let result = Object.assign(new GenerateResult(), answer)
  result.text = answer.text ?? ''
  return result
}
