import { NeedsPlan } from '../NeedsPlan'

/** Section-specific input carried by CodeGenerationRequest.section, not a separate provider boundary. */
export class SectionWriterRequest {
  schema: string = 'vera-section-writer-v1'
  appPlan: NeedsPlan | null = null
  previous: string = ''
  prompt: string = ''
  needs: string[] = []
  inputs: string[] = []
  parts: string[] = []
  facts: string[] = []
  phone: string = ''
  whole: boolean = false
  ownsClock: boolean = false
  ownsList: boolean = false
  language: string = ''
  program: string = ''
}
