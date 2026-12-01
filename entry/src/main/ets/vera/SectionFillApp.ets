import { BlockCalls } from './SectionFill'
import { cloudCodeAsk } from './codewriter/CloudCodeProvider'
import { CodeAsk, CodeGenerationRequest, CodeGenerationResult } from './codewriter/CodeWriter'
import { deepseek, discoveryToolResult } from './DeepSeekEngine'
import { webSearch } from './VeraWebSearch'
import { OperationCancellation, PredicateCancellation, throwIfCancelled } from './OperationCancellation'
import { findSource, SourceFound } from './VeraSourceFind'
import { appSourceCalls } from './SourceAppCalls'
import { traceLookup } from './VeraTiming'

export function appBlockCalls(canSearch: boolean, status: (text: string) => void = (_text: string): void => {},
    cancelled: () => boolean = (): boolean => false, cancellation?: OperationCancellation,
    codeAsk?: CodeAsk): BlockCalls {
  let calls = new BlockCalls()
  calls.cancelled = (): boolean => cancelled() || (cancellation !== undefined && cancellation.isCancelled())
  let polling: OperationCancellation = new PredicateCancellation(calls.cancelled, cancellation)
  let operation = cancellation !== undefined ? cancellation : polling
  calls.cancellation = operation
  let check = (): void => { throwIfCancelled(polling) }
  if (canSearch) {
    calls.search = async (query: string, chars: number): Promise<string> => {
      check()
      try {
        return await webSearch(query, chars, operation)
      } finally {
        check()
      }
    }
    // The live source finder starts from a search too: without one there is nothing to propose an address from.
    calls.source = async (need: string): Promise<SourceFound> => {
      check()
      try {
        return await findSource(need, appSourceCalls(operation))
      } finally {
        check()
      }
    }
  }
  calls.content = async (system: string, user: string, budget: number): Promise<string | null> => {
    check()
    try {
      return await deepseek.extractTemplateContent(system, user, budget, 'Text for the blocks', false, operation)
    } finally {
      check()
    }
  }
  let ask = codeAsk !== undefined ? codeAsk : cloudCodeAsk(async (system: string, user: string,
      budget: number, think: boolean): Promise<CodeGenerationResult> => {
    check()
    try {
      let answer = await deepseek.extractTemplateAnswer(system, user, budget, 'Function bodies for the blocks', think, operation)
      let result = new CodeGenerationResult()
      result.text = answer.text
      result.finishReason = answer.finishReason
      return result
    } finally {
      check()
    }
  })
  calls.codeAsk = async (request: CodeGenerationRequest): Promise<CodeGenerationResult> => {
    check()
    try { return await ask(request) } finally { check() }
  }
  calls.sdkContext = async (prompt: string): Promise<string> => {
    check()
    try {
      let reply = await discoveryToolResult('find_sdk_function', prompt.substring(0, 300), 0, false, operation)
      traceLookup('find_sdk_function', prompt.substring(0, 300), false, reply)
      return reply.substring(0, 2500)
    } finally {
      check()
    }
  }
  calls.status = (text: string): void => { if (!calls.cancelled()) { status(text) } }
  return calls
}
