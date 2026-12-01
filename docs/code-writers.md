# Code-writer boundary

The baseline is upstream `184bb0ce8c38a0dfdd3efe14669f8bae0932748e`.
Planning, Jev selection, shared-state ownership, assembly, validation, retries,
thinking attempts, budgets and cancellation remain workflow responsibilities.
The local **writer** is not the local Jev selector.

## Requests and providers

**`codeAsk(CodeGenerationRequest): Promise<CodeGenerationResult>` is the single writing boundary.**
Sections, programs, widgets and catalogue function bodies all return
`CodeGenerationResult`; there is no separate section provider/request/result API.

- `vera/codewriter/CodeWriter.ets`: common request, provider and result. Requests carry kind,
  optional explicit scenario, attempt/feedback, output budget and thinking. Results
  retain raw text, finish reason, provider/template/contract identity and, for
  function holes, decoded `holeBodies` (null = unavailable; empty map = unusable).
- `vera/codewriter/SectionWriter.ets`: section-specific **input payload**, supplied as
  `request.section`: app plan/screens, existing section, integration source and
  requirements. `SectionWriterTemplates.ets` renders upstream section/app/refinement
  prompts, including camera/scene instructions and initial/rewrite/edit contracts.
- `vera/codewriter/HoleProvider.ets`: function-hole input payload (`request.functionHoles`),
  resolved signatures, SDK context and failing-key feedback. `CloudHoleProvider.ets`
  owns the production JSON rendering/decoding; core validation, subset repairs and
  default-body behavior remain in `VeraHoles.ets`.
- `vera/codewriter/CodeWriterTemplates.ets`: dispatches production rendering and decoding for
  every writing kind, including program repair, surface/world, edits, widget
  declarations, whole-program rewrite, sections and function holes. Distinct
  response contracts remain distinct; unification does not flatten their inputs.
- `CloudCodeProvider.ets`: default production rendering, decoding and cloud transport.
  `CloudSectionProvider.ets` is only a compatibility export of the common factories.
- `LocalWriterProvider.ets`: the **same renderers, decoding and response contracts**,
  with an explicitly supplied local transport. No alternate local template, grammar,
  budget cap, repair policy, output rewriting or cloud fallback.

`AgentAppHost` still selects cloud by default and preserves operation cancellation
and the off-main-thread widget checker. It does not automatically enable a local
phone model. Local transport must support the requested contract, context, thinking
and output allowance or fail explicitly; an 8K lab server is not presumed able to
handle production prompts or a 12000-token widget thinking answer.

`AgentHost.codeAsk` is the one injected function for **all** writing. The host
constructor chooses cloud or local; workflows never see a provider instance,
provider registry or routing API. Request kind/payload chooses rendering and
response decoding inside that function. `codeScenario()` supplies log labels:

- sections: `section`, `app`, `section-refine`;
- code: `program-repair`, `surface`, `world`, `program-edit`, `surface-edit`,
  `world-edit`, `widget`, `program-rewrite` (harness);
- catalogue function bodies: `function-holes`.

An operation keeps its injected callback for repairs and thinking retries; no
inference provider is selected or switched by the workflow. `BlockCalls.codeAsk`
and `fillHoles` use the same typed callback as sections/programs/widgets. A null
host callback means writing is unavailable. Rendering/transport/decoding factories
return closures, not exposed provider objects. Historical text fixture adapters
live in `codeask-test-loader.js`, not on the application `AgentHost`.

Legacy Generate-page, chat fallback and UI A/B code generation now use `DeepSeekEngine.runCodeWorkflow`.
That method is a **workflow**, not a transport: it executes discovery/search tools,
owns the round/search budgets and asks the selected typed callback once per model
turn (`conversation-turn`). Ordered messages, tool calls, reasoning, token usage
and finish reason survive the boundary. `prepareCodeWorkflow/resumeCodeWorkflow` also freezes the legacy conversation's
initial messages, sampler inputs, thinking and search capability as JSON data.
The optional callback is selected once;
tool rounds never switch it. Streaming/progress/cancellation remain operation-scoped.
GeneratePage passes its optional callback through agent/edit/widget/native/legacy
paths; chat fallback and UI A/B expose the same optional typed injection.
The on-device whole-program path uses `codewriter/NativeCodeAsk.ets` and a
`native-program` payload preserving its sampler/grammar/previous-source inputs.
`generate()` on DeepSeekEngine is retained only as a compatibility workflow alias.

