# Usage Pilot Pro and Usage Pilot Lite

The successor to Usage Pilot, a mod for Claude Code: live limits and cache timer, cost per reply, what each of your devices used, token and cost stats, keep-warm, preflight and handoff. It comes as two plugins from one source: **Usage Pilot Lite** (`usage-pilot-lite`), the small edition, and **Usage Pilot Pro** (`usage-pilot-pro`), with everything. Both run in Claude Code and Cowork, and both come for [Codex and other MCP clients](#codex-chatgpt-and-other-mcp-clients) too. It is maintained by Schattiges.

[![CI](https://github.com/Schattiges/usage-pilot-pro/actions/workflows/ci.yml/badge.svg)](https://github.com/Schattiges/usage-pilot-pro/actions/workflows/ci.yml)

**Status: pre-release (`2.0.0-alpha.4`).** Counting, reports, import and sync are covered by the native test suite and were run against real transcripts. What needs a signed-in session (a turn's cost as it happens, preflight, handoff, keep-warm pings, routing that changes a request) and what is drawn (the bar, the panes) is tested with the engine's test kit and has not yet had long real use. See [Known gaps](CHANGELOG.md#known-gaps) and [SECURITY.md](SECURITY.md).

## The two editions

| | Usage Pilot Lite | Usage Pilot Pro |
| --- | --- | --- |
| Usage bar, stats pane, devices, days to chats, tips | yes | yes |
| Preflight, auto effort, handoff, keep-warm | yes | yes |
| Import from Usage Pilot, emergency stop, safe mode | yes | yes |
| Your own bar: items, order, size, colours, keys, language | yes | yes |
| Notices with categories, quiet hours and a history; help, glossary, setup | yes | yes |
| Device sync, encrypted with a passphrase | yes | yes |
| A credential in a handoff is taken out before it is shown or saved | yes | yes |
| Insights tab: pace, plan value, where the cost went, cache health | | yes |
| `/usage-pro`: over seventy reports worked out on this computer | | yes |
| Routing: model and effort by rules, off by default | | yes |
| Request, tool and subagent log (numbers and names only) | | yes |
| Accounts told apart, backups, named profiles, diagnostics | | yes |
| Your own metrics, rules, notes and task list | | yes |
| Other providers shown apart and synced across devices: Codex, Gemini CLI, exports from ChatGPT, claude.ai and Gemini | | yes |
| Plans by provider with offers (a free week, a cheaper start) and a notice before one ends | notice | yes |
| Made for | weak laptops | strong computers |
| Looks at limits and the cache clock | every 30 s | every 10 s |
| Reads the transcripts again by itself | every 30 min, in small steps | every 5 min |
| Request and tool detail kept | none | up to 2,000 requests |

Install the one you want. The history and every fix are the same in both, and moving is one step: install the other plugin and turn the first off. At its first start it takes over what the other kept on this computer (the history, the import from Usage Pilot, the device's identity, what was learned); the plugin's settings you set again. With both turned on, Pro is the one that runs and Lite steps back and says so. The pace follows the edition while the setting **Resource profile** is `auto` (the default); set it to `minimal`, `efficient` (the pace of Usage Pilot) or `full` to choose it yourself, in either edition. Pro on a computer that reads transcripts slowly steps down to `efficient` by itself and says so. Totals, costs and cache figures are the same at every pace. Nothing in Pro calls a model or the network by itself: what does (keep-warm, preflight by itself, routing that changes a request, sync) is a setting of its own and starts off.

## Commands

Both editions:

- `/tokens`, `/devices`, `/cache`, `/keepwarm`, `/preflight`, `/handoff`, `/handoff-load`: as in Usage Pilot.
- `/edition`: which edition runs, what each holds, and how to get the other.
- `/usage-setup`: a short setup you can skip. `quick budget=50` sets a monthly budget; `advanced` lists the rest with what each costs.
- `/usage-help`: `glossary`, `explain <word>`, `network` (what can leave this computer, and whether it does now), `features`, `commands`, or any word to search.
- `/usage-notices`: the notices of this chat, the ones held back included.
- `/usage-import`: a preview of what would come over from Usage Pilot. `/usage-import apply` imports it after a backup, `/usage-import undo` takes the usage back out, `/usage-import list` shows the stores found, `/usage-import <file>` reads a store copied from another computer.
- `/usage-stop` and `/usage-stop resume`: the emergency stop for everything the plugin starts by itself.

Pro only:

- `/usage-pro` lists every report; `/usage-pro <report>` shows one, and `/usage-pro search <word>` finds one. No report asks a model. By area:
  - Money: `roi`, `plans`, `whatif`, `split`, `pace`, `budgets`, `resets`, `untracked`, `forecast [project]`, `accounts`.
  - Cache: `cache`, `timeline`, `warm`, `switch`, `simulate 10m 2h`, `backtest`.
  - Routing: `routing [why|history|perf|savings|escalate|hold|resume|reset]`, `task`, `parallel`, `project`, `rate good|bad`.
  - Context and prompts: `context`, `contextdiff`, `contextmap`, `compactions`, `handoffs`, `prompt <text>`, `preflight`, `template`, `where`.
  - What happened: `requests`, `replay`, `subagents`, `thinking`, `tools`, `mcp`, `retries`, `efforts`, `models`, `sessions`, `projects`, `heatmap`, `baseline`, `activity`, `latency`, `success`, `score`, `plugin`, `system`.
  - Over a range: `query range=7d model=opus project=app`, `export [json|csv] [by=day|model|project] … [save]`, `report [total models projects days cache] … [save]`, `dashboard [auto]`. An export or report is shown first and written only on `save`; project names are left out unless you add `names=yes`.
  - Devices and data: `sync [passphrase|settings]`, `devices`, `storage`, `backup [save] [texts] [encrypt]`, `restore <file> [apply]`, `providers`.
  - Your own: `rules`, `notes`, `note add <text>`, `queue`, `progress`, `chat`, `settings [word]`, `learning [reset …]`.
  - The plugin itself: `status`, `freshness`, `capabilities`, `advise`, `when [percent]`, `lab`, `timing [on|off]`.
- `/usage-profile export | import <file> [apply] | save <name> | list | use <name> [apply] | delete <name> | reset [apply]`.
- `/usage-diagnostics [save]`: a redacted report, shown before it is saved. `/usage-diagnostics log` is the local log of what failed.

A GitHub token for device sync goes into the plugin setting **Device sync: GitHub token**, which the app keeps as a secret. `/devices link <folder>` sets a sync folder.

## What is kept, and what leaves this computer

Everything is counted from files already on this computer, and every report is arithmetic on those counts. There is no telemetry. `/usage-help network` says, for your settings as they are, what goes where.

- **Kept here:** token counts and costs by hour, model and project folder; in Pro also, per request and tool call, its time, model, size and duration. Never a prompt, a reply or a tool's input. What you write yourself (handoffs, notes, templates, the task list) is kept because you asked, with likely credentials taken out first.
- **Device sync (off until you set it up):** one file per device with hourly token counts and costs per model and the device's name; with **Other providers** on, the same kind of counts for Codex and Gemini CLI. More goes in only where you name it in **Sync: what to share**: this month's totals of the projects you mapped to a label, settings without secrets, and what was learned as numbers (the lengths of your breaks, and how far preflight estimates were off).
- **Model calls the plugin makes itself:** keep-warm pings, preflight checks, auto effort and handoffs, each only when you turned it on or asked. `/usage-stop` holds all of them at once.

### Encryption of the device sync

Set the same **Sync passphrase** on every device and each device's file is encrypted before it leaves: ChaCha20-Poly1305, with a key made from the passphrase by PBKDF2-SHA-256. A device without the passphrase sees that files are closed to it and counts none of them; a device still writing plain files is read as before and is listed as not yet encrypted. `/usage-pro sync` shows which is which.

Three things to know, plainly:

- The app offers a plugin digests and random bytes, and no cipher. So these standard constructions are written out in this plugin ([hooks/crypt.ts](hooks/crypt.ts)) and held against reference values from an independent implementation in [tests/crypt.test.ts](tests/crypt.test.ts). They are not this plugin's design, and they have not been audited by a third party.
- Plugins run in an interpreter, so the key is made with 20,000 rounds, far fewer than is recommended for this function. The strength therefore rests on the passphrase. `/usage-pro sync passphrase` puts one of seven random words on your clipboard (about 62 bits); a short passphrase of your own is not enough.
- Encryption is on once a passphrase is set, not before: there is nowhere for a plugin to keep a key it made by itself.

### Other providers

`/usage-pro providers` shows other providers' usage. Claude totals, account limits and budgets use Claude data only.

- **Codex** reports model requests, tokens, cache use, reasoning and the latest observed limit snapshot. Set **Other providers** to `codex` or `all`, then run `/usage-pro providers codex`. Session folders from the last 35 days under `CODEX_HOME` or `~/.codex` are checked on demand. Older snapshot-only logs count confirmed increments. Files with explicit request records use those records.
- **Gemini CLI** reports model responses, input, cached input, output, thoughts and tool prompt tokens from session JSON and JSONL files. Set **Other providers** to `gemini` or `all`, then run `/usage-pro providers gemini`. This reads recent session logs under `~/.gemini/tmp`, or `$GEMINI_CLI_HOME/.gemini/tmp` when configured. Gemini web activity and live quota are unavailable.
- **ChatGPT** reports visible assistant replies by model and date from the selected branch in each conversation. Extract a [ChatGPT data export](https://help.openai.com/en/articles/7260999-exporting-your-chatgpt-history-and-data) and run `/usage-pro providers export "<absolute path to the extracted folder or conversation JSON>"`. Folder selection includes numbered `conversations-*.json` files and uses one export at a time.
- **Claude on claude.ai** (the web and desktop chats, which Claude Code's transcripts do not hold) reports assistant replies by date from the `conversations.json` of a claude.ai data export, with the same command. The export names no model.
- **Gemini on the web and in the app** reports prompts by date from the Gemini Apps activity of a Google Takeout, exported as JSON (`MyActivity.json`), with the same command. Select the file or the extracted `Takeout` folder.

  The export reader tells the three kinds apart by their content. Where an export holds the text of the replies, the report adds a token figure estimated from its length (about four characters a token) and says that it is an estimate. An export has no billed tokens, costs or live quota. It is processed in memory for the report, and neither its text nor its path is kept.
- **Other tools** can publish a device file named `usage-pilot-<id>.json` into the sync location with a provider label. `/usage-pro providers sync` shows the published request counts, tokens and cost.

Local log scanning is off by default. Once **Other providers** is on, the logs are read by themselves about every quarter hour (never faster than the transcripts are read), and with device sync on, each device's Codex and Gemini CLI numbers go into its device file: hour rows of token counts, model names and the limits Codex last reported, encrypted like the rest where a passphrase is set. Every device then shows them summed in `/usage-pro providers` and names the devices they came from, also a device that reads no such logs itself. There is no online source to read instead: neither ChatGPT nor Gemini offers an account's usage to a tool like this one, so what is shown is what their own tools logged on your computers, and what you export.

Codex and Gemini reports read up to 48 MiB per provider per run and label partial results. They show 30 days of activity from logs on this computer, which may cover more than one provider account. Cost estimates appear only for models you priced in **Custom prices**. The export report accepts up to 48 MiB of JSON per run. No provider adapter sends a network request or keeps chat text.

```json
{
  "v": 1,
  "id": "codex-laptop",
  "name": "Codex on Laptop",
  "kind": "device",
  "os": "macOS",
  "app": "1.0.0",
  "at": 1795003200000,
  "parts": { "main": { "at": 1795003200000, "models": ["gpt-x"], "rows": [[498612, 0, 3, 1200, 800, 9000, 0, 0, 42000]] } },
  "extra": { "provider": "openai" }
}
```

A device row is `[hour since 1970, index into models, requests, fresh input, output, cached input, cache writes (5 min), cache writes (1 h), cost in millionths of a dollar]`. Use `extra.provider` to identify the source.

### Plans and offers

A plan is not always its list price: a free week of Claude Pro, a cheaper first three months of ChatGPT, a free tier of Gemini. Write yours into the setting **Plans**, one per provider, with any offer on it as a price (or `free`) and the last day it holds:

```text
Claude Pro=20, free until 2026-12-18; ChatGPT=20, 10 until 2027-03-01; Gemini=free
```

- `/usage-pro plans` shows what each costs now, until when, what follows, and the sum now and once every offer has ended.
- A notice comes three days before an offer ends and on its last day, so the first paid period is no surprise. It is said once, whichever of your chats sees it first.
- A Claude plan here takes the place of **Subscription price**: `/usage-pro roi` and the Insights tab hold the period's usage against the price in force, and say so when the plan costs nothing now.
- `/usage-pro providers` names the plan beside the provider's usage.

These are the prices you wrote down. Nothing is looked up, and a plan's own limits are not known here.

## Install

It needs a recent Claude Code: the tests run on 2.1.341, and 2.1.269 is too old to load it (`claude --version` shows yours). One line, typed into Claude Code, installs it. Pick one of the two:

```text
/plugin install usage-pilot-lite --marketplace Schattiges/usage-pilot-pro
```

```text
/plugin install usage-pilot-pro --marketplace Schattiges/usage-pilot-pro
```

The same from a terminal:

```text
claude plugin install usage-pilot-pro --marketplace Schattiges/usage-pilot-pro
```

Then start a new chat. The bar appears above the prompt, and the plugin says once that it runs. From there:

1. `/usage-setup` is a short setup you can skip; `/usage-setup quick budget=50` sets a monthly budget in one go.
2. `/tokens` shows what you used. It is read from the transcripts already on this computer, so the history is there from the first minute.
3. Coming from Usage Pilot: `/usage-import` previews what would come over, `/usage-import apply` takes it.
4. Using Codex, Gemini or ChatGPT as well: see [Other providers](#other-providers). To use Usage Pilot inside Codex itself, see [Codex, ChatGPT and other MCP clients](#codex-chatgpt-and-other-mcp-clients).

Nothing needs an account, a key or a network connection, and nothing that calls a model is on until you turn it on. To update, `/plugin update usage-pilot-pro`; to remove it, `/plugin uninstall usage-pilot-pro`.

### Channels

There are two channels, each a branch that the release workflow moves:

- `stable`: the latest release without a pre-release suffix. It exists from the first such release on.
- `beta`: every release, pre-releases (`-alpha`, `-beta`, `-rc`) included.

To follow one, add the marketplace at that branch and install from it:

```text
/plugin marketplace add Schattiges/usage-pilot-pro#beta
```

Without a branch you get `main`, which is the development line. Going back is installing the version before: every release is a tag (`v2.0.0`), and the store keeps a copy of a history a newer version wrote before an older one starts its own.

It can run beside Usage Pilot while you import. While both are on, Usage Pilot keeps the commands they share (`/tokens`, `/devices`, `/preflight`, `/handoff`, `/handoff-load`, `/cache`, `/keepwarm`), this plugin says so once and leaves the bar above the prompt to Usage Pilot, so it is not drawn twice. Turn the old one off after `/usage-import` and those commands become this plugin's.

## Codex, ChatGPT and other MCP clients

Both editions also come for Codex (the CLI, the IDE extension and the Codex app in ChatGPT): **Usage Pilot Lite for Codex** (`usage-pilot-lite-codex`) and **Usage Pilot Pro for Codex** (`usage-pilot-pro-codex`). Each is a local MCP server and a skill, made from the same counting code as the Claude plugins, so the figures are the same. Codex draws nothing for a plugin, so there is no bar, pane or cache timer there: you ask in words ("how much did I use today?", "which project cost the most this month?") and Codex calls the tools.

| | Lite for Codex | Pro for Codex |
| --- | --- | --- |
| `usage_summary`: Claude Code today, week, month, all time; Codex's own tokens and the limits Codex last reported | yes | yes |
| `usage_breakdown`: Claude Code by day, week, month, model, project, session, hour or weekday | | yes |
| `provider_usage`: Codex and Gemini CLI from their logs | | yes |
| `export_usage`: a ChatGPT, claude.ai or Google Takeout (Gemini) export | | yes |

Install, with Node.js 18 or later on the PATH:

```text
codex plugin marketplace add Schattiges/usage-pilot-pro
codex plugin add usage-pilot-pro-codex@usage-pilot-pro
```

(or `usage-pilot-lite-codex@usage-pilot-pro`; inside `codex`, `/plugins` does the same), then start a new Codex session. To update, `codex plugin marketplace upgrade usage-pilot-pro`; to remove it, `codex plugin remove usage-pilot-pro-codex@usage-pilot-pro`.

The tools only read: Claude Code transcripts under `CLAUDE_CONFIG_DIR` or `~/.claude`, Codex logs under `CODEX_HOME` or `~/.codex`, Gemini CLI logs, and an export at a path you give. They make no network request, write nothing and keep nothing past the session. Claude costs are at API list prices. Codex and Gemini show tokens only, unless you price a model yourself in the server's environment variable `USAGE_PILOT_PRICES` (`gpt-6.2-sol=2/10/0.2`, the same form as the setting **Custom prices**). Device sync, keep-warm, preflight, handoff and routing belong to Claude Code and are not in the Codex editions.

**Other MCP clients** (Gemini CLI, Cursor, VS Code, Claude Desktop) can run the same server. Point the client at `node <this repository>/plugins/usage-pilot-pro-codex/server/server.mjs` with `USAGE_PILOT_EDITION=pro` (or the Lite folder with `lite`). For example, in Gemini CLI's `settings.json`:

```json
{ "mcpServers": { "usage-pilot-pro": { "command": "node", "args": ["C:/path/to/usage-pilot-pro/plugins/usage-pilot-pro-codex/server/server.mjs"], "env": { "USAGE_PILOT_EDITION": "pro" } } } }
```

**ChatGPT in the browser or on the phone** cannot run a local server, and there is nothing on those devices to read: use the Codex app, or read a ChatGPT data export with `export_usage`.

## Develop locally

Open this folder as the project. Claude Code starts at [CLAUDE.md](CLAUDE.md). Use [AGENTS.md](AGENTS.md) as the entry point when sharing the repo with ChatGPT, Codex, or another coding assistant. The [vault](vault/MAP.md) routes a task to the relevant code, requirements, tests, and memories.

The source at the top (`hooks/`, `types/`, `tests/`) is the development build: one plugin with both editions and a switch (`/edition light|pro`), which is what the tests run. The two published plugins under `plugins/` are made from it, each with its own id and one edition for good. After any change under `hooks/`, `types/` or to the manifest, make them again; `--check` fails where they are not up to date:

```text
node scripts/make-plugins.mjs
node scripts/make-plugins.mjs --check
```

With a compatible Claude Code CLI, run from this folder:

```text
claude plugin validate .
claude plugin test .
```

[The CI workflow](.github/workflows/ci.yml) runs these four on Linux, Windows and macOS for every push and pull request, with the engine version it names.

### Releasing

Set the version in `.claude-plugin/plugin.json`, give the changelog a section `## <version>`, run `node scripts/make-plugins.mjs`, and check with `node scripts/release-notes.mjs --check`. Then push a tag `v<version>`. [The release workflow](.github/workflows/release.yml) runs the checks again, makes the GitHub release with that changelog section as its notes (`node scripts/release-notes.mjs` prints them), marks a version with a suffix as a pre-release, and moves the channel branches.

The mod engine loads the TypeScript source directly. See [the tooling notes](vault/TOOLING.md) for the verified Windows CLI version, scoped tests, and host-dependent checks. Use an isolated test configuration for live testing.

## Provenance and credit

This project incorporates Usage Pilot at revision `81a75564751430f9b0c0e6e1dab61586f80f58b4`. The available commands and usage are described in the [original project's README](https://github.com/Schattiges/usage-pilot/tree/81a75564751430f9b0c0e6e1dab61586f80f58b4#what-it-does). The inherited code retains the original [MIT license and copyright notice](LICENSE).

The project's home is `https://github.com/Schattiges/usage-pilot-pro`. If this successor inspires your work, please credit Schattiges and link to its project URL.

License: [MIT](LICENSE). The copyright line of the original authors is kept as it was, and applies to the inherited code; changes made in this successor are under the same license.
