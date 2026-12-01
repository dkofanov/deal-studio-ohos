import { CodeGenerationRequest, CodeGenerationResult, RenderedCode } from './CodeWriter'
import { renderProductionSection } from './SectionWriterTemplates'
import { buildCloudHolePrompt, parseCloudHoleAnswer } from './CloudHoleProvider'
import { describeCatalogForPrompt } from '../VeraUiCatalog'
import { repairPrompt } from '../VeraRepair'
import { SCENE_GUIDE } from '../agent/AgentScene'
import { CARD_KINDS, widgetRefinementPrompt, widgetRepairNote } from '../VeraWidgetRefine'

/** The components a full-canvas program is shown: the surface, the frame around it, and a few controls for outside it. */
const SURFACE_COMPONENTS: string[] = ['AppTheme', 'Surface', 'Column', 'Row', 'Text', 'Header', 'Button', 'ActionBar']

/** The components a 3D program is shown: the world, the frame around it, and the few controls and texts beside it. */
export const WORLD_COMPONENTS: string[] = ['AppTheme', 'World', 'Column', 'Row', 'Text', 'Header', 'Button', 'ActionBar']

/**
 * The language for writing a full-canvas program: the generation prompt with its catalogue replaced by the surface's
 * components and std/gfx, and its advice on composing screens of sections replaced by the surface guide and example.
 * `language` is the generation prompt as a host holds it, with the catalogue spliced in or not.
 */
export function surfaceLanguage(language: string, guide: string): string {
  return languageWith(language, SURFACE_COMPONENTS, guide)
}

/** The language for writing a 3D program: the World's components and std/scene, with the world guide and its example. */
export function worldLanguage(language: string, guide: string): string {
  return languageWith(language, WORLD_COMPONENTS, guide)
}

/**
 * The generation prompt with its catalogue cut to `kinds` and its advice on composing screens of sections replaced by
 * `guide`: for a program, or a part of one, that may use only those components.
 */
export function languageWith(language: string, kinds: string[], guide: string): string {
  let catalogue = describeCatalogForPrompt(new Set<string>(kinds))
  let start = language.indexOf('{{UI_CATALOG}}')
  if (start < 0) { start = language.indexOf('UI constructors (all return ui.View):') }
  let end = language.indexOf('Clock -- time.')
  if (start < 0 || end <= start) { return language + '\n\n' + catalogue + '\n\n' + guide }
  return language.substring(0, start) + catalogue + '\n\n' + guide + '\n\n' + language.substring(end)
}

const CHANGE_RULES: string = 'Make the change asked for, and nothing else: keep every other behaviour, the look, and the ' +
  'names and types of the state fields that stay. Answer with edits, not the whole program. Write one block per change:\n' +
  '<<<<<<< SEARCH\n' +
  'lines copied exactly from the program\n' +
  '=======\n' +
  'the lines that replace them\n' +
  '>>>>>>> REPLACE\n' +
  'Each SEARCH part must match exactly one place in the program: copy whole lines, with enough of them to be unique. ' +
  'A new field of AppState is added to the class, to init() and to every object literal that builds an AppState. ' +
  'Write nothing outside the blocks. Only when most of the program has to change, answer with the whole program instead. ' +
  'If the change cannot be made on this phone at all -- it needs a live camera picture, the person\'s location, a sound or ' +
  'notification while the app is closed, data the phone does not give the app -- answer only <cannot>one short sentence for ' +
  'the person, in plain words about their phone and its apps: what this app cannot do, and why, and what it does instead if ' +
  'anything; never mention the language, the program or code</cannot>, and change nothing. Never fake it.'

/** For a scene: in a whole program the section's __PASSTHROUGH__ has been written out, so the guide is read with that. */
const SCENE_IN_PROGRAM: string = '\nThe scene below is already part of a whole program: where the guide says to return only ' +
  'the fields a handler changes with __PASSTHROUGH__, this program writes every field out; keep doing that. A setting the ' +
  'change adds that the scene settles from (a new kind of bet, a choice) is copied into the scene\'s own fields when the ' +
  'motion starts, beside the ones already copied there, and settled from that copy: the form may change while it moves.\n'

/** Whether every component the program builds is one of `kinds`. */
function usesOnly(source: string, kinds: string[]): boolean {
  let found = source.match(new RegExp('ui\\.([A-Z][A-Za-z]*)\\(', 'g'))
  if (found === null) { return true }
  for (let call of found) {
    if (kinds.indexOf(call.substring(3, call.length - 1)) < 0) { return false }
  }
  return true
}

/**
 * The language for changing a 3D program: the world route's (its few components and the guide) for one built of them,
 * else the whole catalogue with the guide after it, since a screen of lists with a world among them uses more.
 */
function worldEditLanguage(source: string, request: CodeGenerationRequest): string {
  return usesOnly(source, WORLD_COMPONENTS) ? worldLanguage(request.language, request.worldGuide) : request.language + '\n\n' + request.worldGuide
}

