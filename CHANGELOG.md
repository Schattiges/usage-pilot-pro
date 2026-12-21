# Changelog

## 2.0.0-alpha.5

Opus 5.6, Sonnet 5.6 and the models after them, and Usage Pilot for Codex.

### Added

- Claude Opus 5.6 and Claude Sonnet 5.6: their names, list prices, and their place in routing, `switch` and what-if, in Lite, Pro and both Codex plugins.
- Models released after this version. A Claude model without a price here is shown by its name (`claude-opus-6-1` is Opus 6.1) and counted at the prices of the current model of its family. That this is a guess is said once per session, in `/usage-pro freshness` and in the Codex tools; **Custom prices** sets the real one. Once such a model was used on this computer, routing takes it for its family's word (`opus`).
- **Routing: allowed models**, **Routing: model for subagents** and a project's profile take a whole id such as `claude-opus-5-5`, to hold to that version.
- Usage Pilot Lite and Pro for Codex: the plugins `usage-pilot-lite-codex` and `usage-pilot-pro-codex` in a Codex marketplace (`.agents/plugins/marketplace.json`), installed with `codex plugin marketplace add Schattiges/usage-pilot-pro`. Each is a local MCP server without dependencies and a skill. Lite answers `usage_summary` (Claude Code today, week, month and all time; Codex's own tokens and its last reported limits); Pro adds `usage_breakdown`, `provider_usage` and `export_usage`. The server reuses `hooks/fmt.ts`, `pricing.ts`, `scan.ts`, `providers.ts` and `provider-files.ts`, turned into JavaScript by `scripts/make-plugins.mjs`, so the figures match the Claude plugins. It only reads and makes no network request. The same server runs in other MCP clients (Gemini CLI, Cursor, VS Code).
- `scripts/check-mcp.mjs` starts both servers as Codex does against made-up homes and checks each edition's tools; CI runs it.

### Fixed

- Opus 5.6 was taken for Opus 5 (a quarter too dear, cache reads 2.5 times) and Sonnet 5.6 for Sonnet 5 (cache reads twice too dear). Usage already counted that way is set right when it is read; costs under a price of your own stay.
- A project's profile that names a family (`model=opus`) no longer moves a chat from one version of it to another, which wrote the cache anew.
- **After `/clear` or `/resume` the plugin stopped working in the background** until the app was started again: no scans, limits, keep-warm, sync or emergency stop from another chat. The app sends no new start for either, so the timers now go on, and what belongs to one chat (its session budget, held routing, its own switches, its totals) starts anew.
- **Counting.** Undoing an import could leave usage out or count it twice. A transcript folder that was moved away and came back was counted twice. Cowork usage older than 90 days could be counted twice in device sync. One damaged entry in the store stopped every scan, and one in an old store stopped the import. A cut-off line in a Gemini CLI log discarded its whole session.
- **Routing.** What was picked for a prompt left in the preflight pane went to the next, different prompt. Turns that ran on another model than the one picked (a refusal, a choice of your own) were reported as routed, with savings. `/usage-pro rate` could rate a turn of another chat. Where an account cannot use the newest version of a family, routing falls back to the one before instead of dropping the family.
- **Preflight and handoff.** After a prompt was sent from the preflight pane, the next one was not checked. Two quick presses on the handoff's button made two paid calls. The handoff asks for open questions, which its own check looks for.
- **Device sync.** `manual` still published when a cloud or Cowork session ended. Cowork usage was published up to 15 minutes late. With log reading on, the device file was written at every sync without a change. A failure shared with your other devices could name a path of this computer.
- **Credentials** in more forms are taken out of handoffs, notes and templates: `--api-key …`, `DB_PASS=`, `PRIVATE_KEY=`, `ENCRYPTION_KEY=`, `SECRET_KEY_BASE=`, Hugging Face and Slack app tokens, PGP private keys. "Basic authentication" in prose is left alone.
- An export or report with project names left out still named the project in its filter.
- **Limit reserve** did not bring the limit warnings forward, and one reading over 90% made two notices. The terminal's status line ignored **Show the usage bar above the prompt** and was drawn by Lite beside Pro.
- Reports: your own rules now fire on the figures `/usage-pro rules` shows (all devices); `efforts` knows the effort each turn ran at; `warm` knows this chat's own switch; `whatif` counts what cache writes cost over input, and refuses a period it does not know; `parallel 4 50k` is read as 50k; `prompt` recognises a list of tasks; `contextdiff` names content that is gone; the month's pace says nothing in its first hours; a forecast lies inside its own range; `projects` pointed to a command that does not exist.

### Known gaps

- Codex draws nothing for a plugin: no bar, pane, cache timer or notices there, and no device sync, keep-warm, preflight, handoff or routing. Claude rate limits are not known outside Claude Code.
- ChatGPT in the browser or on the phone cannot run a local server.

## 2.0.0-alpha.4

Other providers sync by themselves, and plans carry their offers.

### Added

- Other providers sync by themselves. With **Other providers** on, Codex and Gemini CLI logs are read about every quarter hour without a command, and with device sync on each device's numbers (hour rows of token counts, model names, the limits Codex last reported) go into its device file. `/usage-pro providers` sums them across devices and names where they came from, also on a device that reads no such logs itself. What another device sends is read as untrusted.
- Plans by provider, with the offers on them: the setting **Plans** (`Claude Pro=20, free until 2026-12-18; ChatGPT=20, 10 until 2027-03-01; Gemini=free`), the report `/usage-pro plans`, a notice three days before an offer ends and on its last day, the plan named in `providers`, and `roi` held against the price in force (a free plan is said to be free, not missing).

### Known gaps

- No online source is read for ChatGPT or Gemini: neither offers an account's usage to a tool like this one. What is shown comes from their own tools' logs on your computers and from data exports.
- The setting **Plans** is not among the settings a device offers to the others: it is set on each device.

## 2.0.0-alpha.3

Other providers beside Claude, and what a third review found.

### Added

- `/usage-pro providers export <path>` reads a data export and tells its kind from the content: ChatGPT conversations, claude.ai conversations (assistant replies by date), or the Gemini Apps activity of a Google Takeout as JSON (prompts by date). Where the export holds the text, a token figure estimated from its length is shown and labelled as an estimate; the whole export is summed beside the last 30 days. `providers chatgpt <path>` still works. An archive that was not extracted is named as one.
- With log reading off, `/usage-pro providers` says when Codex or Gemini CLI logs are on this computer (it looks only for the folder).
- The README's install section gives the terminal form and the first steps after installing.
- `/usage-pro providers` reports Gemini CLI token usage, visible reply counts from a selected ChatGPT data export, and request and token counts from other providers' device files.
- Codex reports support `CODEX_HOME`, snapshot-only logs and files that contain only limit samples. The scanner checks for rewritten logs before resuming, and reads across UTF-8 chunk boundaries.
- Provider-tagged sync files stay out of Claude exports, account reports and shared settings and learning.

### Fixed

A third review (11 December 2026), four readers over every hooks file.

- With two or more devices synced, the reports that know projects and chats (`budgets`, `projects`, `sessions`, `search`) and the "Project budget reached" notice read the devices' sum, where each device stands as one project: a project budget never fired and `projects` listed device names. They read this device's own history now.
- A sync was only started at the end of a scan, so at the lean pace (Lite) the other devices' news came every 30 minutes whatever was set, and a change seen too soon after a sync was forgotten. Whether a sync is due is now looked at on every look of the timer, and a change waits for its publish.
- A keep-warm ping that was not answered (overload, offline) was sent again at the next look, every 10 seconds at Pro's pace, and each try counted toward break-even. A failed ping now waits (one minute, then two, four, up to fifteen) and only an answered ping counts.
- The first turn of a resumed chat did not end its break for keep-warm: the pings counted before it were held against the next break.
- `/keepwarm on` or `off` could be answered with the opposite when another chat had switched it since: a switch set by name is now written even where this chat's copy already held that value. The same for the edition.
- A keep-warm switch set for one chat alone showed nowhere but `status`: the stats pane, its button, `/usage-help network` and `features` now say what is in force, and the button ends the chat's own setting as `/keepwarm` does.
- The cost per percent of closed limit windows was one list of forty for all windows, so the short window pushed the weekly ones out and "not enough closed windows yet" never ended for them; every open chat also noted the same window. Twelve are kept per window now, and one window is noted once.
- A weekly limit of one model family (`seven_day_opus`) was summed over every model. A row another device dated ahead of now counted in the all-devices week, month and limit windows.
- Claude 3 Haiku was priced as Haiku 3.5 (3.2 times too much).
- `/usage-pro constructor` (or `toString`) failed where it should list the reports; `template delete` and `forecast` took such names for real ones.
- `/usage-pro tools` ignored a filter it could not read; `/usage-pro parallel` without a number counted 2 subagents, not its default of 3; `search` suggested a command that fails for a project label with a space in it; two `range=` words left the first one's name on the second one's figures.
- `export save` and `report save` built their own folder: `~` in `CLAUDE_CONFIG_DIR` was not the home there.
- A handoff that failed lost its focus for the retry, and what its two tries cost was not counted. A preflight that was cancelled or edited kept its attachments for the whole session; editing now says that they have to be added again.
- Redaction missed common shapes: a URL with an empty user (`redis://:secret@host`) or with `#` or `?` in the password, a quoted passphrase of several words, `--password <value>`, `curl -u user:pass`, `Authorization: Basic …`, and the German names `Passwort` and `Kennwort`.
- Routing: a weight counted only when it was larger than the other two together, so the setting's own example (`quality=2, cost=1, speed=1`) did nothing; "raise the effort" could name a lower one; `routing savings` priced a Haiku turn of many requests as one long prompt.
- The log's redaction of mail addresses took seconds on a long unbroken message; a project budget written as `$50` or `50 usd` was dropped without a word; a tip printed a limit's percent unrounded; a published plugin offered and took the setting `edition` it does not have.

### Known gaps

- `routing savings` counts a route the account refused as if it had run on the picked model: the outcome records the chat's model, not the one the request went to.
- In a time zone half an hour off the hour, usage in the half hour around midnight is filed under the neighbouring day: usage is kept by UTC hour.
- A shared file's writer (Cowork) that returns after more than 90 days can publish a day again that was already folded into the file's base.
- The Gemini Takeout and claude.ai export readers follow the formats as documented and were run on made-up files only, not on a real export.

## 2.0.0-alpha.2

The first public pre-release. It closes what the review of alpha.1 had left open.

### Fixed
- **An import that overlapped this plugin's own archive of a folder moved what was left to the 15th of its month.** What is left now keeps its days and hours, and still sums to exactly what the monthly comparison leaves.
- **`/usage-pro query`, `export`, `report` and the periodic summary counted two folders of one name as one project.** They are told apart and named as in the tabs (`backend (api)`, `backend (shop)`).
- **Break lengths learned on another device replaced this device's own.** They were merged by value into the stored list, so how often a length occurred elsewhere was lost, sixty new ones pushed out this device's own, and they went on being published as its own. They are now a view for the keep-warm decision only: up to thirty from elsewhere, each as often as it occurred, and this device's list stays its own.
- Cloud or Cowork sessions that share one device file wrote it again every cycle, because each has settings and learning of its own to add. Those alone are no longer a reason to write.
- Lite beside Pro announced that it had taken over Pro's history and that Pro "can be turned off now", a moment before stepping back. It says that only where it runs.
- `scripts/release-notes.mjs --check` also holds the version the plugin reports about itself against the manifest.

### Seen in the real engine
- Both published plugins were run headless in Claude Code 2.1.341 with an empty configuration: Pro alone, Lite alone, and both together. Every command of each answered, no hook was skipped, and with both on Pro answered and Lite said once that it steps back.

### Known gaps
- Not yet seen in real use: anything that needs a signed-in session (a turn's cost as it happens, preflight, handoff, keep-warm pings, routing that changes a request) and anything drawn (the bar, the panes). These are covered by the engine's test kit only.
- The built-in price table was held against Anthropic's first-party list prices as of November 2026. Prices change: **Custom prices** overrides any of it.
- Sync encryption needs a passphrase to be set, and its key is made with fewer rounds than recommended (see the README). It has had no outside review.
- Device sync: a file under this device's own id that someone with write access to the sync place replaced by a plain one is still read for its older parts. Whoever can write there can add device files in any case; see [SECURITY.md](SECURITY.md).
- Everything is in English by default. German for the bar, the tabs, the help and the glossary is available with the setting Language set to `auto` or `de`; the reports are English.
- Thinking tokens are reported by the app for finished subagents only, never for the main chat; extra usage only as a percent of a spend limit.
- A keep-warm ping or a handoff that starts while a turn is running can be counted twice in this chat's own cost (not in the history, which is read from the transcripts).
- If the app copies earlier replies into a new transcript when a chat is resumed or forked, they are counted once per file. This was not seen in the transcripts checked.
- An import takes this plugin's own archive of a folder out of the old tool's archive month by month, assuming both hold the same chats.

## 2.0.0-alpha.1

The successor to Usage Pilot, as two plugins from one source: **Usage Pilot Lite** (`usage-pilot-lite`) and **Usage Pilot Pro** (`usage-pilot-pro`). Each keeps a store of its own beside the old tool's, so the old tool can stay installed while you move over.

### Added
- **Two plugins instead of a switch.** Each edition is a plugin of its own and is that edition for good; `/edition` says which runs and how to get the other. A fresh install takes over, once, what the other edition (or the earlier single build `usage-pro`) kept on this computer. With both turned on, Pro runs and Lite steps back: it answers no command, draws no bar and starts nothing by itself.
- **Learning shared between devices (07.10)** now includes how far preflight estimates were off, as numbers, where `learning` is in *Sync: what to share*. What you drop with `/usage-pro learning reset preflight` is not taken back in from another device.
- **Two editions.** *Usage Pilot Lite* is the default: the scope of the original, kept small. *Usage Pilot Pro* adds the Insights tab (spend pace and month-end forecast, budget pace, what a turn here usually costs, cold starts with their likely cause, what the plugin's own calls cost), `/usage-profile` (settings as a portable file, without secrets) and `/usage-diagnostics` (a redacted report, shown before it is saved). The history is the same in both.
- **Import from Usage Pilot.** `/usage-import` shows what would come over and changes nothing; `/usage-import apply` imports what was shown, after writing a backup; `/usage-import undo` takes the usage back out. Only usage that is gone from disk is carried over (deleted chats and the old archives), so nothing is counted twice. Display choices, the device's identity, handoffs and a sync folder come along. A stored token is never copied, and keep-warm or automatic preflight are not turned on by an import.
- **Emergency stop.** `/usage-stop` holds keep-warm pings, auto effort, automatic preflight and device sync until `/usage-stop resume`, across sessions. Usage is still counted.
- The first session says which edition runs, and that Usage Pilot data was found where it was.
- **Smart keep-warm (02.01–02.04, 02.12, 10.03).** A ping is sent only while it is expected to cost less than the cold start it avoids. It stops at a limit you set, at your reserve, at a daily cap (shared by every chat here and by your synced devices), after a sleep of the computer, and once the pings of one break would cost more than the cold start. It learns the lengths of your own breaks. The settings start off, as before.
- **The app's own cache clock.** Where the app reports when the cache runs out, the timer is the app's and says so; elsewhere it is inferred from your requests, and says that.
- **Money (03.xx).** Plan value per billing period, the same tokens at other prices, where the cost went, pace against each limit, a reset planner, budgets per chat and per project, budget rollover, a second currency at a rate you set, your own prices with a date from which they hold, and usage the plugin did not see, as percent the cost seen here does not explain.
- **Routing (04.xx, Pro, off by default).** Prompts are classified by rules on this computer. `shadow` records what it would pick and changes nothing, `advise` says it, `apply` uses it within your allowed models and effort bounds. Your own model change, the stop or a refused model holds it. It never moves up by itself after a failure: it only advises.
- **Context and handoffs (05.xx).** A likely credential is taken out of a handoff before it is shown, saved or copied, in both editions. Pro checks a handoff for what the next chat needs, keeps a list of handoffs with the chats they join (never their text), compares carrying on, compacting and handing off by cost, forecasts context growth, warns at a context budget, corrects preflight by how far its estimates were off, shows a rewritten prompt word by word, and keeps prompt templates.
- **Analytics (06.xx, Pro).** Requests, tool calls and subagents as numbers and names: what each tool's results cost to carry, repeats and retries, subagents by kind and who started whom, MCP by server, latency and output speed, turns by effort, your own baseline, an efficiency score with every part shown, and thinking tokens where the app reports them (finished subagents). The transcripts over any range by model and project; exports and reports that are shown before they are saved and name no project unless asked; a summary of the week or month written to a file.
- **Sync (07.xx).** Device files are encrypted once a passphrase is set (see the README for what that does and does not give). A device file is written only if no other session wrote in between, and never over a file this version cannot read: another passphrase's, or a newer version's. Sync can be adaptive, periodic or manual, backs off after failures and keeps to the wait GitHub asks for. You choose what is shared beyond usage. Usage is told apart by account, as a short hash of the account's id. Backups with a checksum, and a restore that is shown first and can be taken back. A storage report. Device groups.
- **Interface (08.xx).** The bar's items, order, size, colours (one palette uses none and marks a level with a sign) and keys are settings. German for the bar, the tabs, the help and the glossary, picked from the system or the setting. `/usage-setup`. Notices with categories, mute, quiet hours, desktop delivery and a history. Settings by where their value comes from, searchable; one chat can differ; named profiles; a reset that is shown first.
- **Safety and upkeep (09.xx).** Safe mode: the usage views alone, by a setting or by itself after three starts that did not finish. A local log of what failed, with paths and likely credentials taken out. A usage history written by a newer version is copied to a file before this version starts its own. The plugin can time its own work when asked. Tests with generated inputs, injected failures and time budgets.
- **Advice and what-ifs (10.xx, Pro).** Suggestions with their arithmetic, the largest saving first. Go on here or in a fresh chat; start now or after a reset; keep-warm policies over breaks you name or the ones you really took, with nothing sent. Your own metrics and rules (a rule can only say something). Notes and a task list per project. Milestones of a task with a projected cost. A project's next thirty days.
- **Checks and releases (09.34, 09.38, 09.41, 09.43).** A workflow validates the source and both published plugins and runs the tests on Linux, Windows and macOS for every push and pull request. A tag `v<version>` makes a release whose notes are this changelog's section for that version, and moves the channel branches: `beta` to every release, `stable` to those without a pre-release suffix. `scripts/release-notes.mjs --check` fails where the manifest, the published plugins, the changelog or the tag disagree on the version.
- **Other providers (10.25).** With the setting on, the token counts in Codex's own logs on this computer are read and shown apart from Claude's. No price is guessed for another provider's model. Another tool can publish a device file that names its provider.

### Changed
- **English by default.** The setting Language now starts at `en`, whatever the system's language.
- **One path for failures (09.20).** Background work and best-effort writes that fail no longer vanish: each goes into the local log (`/usage-diagnostics log`) as a warning, and the same failure within ten minutes is logged once.
- **Light runs lean, Pro at full pace.** The new default resource profile `auto` follows the edition: Light (for a weak laptop) looks every 30 s, rescans every 30 min, reads transcripts in small steps and keeps no request or tool log; Pro (for a strong computer) looks every 10 s, rescans every 5 min and keeps up to 2,000 requests. Pro steps down to `efficient` by itself after a slow scan. `/edition` shows the pace that runs. A profile set by hand wins.
- **A GitHub token is taken only in the plugin's secret setting.** `/devices link` and the Devices tab take a folder; a token typed there is refused and never stored. A token an older version kept in the plain store is removed at the next start, with a note to set it again and to replace it on github.com.
- A limit window that has reset shows "awaiting fresh usage data" (`new` in the bar) until the next reading, not 0%. Nothing is forecast from it.
- Projects are told apart by their whole folder, not by its name: two `backend` folders are two projects, and one folder spelled two ways on Windows is one.

### Fixed
- **The burn rate and the "old reading" guard never worked at Pro's pace.** Every look of the timer was stored as a new limit reading, so the list held eight minutes where the burn rate needs ten, and a reading never counted as old. A look that finds the same figure is no longer a reading: "at this pace you reach 100% in…" appears again, keep-warm holds back on an old reading near your stop, and `/usage-pro freshness` and `resets` say how old the limits really are.
- **A scan replaced this chat's cache lifetime with the history's.** A resumed chat on a one-hour cache was shown cold after five minutes (and got no ping) once the first scan ran, where another chat had last written a five-minute one. What this chat or the app said now stands.
- **A switch flipped in one chat was put back by another.** A chat that was already open wrote its older copy of every switch with the next change of its own (`/keepwarm on` in one chat, undone by `/usage-stop` in another). A change now writes only what it changes.
- **Lite beside Pro still spoke and still handled prompts.** With both plugins on, every notice came twice, and Lite still answered a `??` prompt and ran its own preflight. A Lite that stepped back now says nothing and passes prompts on.
- **A finished handoff was lost when saving it failed** (a full store, no folder). It is now shown and written to its file all the same. A handoff written again, or tried again after a failure, keeps the focus you gave it.
- **Routing.** A project profile's model was used although it was not among your allowed models. Routing replaced the effort you picked in the preflight pane, and the one auto effort announced. `/usage-pro routing hold` kept recording and advising.
- **Prices.** A dated Fable 5 id (`claude-fable-5-2026…`) was priced as Fable 5.2. A Haiku the table does not know was priced as Haiku 3.5, eight times the current one, and not marked as a guess. Of two custom prices the more general one could win over the more specific (`sonnet` over `sonnet-5-5`). Opus 4.5 to 4.8 were listed as "Opus 5" (their price was right).
- **Credentials whose name runs into the keyword were not taken out**: `PGPASSWORD=…`, `accessToken`, `authToken`, `dbPassword`.
- **Device sync.** In a long session the twelve key slots filled with the keys of files long gone, after which good files were reported as "another passphrase": keys of files that are gone are now forgotten. An encrypted file from a newer plugin version was reported as a wrong passphrase, with the advice to forget the device. A device's version text was shown as it came. Usage dated ahead of now (a clock that ran fast) stayed in "7 days", "30 days" and the limit windows.
- **On a published plugin** `/usage-setup quick edition=pro` answered "Usage Pilot Pro is running" in Lite, and setup and `/usage-help features` offered an edition switch that is not there.
- **The bar's budget item** counted this device and the bare budget, where the Now tab counts every synced device and what was carried over. The Now tab's keep-warm "until" moved forward with every ping; a limit at 100% was said to "reach 100%" now; a spend limit always showed "too early in this window".
- `/keepwarm on|off` left a setting of this chat alone in force, so it could answer "on" while nothing was sent: it now ends the chat's own setting. A notice held back by quiet hours blocked itself for ten minutes more, one that comes back regularly was shown once and never again, and an urgent one could be dropped as a repeat. A keep-warm ping that found the cache gone and wrote it anew did not restart the clock. A report asked for while a scan ran did not wait for it. `/usage-pro forecast my app` forecast "my". `progress done abc`, `learning reset constructor`, `template use constructor` and a profile named `constructor` are refused; `Note Add`, `Queue Add` and `Template Save` act whatever their case.
- The keep-warm what-if left out the pings a policy sends during a break shorter than the cache lives, and one ping of most longer breaks, so `always` and `smart` looked cheaper than they are.
- **A response was counted at its first line.** The app writes one response as several transcript lines, and an early line can carry the output so far. The largest figure a response reports is now the one counted, so output tokens and cost are no longer low for such responses.
- **The emergency stop held only in the chat it was set in.** `/usage-stop` now holds in every open chat from its next look on, and a switch flipped in another chat (keep-warm, the edition) no longer lifts it.
- **Keep-warm did not end in a chat that was resumed and left open.** The keep-warm time and the break-even count now run from when the session began.
- **A routed request that failed for any reason was sent again** on the original model, and the model struck off for the session. A request that was stopped, throttled or cut off is no longer sent a second time.
- After `/clear`, the timers of the chat before kept running beside the new ones. Each start now ends the timers of the one before.
- Three short sessions in a row turned safe mode on. Only a start that never finished counts.
- **Credentials in the usual forms were not taken out** of handoffs, notes and templates: `DB_PASSWORD=…`, JSON keys, `sk_live_…`, a lower-case `bearer`, a password with `@` in a URL, GitLab and npm tokens, and a private key cut off before its end line.
- **Device sync.** A device file's id is held to letters, digits, `-` and `_` (it names a file); counts in another device's file are held to the same shape as this device's own; with a passphrase set, a plain file no longer stands in for an encrypted one of the same device; settings offered by another device are limited to what a profile may carry (never a token, passphrase or folder); a device removed during an import leaves an encrypted tombstone; and where cloud or Cowork sessions share one file through a gist, a write that replaced another session's part is noticed and merged again.
- `/usage-pro` reports are found whatever their case, and now act that way too (`Queue add` adds). `/keepwarm <word>` no longer switches unless the word is `on` or `off`.
- A filter a report cannot apply (`agent=` on an export) is refused instead of being named in the title and ignored. A day the calendar does not have (`2026-02-31`) is refused. `/usage-pro forecast app` no longer adds `webapp`.
- Plan value showed the calendar month under the new billing period's name until the next scan; a limit near its end with a low pace got no tip; German task words beginning with an umlaut were not recognised by routing; a JSON error was logged as a refused credential.
- **The bar was drawn twice** where Usage Pilot was still on beside this plugin (in the desktop app it can come back from the account's plugin list). While Usage Pilot holds its commands, its bar is the only one drawn and a notice says how to move over.
- **History was dropped after 400 days, and when the store filled.** Old hours are now rolled up into days and months; every count and cost is kept (01.03).
- What the cache saved was priced at the chat's last model for the whole chat. It is now summed per request at that request's model (01.02).
- The cache timer started on any reply. It now starts only when a reply read or wrote the cache, and says when its clock comes from a resumed chat's transcript (01.04).
- A transcript written anew at the very same length was taken as unchanged (01.05).
- Sessions running side by side could write over each other's log and scan cache. Both are now written only if nobody wrote in between, and merged again otherwise (01.10).
- A limit window was summed from whole hours although it starts at a minute. Recent usage is now also kept in five-minute steps, and a window is summed from those (01.06).
- Costs were worked out in several places. One function prices a request, an estimate and a what-if alike, at the price in force on the request's own day (01.09).
- The description of a device file said it holds project names. It does not, and never did.
- With Usage Pilot still installed, whichever of the two started second failed to start, because the app refuses a command name another plugin holds. This plugin now starts either way, leaves the shared commands to Usage Pilot while it is on, and says so once. Found in the first run in the real engine.

### Known gaps at that release
- Seen in the real engine so far, in a headless session that was not signed in: loading beside the installed Usage Pilot, the first scan of real transcripts, the import preview, some thirty reports, the encrypted device file (also opened with Node's own crypto) and the Codex reader. Not yet seen in real use: anything that needs a model (a turn's cost, preflight, handoff, keep-warm, routing that changes a request) and anything drawn (the bar, the panes).
- The built-in price table was held against Anthropic's first-party list prices as of November 2026 (input, output, the long-prompt tier of Haiku 5.5 and fast mode); cache reads where the list names them. Prices change: **Custom prices** overrides any of it.
- Sync encryption needs a passphrase to be set, and its key is made with fewer rounds than recommended (see the README). It has had no outside review.
- Everything is in English by default. German for the bar, the tabs, the help and the glossary is available with the setting Language set to `auto` or `de`; the reports are English.
- Thinking tokens are reported by the app for finished subagents only, never for the main chat; extra usage only as a percent of a spend limit.
- Device sync, found in review and left: a file under this device's own id that someone with write access to the sync place replaced by a plain one is still read for its older parts; break lengths learned on another device are merged by value, so how often a length occurs there is lost; cloud sessions that share one file but not one store each publish it again every cycle.
- An import that overlaps this plugin's own archive of a folder keeps what is left of that folder by month, so it sits on the 15th of its month in the views by day and week.
- `/usage-pro query`, `export` and `report` tell projects apart by folder name, where the tabs tell two `backend` folders apart.
- A keep-warm ping or a handoff that starts while a turn is running can be counted twice in this chat's own cost (not in the history, which is read from the transcripts). Where a later line of a response arrives only after the transcript was read, its larger output figure is taken at the next full read.
- If the app copies earlier replies into a new transcript when a chat is resumed or forked, they are counted once per file. This was not seen in the transcripts checked.
- An import takes this plugin's own archive of a folder out of the old tool's archive month by month, assuming both hold the same chats.

## 1.2.0

### Added
- **A question before a model is called.** A preflight check and a handoff first show about what they cost and wait for your yes. The setting *Ask before a preflight check or a handoff is sent* turns it off. Auto effort and keep-warm, which you turn on yourself, do not ask.
- A new chat is told once when the folder's last chat left a handoff.
- The Now tab says when its totals are this device alone, and how to see all of them.

### Fixed
- After a limit window reset, the bar kept its last reading (95% of a week that was over) until the next request. It now shows 0% from the reset on, and says so once.
- After a compaction the context kept its old size until the next request.

## 1.1.0

### Added
- **Cowork.** Cowork runs in a machine of its own inside your computer, which looks the same on every computer. It is now a device of its own, "Cowork", one per computer, beside the computer itself; tasks that run side by side share its file, a part each.
- **Link devices without a settings screen.** Paste the GitHub token (or a folder) into the field on the Devices tab, or run `/devices link <token or folder>`; `/devices unlink` takes it back. It syncs at once and says how many other devices it found.
- **Ask in words.** In Cowork, Claude can read the numbers itself when you ask how much you used or have left.
- `/tokens` answers with the numbers where the app draws no pane.

### Fixed
- In Cowork, every computer counted as the same "Linux PC", or as a new device each session.
- A sync folder set for the computer was made anew, empty, inside Cowork's machine, where nothing syncs it. Cowork now uses the token, and says so where there is none.
- Sessions that ran side by side wrote over each other's entries in the plugin's own log (the history where there are no transcripts).
- Two devices that started their first sync at the same moment each made a gist and did not find each other until a new session. They now settle on the older one.

## 1.0.0

### Added
- **Devices.** Each device publishes its own usage to a place all of them reach, a folder your cloud drive keeps in sync or a private GitHub gist, and shows the others: a Devices tab (today, 7 and 30 days, all time, last active, a 14-day sparkline, the split of the running limit windows), the usage bar, and `/devices` with `sync`, `name` and `forget`. Only token counts, costs, model ids and the device's name are shared.
- **All devices together** in the Days, Weeks, Months, Patterns and Models tabs, with one button back to this device alone. Budgets count every synced device.
- **Patterns tab**: the last 30 days by weekday and hour of the day.
- **Trends** on the Now tab: today against the 7 days before, this week against the last.
- **What the cache saved**, per period and this month, and the cache hit rate in the period tables.
- **Monthly budget**, beside the daily one.
- **CSV export**: `/tokens export` or the Export CSV button, per day, device and model.
- Tips from the devices (a window mostly used elsewhere) and from your weekly pattern.

### Fixed
- Transcripts over 4 MiB were left out of the history, so the longest chats were missing. Transcripts are now read in pieces, whatever their size.
- History shrank when Claude Code deleted old transcripts. Their usage is now kept in an archive.
- A resumed chat with a long transcript did not start the cache timer at its last reply.
- With thousands of transcripts the history could outgrow the plugin's store and stop being saved. The oldest files are now summed up per folder, and a store that is full no longer stops the stats.
- The Days tab could skip the day the clocks go forward.
- A short session's last requests could be missing from the plugin's own log.

### Changed
- A changed transcript is read from where the last read ended, not from its start, so scans after each turn stay quick in long chats. A transcript that was cut back and rewritten is noticed and read whole.
- Cache writes are priced by the lifetime the API names on each request, not by the chat's assumed one.
- The store keeps less per file, leaving room for long histories.

## 0.4.0
- `/cache`, a bar for the cache's lifetime, what the cache saved and how many cold starts a chat paid for.

## 0.3.1
- Shows how long the cache has been cold.

## 0.3.0
- Shows when the prompt cache is hot.

## 0.2.0
- Limits, cache timer, cost per reply, stats, preflight, auto effort, context breakdown, handoff.
