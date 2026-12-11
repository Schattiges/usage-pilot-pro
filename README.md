# Usage Pilot Pro and Usage Pilot Lite

The successor to Usage Pilot, a mod for Claude Code: live limits and cache timer, cost per reply, what each of your devices used, token and cost stats, keep-warm, preflight and handoff. It comes as two plugins from one source: **Usage Pilot Lite** (`usage-pilot-lite`), the small edition, and **Usage Pilot Pro** (`usage-pilot-pro`), with everything. It is maintained by Schattiges.

[![CI](https://github.com/Schattiges/usage-pilot-pro/actions/workflows/ci.yml/badge.svg)](https://github.com/Schattiges/usage-pilot-pro/actions/workflows/ci.yml)

**Status: pre-release (`2.0.0-alpha.2`).** Counting, reports, import and sync are covered by the native test suite and were run against real transcripts. What needs a signed-in session (a turn's cost as it happens, preflight, handoff, keep-warm pings, routing that changes a request) and what is drawn (the bar, the panes) is tested with the engine's test kit and has not yet had long real use. See [Known gaps](CHANGELOG.md#known-gaps) and [SECURITY.md](SECURITY.md).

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
  - Money: `roi`, `whatif`, `split`, `pace`, `budgets`, `resets`, `untracked`, `forecast [project]`, `accounts`.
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
- **Device sync (off until you set it up):** one file per device with hourly token counts and costs per model and the device's name. More goes in only where you name it in **Sync: what to share**: this month's totals of the projects you mapped to a label, settings without secrets, and what was learned as numbers (the lengths of your breaks, and how far preflight estimates were off).
- **Model calls the plugin makes itself:** keep-warm pings, preflight checks, auto effort and handoffs, each only when you turned it on or asked. `/usage-stop` holds all of them at once.

### Encryption of the device sync

Set the same **Sync passphrase** on every device and each device's file is encrypted before it leaves: ChaCha20-Poly1305, with a key made from the passphrase by PBKDF2-SHA-256. A device without the passphrase sees that files are closed to it and counts none of them; a device still writing plain files is read as before and is listed as not yet encrypted. `/usage-pro sync` shows which is which.

Three things to know, plainly:

- The app offers a plugin digests and random bytes, and no cipher. So these standard constructions are written out in this plugin ([hooks/crypt.ts](hooks/crypt.ts)) and held against reference values from an independent implementation in [tests/crypt.test.ts](tests/crypt.test.ts). They are not this plugin's design, and they have not been audited by a third party.
- Plugins run in an interpreter, so the key is made with 20,000 rounds, far fewer than is recommended for this function. The strength therefore rests on the passphrase. `/usage-pro sync passphrase` puts one of seven random words on your clipboard (about 62 bits); a short passphrase of your own is not enough.
- Encryption is on once a passphrase is set, not before: there is nowhere for a plugin to keep a key it made by itself.

### Other providers

Usage Pilot Pro can show what other AI tools on this computer used, apart from Claude's and never counted against Claude's limits or budgets.

- **Codex** keeps its own session logs under your home folder. With **Other providers** set to `codex`, `/usage-pro providers` reads the token counts in them: requests, input, cached input, output and reasoning tokens per model, and the limits Codex itself last reported. Only those lines are read, never a message. No price is guessed: tokens are shown, and a cost only where you set a price for the model in **Custom prices**.
- **Any other tool** can publish into your sync place as a device file that names its provider, and shows up the same way. The file is `usage-pilot-<id>.json`:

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

A row is `[hour since 1970, index into models, requests, input, output, cached input, cache writes (5 min), cache writes (1 h), cost in millionths of a dollar]`. A file with a provider other than `anthropic` is listed by `/usage-pro providers` and left out of every Claude total.

## Install

One of the two:

```text
/plugin install usage-pilot-lite --marketplace Schattiges/usage-pilot-pro
```

```text
/plugin install usage-pilot-pro --marketplace Schattiges/usage-pilot-pro
```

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