export function renderProductionCode(request: CodeGenerationRequest): RenderedCode {
  if (request.kind === 'conversation-turn') {
    if (request.conversation === null) { throw new Error('Conversation writing requires conversation input') }
    let rendered = new RenderedCode()
    rendered.template = 'production-conversation-v1'
    rendered.outputContract = 'code-or-tool-calls-v1'
    // The ordered role messages (including reasoning/tool results) remain in the typed request.
    rendered.user = JSON.stringify(request.conversation!.messages)
    return rendered
  }
  if (request.kind === 'native-program') {
    if (request.native === null) { throw new Error('Native writing requires sampler input') }
    let rendered = new RenderedCode()
    rendered.system = request.native!.systemPrompt
    rendered.user = request.native!.userPrompt
    rendered.template = 'production-native-program-v1'
    rendered.outputContract = request.native!.repairByEdit ? 'program-edits-v1' : 'whole-program-v1'
    return rendered
  }
  if (request.kind === 'section') { return renderProductionSection(request) }
  if (request.section !== null) { throw new Error('Section input is only valid for section writing') }
  if (request.kind === 'function-holes') {
    if (request.functionHoles === null) { throw new Error('Function-hole writing requires functionHoles input') }
    let messages = buildCloudHolePrompt(request.functionHoles!)
    let holes = new RenderedCode()
    holes.system = messages[0]
    holes.user = messages[1]
    holes.template = 'production-hole-v1'
    holes.outputContract = 'hole-bodies-json-v1'
    return holes
  }
  if (request.functionHoles !== null) { throw new Error('Function-hole input is only valid for function-hole writing') }
  let out = new RenderedCode()
  out.template = 'production-' + request.kind + '-v1'
  if (request.kind === 'program-repair') {
    out.system = request.languageStyle === 'surface' ? surfaceLanguage(request.language, request.guide) :
      (request.languageStyle === 'scene' ? request.language + SCENE_GUIDE + SCENE_IN_PROGRAM : request.language)
    out.user = 'The program:\n' + request.source + '\n\n' + repairPrompt('Request: ' + request.prompt, request.problem, true, request.source)
    out.outputContract = 'program-edits-v1'
  } else if (request.kind === 'surface') {
    out.system = request.world ? worldLanguage(request.language, request.worldGuide) : surfaceLanguage(request.language, request.guide)
    let design = request.design.length > 0 ? request.design : 'None given: design the scene yourself from the request.'
    let moves = !request.world || request.travel === 'none' ? '' : request.travel === 'self' ? '\nSomething in it travels by itself (scene.path or scene.wander).' :
      request.travel === 'steered' ? '\nThe person steers something in it (scene.player).' :
      '\nSomething in it travels by itself (scene.path or scene.wander), and the person steers something (scene.player).'
    out.user = 'Request: ' + request.prompt + '\n\nDesign (' + request.title + '):\n' + design + moves +
      '\n\nWrite the complete program for it on one ' + (request.world ? 'ui.World' : 'ui.Surface') + '. Output the source only.'
    out.outputContract = 'whole-program-v1'
  } else if (request.kind === 'surface-edit') {
    out.system = request.plain ? request.language : (request.world ? worldEditLanguage(request.source, request) :
      (request.game ? surfaceLanguage(request.language, request.guide) : request.language + SCENE_GUIDE + SCENE_IN_PROGRAM))
    out.user = 'The program:\n' + request.source + '\n\nIt was made for: ' + request.prompt + '\n\nThe change asked for now: ' + request.change +
      '\n\n' + CHANGE_RULES
    out.outputContract = 'program-edits-or-program-v1'
  } else if (request.kind === 'program-rewrite') {
    out.system = request.language
    out.user = 'The program:\n' + request.source + '\n\nIt was made for: ' + request.prompt + '\n\nThe change asked for now: ' + request.change +
      (request.phone.length > 0 ? '\n\nPhone functions found (the only targets the program may call besides those it calls):\n' + request.phone : '') +
      '\n\nEdits of this program could not make the change. Write the whole program again with the change made, and ' +
      'nothing else changed: keep every other behaviour, the look, and the names and types of the state fields that stay. Call ' +
      'only phone targets the program already calls or that are among the phone functions found. Answer with the whole program ' +
      'and nothing before or after it.'
    out.outputContract = 'whole-program-v1'
  } else if (request.kind === 'widget') {
    out.system = languageWith(request.language, CARD_KINDS, widgetRefinementPrompt(false))
    out.user = 'The program:\n' + request.source + '\n\nIt was made for: ' + request.prompt + '\n\nThe home-screen widget should show: ' + request.change
    if (request.previous.length > 0 || request.problem.length > 0) {
      out.user += '\n\nYour previous answer:\n' + request.previous + '\n\nIt does not work: ' + widgetRepairNote(request.problem) + '\nWrite the widget again.'
    }
    out.outputContract = 'widget-declarations-v1'
  } else { throw new Error('Unsupported code task: ' + request.kind) }
  return out
}

/** Contract decoding is shared by cloud and local. The workflow still validates bodies against trusted hole metadata. */
export function decodeProductionCode(result: CodeGenerationResult, rendered: RenderedCode,
    request: CodeGenerationRequest): CodeGenerationResult {
  if (request.kind === 'function-holes') {
    if (rendered.outputContract !== 'hole-bodies-json-v1' || request.functionHoles === null) {
      throw new Error('Unsupported function-hole output contract: ' + rendered.outputContract)
    }
    result.holeBodies = result.text === null ? null : parseCloudHoleAnswer(result.text, request.functionHoles!.holes)
  }
  return result
}
