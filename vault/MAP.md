# Find code, tests, and requirements

| Topic | Search first | Main regression tests |
| --- | --- | --- |
| Host event, command, or tool registration | `hooks/hooks.json` → `hooks/register.tsx`. Search the literal `on('...')` event or command name. | `tests/devices.test.tsx`, `tests/usage-pilot.test.tsx` |
| Cost, tariff, and model estimate | `hooks/pricing.ts` → `ratesFor`, `costOf`, `contextCost`, `estimateTurn`. Search `cacheSavings` in `hooks/brain.ts`. | `tests/models.test.ts`, `tests/usage-pilot.test.tsx`, `tests/scan.test.ts` |
| Transcript indexing and durable usage | `hooks/scan.ts` → `readTranscript`, `fitCache`, `summarize`, `windowStarts`. Search `saveLedger` in `hooks/register.tsx`. | `tests/scan.test.ts`, ledger tests in `tests/devices.test.tsx` |
| Cache evidence, limits, and pings | `hooks/register.tsx` → `withUsage`, `keepWarm`, `lastRefreshAt`, `turn.step`. `hooks/brain.ts` → `cacheState`, `projectAtReset`. | `tests/usage-pilot.test.tsx`, `tests/devices.test.tsx` |
| Sync transport, device identity, and credentials | `hooks/sync.ts` → `identify`, `nextDoc`, `asDoc`, `syncOnce`. Search `LINK_KEY` and `placeTarget` in `hooks/register.tsx`. | `tests/sync.test.ts`, `tests/devices.test.tsx` |
| Preflight, handoff, and context suggestions | Search `prompt.submit`, `preflight`, and `handoff` in `hooks/register.tsx`. `hooks/brain.ts` → `preflightPrompt`, `parseAnalysis`, `measureContext`. | Pane and model-stub cases in `tests/usage-pilot.test.tsx`, `tests/devices.test.tsx` |
| UI and formatting | `hooks/ui.tsx` → `bandView`, `statsView`, `preflightView`, `handoffView`. Formatting in `hooks/fmt.ts`. | UI mount cases in `tests/usage-pilot.test.tsx`, `tests/devices.test.tsx` |
| Editions (Light, Pro) | `hooks/edition.ts` → `has`, `PRO_FEATURES`. Search `placeCommands`, `setEdition`, `PRO_COMMANDS` in `hooks/register.tsx`, `insightsView` in `hooks/ui.tsx`. Pro logic in `hooks/pro.ts`. | Edition cases in `tests/devices.test.tsx`, `tests/import.test.ts` |
| Import from Usage Pilot | `hooks/importer.ts` → `planImport`, `pickStores`, `fitLayer`, `asLayer`. Search `importFrom`, `applyImport`, `undoImport`, `LEGACY_KEY` in `hooks/register.tsx`, `withLegacy` in `hooks/scan.ts`. | `tests/import.test.ts`, import cases in `tests/devices.test.tsx` |
| Store writes shared by sessions | Search `versioned`, `setIfVersion`, `change` in `hooks/register.tsx`. Roll-up in `hooks/scan.ts` → `coarsen`, `fitCache`. | Ledger and stop cases in `tests/devices.test.tsx`, `tests/import.test.ts` |
| Keep-warm policy and cache reports | `hooks/warm.ts` → `decideWarm`, `returnChance`. `hooks/cachepro.ts` → `reuseOf`, `timelineLines`, `healthLines`. Search `keepWarm` and `hostCache` in `hooks/register.tsx`. | `tests/warm.test.ts`, `tests/cachepro.test.ts` |
| Money: plan value, budgets, pace, prices | `hooks/money.ts` → `roiLines`, `monthBudget`, `resetLines`, `untrackedLines`. Custom and dated prices in `hooks/pricing.ts` → `parseCustomRates`, `ratesFor`. | `tests/money.test.ts`, `tests/cachepro.test.ts` |
| Routing (Pro, off by default) | `hooks/routing.ts` → `classify`, `recommend`, `allowlist`, `boundEffort`. Search `turnRoute`, `isRouteHeld`, `refused` in `hooks/register.tsx`. | `tests/routing.test.ts`, `tests/models.test.ts`, routing cases in `tests/devices.test.tsx` |
| Context, handoff check, redaction, preflight correction | `hooks/context.ts` → `redactSecrets`, `handoffQuality`, `ways`, `growth`, `calibrate`, `promptDiff`. Search `startHandoff`, `preflight-cal` in `hooks/register.tsx`. | `tests/context.test.ts` |
| Requests, tools, subagents, ranges, exports | `hooks/analytics.ts` → `parseFilter`, `sumRange`, `toolLines`, `agentLines`, `exportText`. Search `isTracking`, `on('tool.call'`, `on('agent.spawn'`, `reqlog` in `hooks/register.tsx`. | `tests/analytics.test.ts` |
| Encryption | `hooks/crypt.ts` → `seal`, `open`, `pbkdf2`, `asEnvelope`, `keyRing`. Used by `syncOnce` (`SyncMore`) in `hooks/sync.ts` and by `sealAs` in `hooks/register.tsx`. | `tests/crypt.test.ts` (reference values from Node), encryption cases in `tests/sync.test.ts` |
| Devices' health, accounts, backup, storage | `hooks/fleet.ts` → `syncLines`, `syncWait`, `addUsage`, `restorePlan`, `storageLines`. The session side is the `fleet` action in `hooks/register.tsx`. | `tests/fleet.test.ts` |
| The bar's look, language, settings by source, setup, search | `hooks/face.ts` → `bandConfig`, `settingsLines`, `resetPlan`, `searchLines`, `freshnessLines`. `hooks/i18n.ts` → `detectLang`, `tr`. `bandView` in `hooks/ui.tsx`. | `tests/face.test.ts` |
| Advice, simulations, own rules and metrics, notes, task list | `hooks/lab.ts` → `adviceLines`, `simulateWarm`, `parseExpr`, `parseRules`, `fingerprint`, `classify` (failure kinds), `logLines`. | `tests/lab.test.ts` |
| Other providers | `hooks/providers.ts` parses Codex, Gemini CLI and export data; `shareOf`, `asShared`, `withShared` are what devices share. `hooks/provider-files.ts` reads local files. In `hooks/register.tsx`: `scanProvider`, `refreshProviders` (by the timer), `sharedProviders`, `docExtra`, and the `providers` branch of `fleet`. | `tests/providers.test.ts`, `tests/plans.test.ts`, provider cases in `tests/devices.test.tsx` |
| Plans and offers | `hooks/plans.ts` → `parsePlans`, `priceAt`, `planLines`, `endingOffers`. Search `claudePrice`, `checkOffers`, `topic('plans'` in `hooks/register.tsx`. | `tests/plans.test.ts` |
| A Pro report | Search `topic('<name>'` in `hooks/register.tsx`: a plain function over `Facts`. A report that writes or needs the session is a branch of the `usage-pro` handler or of the `fleet` action. | Report cases in `tests/devices.test.tsx` |
| Invariants, failures and time budgets | — | `tests/property.test.ts` (seeded inputs), `tests/bench.test.ts`, the write-miss and safe-mode cases in `tests/devices.test.tsx` |
| Settings, state shapes, and packaging | `.claude-plugin/plugin.json`, `hooks/state.ts`, `types/index.d.ts`. Search `SHAPES` in `tests/usage-pilot.test.tsx`. | Native validation and the affected state integration tests |

