# codewriter-benchmarks

Host/device runners execute shared production ETS workflows with one injected
`codeAsk(CodeGenerationRequest)`. Writer configurations live in `writers/`, outside
case data. No provider objects, scenario-to-writer routing or copied workflow.

## Current baseline: v4

`suites/codewriter-benchmarks-v4` contains 30 explicit serializable **pre-coding
states**, 24 writer cases and six composition-only baselines. Preparation uses
production `prepareOperation`, `prepareScreen`, `prepareAgent`, `prepareSections`
and `prepareHole`; resume reconstructs assembly functions from data and executes
production checking/assembly/repair/fallback. Maps and non-finite planner numbers
have explicit JSON encodings. Each resume copies its state.

Schema `codewriter-prepared-checkpoint-v1` records identity, packed prepared state,
and the complete initial `frontier` of structured requests plus production
rendered prompt/contract/scenario. Writer responses are withheld when capturing
and verifying this frontier. Before inference, host runs two independent JSON
resumes and compares the entire frontier, then checks the actual continuation
again. Device checks every frontier member and holds inference behind a barrier
until all expected members arrive. Neither silently serializes sibling writes.

The supported production paths currently issue sequential coding calls. A separate
parallel fixture proves that the probe records both sibling requests with neither
answer supplied. The host probe yields through the event queue; it is **not a
general asynchronous-stack serializer**. Supported prepared resumes must have no
detached timers/untracked background preparation. External calls before the first
coder response fail, rather than silently fetching fresh preparation. A future
workflow introducing delayed/background work needs an explicit accounted seam
and tests, not an assumption that queue quiescence is a universal scheduler proof.

### Provenance

v1–v3 froze a dependency execution prefix and checked only the first intercepted
writer call. Those files/hashes remain unchanged under v3; they are historical,
not the new guarantee. `migrate-prepared.js` replayed their exact dependency inputs
into production preparation **offline**, compared requests (only two new null
payload fields differ), JSON-roundtripped state and checked two withheld-response
frontiers. Each v4 case records its old hash in `migration.json`. No planning or
coding inference was recaptured. Workflow/adapter/check changes require a new
baseline/lock; never silently update historical provenance.

## Operation coverage

`agent/PreparedOperation.ets` supports `buildScreen`, direct `runAgent`,
`editSection`, `editProgram`, `writeWidget`, `settleProgram` (including induced
repair), `legacy-program` (tool-enabled turns) and `native-program`. The 30-case frozen cohort remains new-screen/non-widget data; it is not
misreported as an edit/widget cohort. Offline fixtures separately test all eight
entries. Capture jobs may supply `task.operation` with the typed operation inputs.
No pipeline DSL or serialized closures are involved.

Legacy tool-enabled whole-program generation also crosses CodeAsk once per
model turn (`conversation-turn`), while DeepSeekEngine's workflow owns tools and
round budgets. Native generation uses `native-program`. They are boundary-audited,
and have prepared operation entries tested offline, but **no frozen task cohort**.
The supplied cloud/local benchmark transports explicitly reject their tool/native
contracts until a compatible adapter is selected; they never flatten messages or
silently drop tools/grammar. Server `/compile` is an
explicit separate remote-workflow delegation, not a writer transport. Supporting
its internals requires server-side changes outside this repo.

## Dependencies and causal isolation

Prepared resumes forbid planner/Jev/content/lookup/person calls **until a coder
response is supplied**. No outstanding preparation call is carried into a state.
After a response, ordinary production verification, lookups, repairs and fallbacks
run with the configured environment. Inputs/answers/errors are journalled in
`dependencies.jsonl`; another branch's verdict on different code is never replayed.
Host lookup/person adapters return empty/null; planner/content/Jev may call their
configured services. Thus downstream live Jev remains an experimental variable:
this is matched pre-coding input, **not strict writer-only attribution of every
later difference**. Unknown pre-response dependencies fail, not fall back live.

## Run (explicit inference authorization required)

```bash
node tools/codewriter-benchmarks/check-prepared.js
node tools/codewriter-benchmarks/check-suite.js
node tools/codewriter-benchmarks/check.js
node tools/codewriter-benchmarks/check-device.js

node tools/codewriter-benchmarks/codewriter-benchmarks.js --target host \
  --suite tools/codewriter-benchmarks/suites/codewriter-benchmarks-v4/manifest.json \
  --writers tools/codewriter-benchmarks/writers/cloud-production.json,tools/codewriter-benchmarks/writers/local-production.json \
  --out /path/to/NEW_RUN
node tools/codewriter-benchmarks/report.js /path/to/NEW_RUN
```

Optional `--case ID`. Fresh sequential worker processes; no inference in tests or
reporting. Credentials use `ARKESTR_API_KEY` / `TYPESAFE_API_KEY`, not suite files.
`VERA_TYPESCRIPT_PATH` can point at the existing TypeScript installation.

Capture is explicit and may make paid **preparation** calls:

```bash
node tools/codewriter-benchmarks/capture.js --requests /path/to/cohort.json \
  --out tools/codewriter-benchmarks/suites/NEW_VERSION
```

## Device

The phone executes production workflow/compiler/checks. The capability-protected
USB-loopback relay supplies HTTP IO and journals, not workflow execution.

```bash
node tools/codewriter-benchmarks/codewriter-benchmarks.js --target device \
  --suite tools/codewriter-benchmarks/suites/codewriter-benchmarks-v4/manifest.json --prepare 1
# Explicit normal build/update from this locked checkout; never uninstall/clear data.
node tools/codewriter-benchmarks/codewriter-benchmarks.js --target device \
  --suite tools/codewriter-benchmarks/suites/codewriter-benchmarks-v4/manifest.json \
  --writer tools/codewriter-benchmarks/writers/local-production.json \
  --hdc /explicit/hdc --case pt-02-descriptive --out /path/to/NEW_DEVICE_RUN
```

Exactly one connected phone. Additive reverse port default28417, random capability,
native-caller launch guard, no project mutation/force-stop/uninstall. Source identity
is a development stamp, not installed-HAP attestation. Device uses its actual clock;
host uses fixed UTC/seed. Full request equality remains mandatory; platforms are
separate axes. **Only host simulation tested: no ArkTS build or device run.**

## Journals and interpretation

Every `calls.jsonl` attempt records its full structured request, exact messages,
budget/thinking/configuration/template/contract **before inference**, then complete
response/reasoning/usage/finish/raw reply or error. Local calls additionally record
exact `/apply-template` prefix and `/tokenize` input count. Cloud private native
prefixes are unavailable; retain exact role messages rather than invent one.

No hidden retries, caps, truncation, rewriting or fallback. Local32768 context can
still reject25K input+18K reserved output; errors stay visible. Transport120s,
case deadline10min, retained partial journals. No declarative profile registry.

Served/compile/smoke is not full correctness. Behavior probes are partial development
diagnostics; missing bindings remain unverified. Effects are audited, never executed.
Composition-only outcomes are shared baselines, not writer successes. No new paid
runs, device operations, model substitutions or service restarts accompanied v4.
