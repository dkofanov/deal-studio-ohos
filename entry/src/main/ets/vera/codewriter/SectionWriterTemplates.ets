import { SectionWriterRequest } from './SectionWriter'
import { CodeGenerationRequest, RenderedCode } from './CodeWriter'
import { ASK_TARGET, ASK_RULE } from '../VeraAsk'
import { isScene } from '../VeraCompose'
import { SCENE_GUIDE } from '../agent/AgentScene'
import { APP_CONTRACT, appContext, appPresentation } from '../agent/AgentAppContract'
import { SEARCH_MARK, SPLIT_MARK, REPLACE_MARK } from '../VeraRepair'

const CONTRACT: string = '\n\nNow you do not write a whole program. You add ONE section to a VERA-L program that already exists, ' +
  'and you write only that section, in exactly this form and nothing else:\n' +
  '<classes>\nany @jsonable record classes the section needs, or nothing\n</classes>\n' +
  '<fields>\none state field per line, as  name: type = initial value  (or nothing)\n</fields>\n' +
  '<functions>\nthe handlers and helper functions the section needs\n</functions>\n' +
  '<view>\nstatements that build the section and add it with sections.push(ui.Section(...));\n</view>\n' +
  'Rules for the section:\n' +
  '- Begin the name of every class, field and function with c_ (classes with C_), so nothing clashes with the program.\n' +
  '- A handler returns only the fields it changes, followed by __PASSTHROUGH__ just before the closing brace, which stands ' +
  'for every other field of the state kept as it is: return {c_count: state.c_count + 1__PASSTHROUGH__};\n' +
  '- The view statements run inside view(state): they may read any state field, but the local variables of the program\'s ' +
  'other sections are not visible there.\n' +
  '- Do not repeat, change or restyle anything the program already has. Do what the section must do, completely.\n' +
  '- If the program already has a clock (Start, Stop, Reset buttons, a time shown) or a list of entries with its own Add button, ' +
  'the section draws no clock, no Start/Stop/Reset buttons and no second list of the same entries: it works with that state and shows only what is new.\n' +
  '- A message about an empty or wrong field (such as "Enter a task name") is shown only after the person has tried to add it, never while the field is still untouched.\n' +
  '- Show each piece of information once: no heading and caption that say the same thing, and no second view (a table, "splits") of entries the program already lists in rows. ' +
  'A figure is a progress bar or a number, not both; a list the program already has (its stops, its entries) is not listed again with a ' +
  'button added to each row -- the button goes where the program can take it, or the section names the item to act on; and one set of tabs ' +
  'or switches for one choice.\n' +
  '- A list the section keeps that starts empty has its own way to add to it, and to remove from it: an empty list nothing can fill is a ' +
  'dead end (Chore stars: "No rewards yet" with no way to add one).\n' +
  '- Every number the section shows is worked out from something on the screen or named in the request: progress toward a goal needs the ' +
  'goal, set on the screen or fixed by the request, not a percent of nothing.\n' +
  '- Never write a phone number, address or other real-world contact the request did not give: a made-up number (such as +1 800 555 0100) looks real to the person. ' +
  'Show a field for the person to fill in, or say to call their local emergency number.\n'

/** How a section is mended: SEARCH/REPLACE blocks against its own text (VeraRepair.ets applies them). */
const SECTION_EDIT_RULES: string = 'Mend your section by edits, not by writing it again. Write one block per change:\n' +
  SEARCH_MARK + '\n' +
  'lines copied exactly from your section above\n' +
  SPLIT_MARK + '\n' +
  'the lines that replace them\n' +
  REPLACE_MARK + '\n' +
  'Each SEARCH part must match exactly one place in your section -- not in the program so far -- so copy whole lines, with ' +
  'enough of them to be unique; to add a function or a field, replace a nearby line with itself and the new lines. Fix what ' +
  'failed and anything else that would fail the same way. Write nothing outside the blocks, except <cannot need="...">...' +
  '</cannot> for a need this phone cannot do.'