### Existing commands and tool

All registrations are in `hooks/register.tsx`. Search by exact name.

- `/tokens` opens usage stats or returns a text summary. It also handles export.
- `/devices` handles the device view, linking, and coordination. Test with fakes and synthetic credentials.
- `/cache` summarizes cache status. `/keepwarm` controls the baseline preference.
- `/preflight`, `/handoff`, and `/handoff-load` handle reviewed prompt or context workflows.
- `/edition` shows and switches the edition. `/usage-import` previews, applies, undoes and lists the import. `/usage-stop` is the emergency stop.
- `/usage-setup`, `/usage-help` and `/usage-notices` run in both editions.
- Pro only, registered while Pro runs: `/usage-pro` (one command, about seventy reports as topics), `/usage-profile`, `/usage-diagnostics`.
- `usage_report` is the usage-report tool registered for Cowork. Search `REPORT_TOOL` or `tool.run` for the implementation. Use a fixture to verify it.
- Codex and other MCP clients: `codex/server.mjs` (stdio MCP server, tools `usage_summary`, `usage_breakdown`, `provider_usage`, `export_usage`) and `codex/SKILL.md`. `scripts/make-plugins.mjs` turns `hooks/fmt|pricing|scan|providers|provider-files.ts` into `server/lib/*.mjs` and writes `plugins/usage-pilot-{lite,pro}-codex` and `.agents/plugins/marketplace.json`. Check with `node scripts/check-mcp.mjs`.

### Planning IDs

Pick a single row of the [full register](../../REQUIREMENTS.md). Use a section heading to locate associated behavior settings.

| IDs | Scope |
| --- | --- |
| 01.xx–03.xx | Bug fixes, cache, costs, budgets |
| 04.xx–06.xx | Routing, context and handoffs, analytics |
| 07.xx–08.xx | Sync and devices, UI and accounts |
| 09.xx–10.xx | Engineering and privacy, experiments and provider support |

Read [BUGFIXES.md](../../BUGFIXES.md) for an individual defect, [ARCHITECTURE.md](../../ARCHITECTURE.md) for a relevant boundary, and [TESTING.md](../../TESTING.md) for a specific acceptance area. Use [RELEASE.md](../../RELEASE.md) when working on naming, licensing, packaging, or visibility.