**Server mode is a separate remote-workflow delegation.** `/compile` controls
planning, generation and checking on a different host. It is not labelled or
benchmarked as a writer transport and is never an automatic writer fallback.
Changing its internal writer requires a server-side implementation, unavailable
in this repository. Planner/Jev/content/lookup remain distinct dependencies.

This is boundary unification, **not declarative provider profiles**: no
profile catalogue/loader or compatibility-checked template/contract registry is
introduced here. Workflow routing is still upstream control flow; writer kind
selects rendering/decoding, not a new workflow.

## Serializable preparation and continuation

`prepareScreen/resumeScreen`, `prepareAgent/resumeAgent`, `prepareSections/resumeSections`,
`prepareHole/resumeHole` and `prepareSectionEdit/resumeSectionEdit` are shared production
seams. Preparation finishes all invoked lookups/content/source calls before returning.
The normal app host uses the paired block seam; compatibility hosts can still provide
an atomic `fillBlocks`. `agent/PreparedOperation.ets` exposes typed operation inputs
for buildScreen, direct runAgent, section edit, program edit, widget, settle/repair,
legacy tool-enabled generation and native-program generation.
Edits/widgets/settle need no external preparation beyond their explicit inputs.

Prepared values contain data only, with explicit Map/non-finite-number encoding
(`PreparedData.ets`). Resume copies the state and reconstructs assembly functions
and ScreenPlan/Composition methods. It never serializes a closure or a running stack.
Checks, retries and response-induced lookups remain ordinary workflow control flow.
See `tools/codewriter-benchmarks` for frontier proofs and the v4 frozen states.

## Host runner

Cloud remains the default. To change only the writer transport:

```bash
node tools/vera-harness/agent-run.js --coder local \
  --coder-base http://127.0.0.1:PORT/v1 --coder-model MODEL_ALIAS [existing options]
```

The local endpoint must expose OpenAI-compatible `chat/completions` with
`chat_template_kwargs.enable_thinking`, the explicit model, and `stop`/`length`
finish reasons. `writer-transport.js` sends exact production messages, the entire
workflow output budget and the runner's existing temperature. It does not use
historical `coder-provider.js` (which added instructions, capped budgets and
adapted outputs). HTTP/context/model/transport errors are explicit, not retried
inside the provider. The existing 120-second harness transport timeout is retained.
No credentials are required by the loopback local writer.

Planning, Jev, text content, lookup and refinement-suggestion calls retain upstream
providers. Thus local-writing runs can still make paid cloud calls for those
operations. All writer calls continue through `asked` into `asks.jsonl`, including
catalogue holes and refinement/repair calls, with model, finish reason and usage.

## Checks (no model or phone)

```bash
node tools/vera-harness/codewriter-boundary-check.js
node tools/vera-harness/writer-provider-check.js
node tools/vera-harness/writer-parity-check.js /path/to/clean-upstream/entry/src/main/ets
node tools/vera-harness/hole-provider-check.js
node tools/vera-harness/section-fill-check.js
node tools/vera-harness/template-suite.js
```

Parity executes identical fixtures against the upstream source and both cloud and
local structured providers. Current coverage: agent 79, app-plan 24, surface/world
route 26, ordinary/surface/world edit 15, widget 11, scene-hole 3: **158 leaf
prompt/budget/thinking matches per provider**. Camera-review also runs but has no
writer calls; it is not counted as writer parity. A separate catalogue-hole check
matches the initial/repair prompt pair, including the failing-key subset. These are mocked inference
compatibility checks, not model quality, full application acceptance or an ArkTS
build. Historical 116-call parity belongs to the old baseline, not this migration.
Historical planning captures, their replay tools, and experimental raw/syntax
provider tests are preserved separately on the temporary research branch; they
are not dependencies of these production-provider checks. No full-suite-green,
live-model quality or device-validation claim follows from the targeted checks.

## Separate template lab

The new local HTTP transport was also tried once against the existing
`qwen3-0.6b` endpoint with a 16-token `OK` smoke request. It timed out at the explicit
10-second test deadline; no response or quality result was obtained, and no retry,
server restart or fallback followed. That smoke test is historical, not proof of successful production inference.
The server was subsequently expanded to one 32K slot; capacity and model-quality
results must be reported separately from this refactor's mocked parity checks.

The experimental suite, templates, inference assets and historical results were
moved intact out of this checkout to `/home/huawei/vera-template-lab`. Its adapter
uses `VERA_REPO_ROOT` to read production compiler/catalogue modules. It does not
configure this production writer. See its own README for launch/check commands.