/** What <cannot> holds: it is shown to the person on the screen, in place of what could not be built. */
export const CANNOT_FORM: string = 'one short sentence for the person using the app, in plain words about their phone and its apps: ' +
  'what this app cannot do, and why. Never mention the language, the section, sdk.call or code'

/** A need that cannot be done is declined on its own; the others are still written. */
const DECLINE_RULE: string = '- When some of the needs cannot be done but others can, write the section for the ones that can and add, for each one ' +
  'that cannot, <cannot need="the need, copied exactly">' + CANNOT_FORM + '</cannot> beside it. Answer a bare <cannot> only when none can be done.\n' +
  '- A need declined has no button or row that claims to do it. If the section offers the nearest thing instead (an event in the ' +
  'phone calendar for a notification it cannot send), its button says that thing ("Add to calendar"), and the <cannot> sentence ' +
  'says what is offered instead. A notice saying it cannot beside a button named for the same thing reads as broken.\n' +
  '- A need the section does in its own way is done, not declined: guidance written out as rows is the care card or tips card ' +
  'asked for, a list is a "card", a field the person fills in is a setting. <cannot need> is only for what the person does not get ' +
  'at all on this screen, never for how it looks.\n'

/** The rule for phone calls: none, or only the targets the phone's lookups found. */
function phoneRule(phone: string): string {
  if (phone.length === 0) {
    return DECLINE_RULE + '- The section never calls sdk.call, except "' + ASK_TARGET + '" as said below: what the phone does is not its job.\n' +
      '- Words written from what the person entered (suggestions, recipes, ideas) are never declined: "' + ASK_TARGET + '" writes them.\n' +
      '- If the section cannot really do it with this language and these components -- it needs a live feed from somewhere ' +
      'the phone cannot reach, the person\'s location or data the phone does not hold -- decline that need as above, beside the rest; a bare <cannot>' + CANNOT_FORM +
      '</cannot> only when none of the needs can be done. Never fake it with made-up data.\n' +
      '- A camera view is not declined: use ui.Camera, which shows a live preview inside the app and hands the handler the ' +
      'captured photo as a file URI. Do not use sdk.call camera targets for a screen that should keep the preview inside itself.\n'
  }
  return DECLINE_RULE + '- What the phone or another app must do, the section does with sdk.call from a handler, calling ONLY targets from ' +
    '"Phone functions found" in the request (and "' + ASK_TARGET + '", as said below), copied exactly, with the parameters they show, values from the screen\'s state. ' +
    'Its answer handler shows what came back: an answer starting with "declined" or "error" is a failure, anything else succeeded.\n' +
    '- A function that opens another app with the action ready for the person to confirm (a message filled in, a contact ' +
    'form, a route) does the job: use it, and say on the screen that the person confirms it there.\n' +
    '- Before answering <cannot>, go through the phone functions found for each need: when one does it -- even by parts, ' +
    'such as audio samples written to a renderer, or the flashlight switched on and off -- write the section with it.\n' +
    '- A need worded as something to do inside this app that the app cannot do (it has no such component) is not refused ' +
    'if a function found does the nearest useful thing for the person -- shows or opens the same thing in the app made for it: ' +
    'write the section with that function, and say in a line on the screen what it does instead.\n' +
    '- Words written from what the person entered (suggestions, recipes, ideas) are never declined: "' + ASK_TARGET + '" writes them, as said below.\n' +
    '- A camera view is not declined: use ui.Camera, which shows a live preview inside the app and hands the handler the ' +
    'captured photo as a file URI. Do not use sdk.call camera targets for a screen that should keep the preview inside itself.\n' +
    '- If none of the phone functions found does what is needed, or it needs something the phone cannot give a program ' +
    '(a live feed from somewhere the phone cannot reach, the person\'s location), decline that need as above, beside the rest; a bare <cannot>' + CANNOT_FORM +
    '</cannot> only when none of the needs can be done. Never fake it, never pretend a call happened, ' +
    'never call a target that is not listed.\n'
}

/** The targets the phone's lookups found, as the "call" or "target" of each result. */
export function foundTargets(phone: string): string[] {
  let out: string[] = []
  let patterns: RegExp[] = [new RegExp('sdk\\.call\\(\\\\?"([^"\\\\]+)\\\\?"', 'g'), new RegExp('"target"\\s*:\\s*"([^"]+)"', 'g')]
  for (let pattern of patterns) {
    let m: RegExpExecArray | null = pattern.exec(phone)
    while (m !== null) {
      if (out.indexOf(m[1]) < 0) { out.push(m[1]) }
      m = pattern.exec(phone)
    }
  }
  return out
}


export function renderSectionWriterRequest(request: SectionWriterRequest): string[] {
  let found = foundTargets(request.phone)
  let phone = found.length > 0 ? request.phone : ''
  let scene = request.needs.some((n: string): boolean => isScene(n))
  let system = request.language + (request.appPlan === null ? CONTRACT : APP_CONTRACT + appPresentation(request.appPlan!)) + phoneRule(phone) + ASK_RULE + (scene ? SCENE_GUIDE : '')
  let asked = 'Request: ' + request.prompt + '\n\nThe section must do:\n- ' + request.needs.join('\n- ') +
    (request.inputs.length > 0 ? '\n\nThe person sets these on the screen and nothing else uses them yet; the section uses them:\n- ' +
      request.inputs.join('\n- ') : '') +
    (request.parts.length > 0 ? '\n\nThe program already has these: use them, do not make your own:\n- ' + request.parts.join('\n- ') +
      '\n\nNothing they show is shown again: no second list, total, chart, Remove last or Start over button. While what the section ' +
      'works from is still empty, it shows one plain line saying what will appear and when, never a ui.EmptyState: the list above ' +
      'already has one (two empty states one under the other read as a broken screen).' : '') +
    (request.facts.length > 0 ? '\n\nFixed numbers the app uses:\n- ' + request.facts.join('\n- ') : '') +
    (phone.length > 0 ? '\n\nPhone functions found (the only targets the section may call):\n' + phone : '') +
    (request.appPlan !== null ? appContext(request.appPlan!) :
      (request.whole ? '\n\nThe program has nothing yet but its header: your section is the whole screen, everything the request ' +
        'asks for. It may push several ui.Section(...) in its view.' : '')) +
    (request.previous.length > 0 ? '\n\nThe section as it is now. Change it as the section must do above, and keep everything ' +
      'else it does, its look and the names and types of its fields; write the whole section again, changed, in the same form:\n' +
      request.previous : '') +
    '\n\nThe program so far, which the section joins (do not repeat it):\n' + request.program
  return [system, asked]
}

export function renderProductionSection(request: CodeGenerationRequest): RenderedCode {
  if (request.kind !== 'section' || request.section === null || request.functionHoles !== null) {
    throw new Error('Section writing requires only section input')
  }
  let messages = renderSectionWriterRequest(request.section!)
  let out = new RenderedCode()
  out.system = messages[0]
  out.user = messages[1]
  if (request.mode === 'edit') {
    out.user += '\n\nYour section:\n' + request.previous + '\n\nIt failed:\n' + request.problem + '\n\n' + SECTION_EDIT_RULES
  } else if (request.mode === 'rewrite') {
    out.user += '\n\nYour section was:\n' + request.previous + '\n\nIt failed:\n' + request.problem + '\n\nWrite the whole section again, fixed, in the same form.'
  } else if (request.mode !== 'initial') {
    throw new Error('Unsupported section attempt mode: ' + request.mode)
  }
  out.template = 'production-section-prompts-v1'
  out.outputContract = request.mode === 'edit' ? 'section-edits-or-section-v1' : 'production-section-v1'
  return out
}
