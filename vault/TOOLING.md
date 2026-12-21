# Tooling and verification

Run commands from the successor root. The mod has no separate bundling step. Claude Code's native loader compiles the TypeScript hooks for tests.

| Need | Tool |
| --- | --- |
| Search for a symbol before reading a file | `rg -n 'withUsage|keepWarm' hooks tests` or `git grep --no-index -n -E 'withUsage|keepWarm' -- hooks tests` |
| Read one decision and locate its behavior settings | `rg -n '^\| 01\.05 \||^## Round 1 ' ../REQUIREMENTS.md`. In PowerShell, use `Select-String -Path ../REQUIREMENTS.md -Pattern '^\| 01\.05 \|','^## Round 1 '`. |
| Check the working tree and ensure you are in the successor | `git rev-parse --show-toplevel` and `git status --short`. |
| Validate the native mod | `claude plugin validate .` validates plugin metadata, declared state, and entry hooks. |
| Run native tests | `claude plugin test .`. For a focused run, consult `claude plugin test --help` for the installed runner's filter syntax. |
| Check a release before tagging | `node scripts/make-plugins.mjs --check` and `node scripts/release-notes.mjs --check`; `node scripts/release-notes.mjs` prints the notes. CI (`.github/workflows/ci.yml`) runs both, validation of the source and of each published plugin, and the tests on Linux, Windows and macOS. |
| Look up an engine type or event | Search the engine-generated `.claude-plugin/types/claude-code/index.d.ts` after a supported engine generates it. Search exact event names or interfaces. Use the [official mods reference](https://code.claude.com/docs/en/plugins/mods/reference) for unavailable local declarations. |

### Verified Windows setup

- Native validation and the test suite (248 tests in 22 files on 11 December 2026, about 7 seconds) ran successfully with an isolated official **Claude Code 2.1.341**; the first 54 tests also ran on 2.1.337. The Claude desktop app ships such an engine: look under `%LOCALAPPDATA%\Claude-Data\<profile>\claude-code\<version>\<build>\claude.exe` and run it with `CLAUDE_CONFIG_DIR` pointing at an empty scratch folder, so the real profile is untouched. It is a CLI and opens no window. The installed **2.1.269** rejected the newer manifest option fields and returned an unknown-command error for `plugin test`.
- Native validation reports that an installed plugin does not load the root `CLAUDE.md` as project context. Open the actual successor folder for repo development. Keep this file for contributors and consider an on-demand skill only if the distribution later needs user-facing guidance.
- Use a CLI that supports mods, the manifest fields, and `plugin test`. Check its version first. This repository does not require a model or a sign-in to run the native tests. [Official mod tests](https://code.claude.com/docs/en/plugins/mods/test) · [Manifest fields](https://code.claude.com/docs/en/plugins/manifest-reference)
- For an isolated repeat, use the official pinned npm distribution in an external temporary workspace, or point a shell at a compatible standalone `claude.exe`. Run the commands above from the successor root. The existing installed CLI was left at its original version.
- The production host's generated type declarations are ignored by Git. The checked-in `tsconfig.json` extends the generated config. Use the project's native checks when those declarations are missing. The full TypeScript type check and actual UI launch are separate verification steps.

### When a new Claude model is released

1. Take its prices from the [pricing page](https://platform.claude.com/docs/en/about-claude/pricing). In `hooks/pricing.ts` add its row to `TABLE` and its id to `CURRENT`. A long-prompt price goes into `modifier`. Routing, what-if, `switch`, preflight and the advice lines follow `CURRENT`.
2. Until then it was counted at the prices of its family's previous model. If its own differ, add those rates to `MISPRICED`, so usage stored at the guess is set right.
3. Extend `tests/models.test.ts`, then run `node scripts/make-plugins.mjs` for the published plugins.

### What to remember while testing

- The Windows host resolves fake file paths to drive-letter paths even when fixture values look like POSIX paths. `world()` in `tests/devices.test.tsx` maps those calls back to an in-memory disk and pins home and config paths. Keep mocked sync timestamps independent of the host time zone.
- Pure scan and sync fixtures live in `tests/scan.test.ts` and `tests/sync.test.ts`; import, roll-up, edition and Pro helpers in `tests/import.test.ts`. Pass a `store` Map to `world()` to get a store with versions that the test can write to as another session would. `world()` in the device tests adds a mock clock, state, transport, and UI. Advance fake time explicitly for scheduled work.
- A hook parameter named `next` must not be shadowed by a local `next`: validation refuses the module.
- `/clear` and an in-app `/resume` raise `session.end` and **no** `session.start`: the process goes on under a new session id. What belongs to one chat is reset in `forgetChat`; timers must outlive both. A test for either ends the session and does not start another.
- The same holds for `on` and `$`: no local may take those names. `$` may be passed only to a function declared at the top of the hooks file or imported from the mod's own files, so a helper that needs `$` and the session's variables is written inline or as a closure that uses `$` without taking it. `$.noun.method` is always called, never used as a value or behind `?.`.
- A hook the test registers that throws is skipped, and the call goes on to the engine's own implementation. Do not fake a failing disk by throwing from `fs.write`: answer a missed write (`missWrites` in `world()`), which touches nothing.
- `world()` gives every file a version, serves a manifest when given one (`manifest`), and takes `usage` for the limits and context the app reports. An event the test wants answered can be registered once only: add an option to `world()` when a second test needs the same event.
- The plugin's runtime is an interpreter: a SHA-256 compression takes about 15 microseconds. Keep loops over bytes short, and see `KDF_ROUNDS` in `hooks/crypt.ts` for what that meant for key derivation.
- Time budgets live in `tests/bench.test.ts`: 2,000 transcript replies under 1.5 s (about 20 ms here), 12,000 hour rows summed under 1.5 s (about 65 ms), 200 KiB sealed and opened under 3 s each (about 100 ms). A failure names the measured time.
- A test has five seconds unless it says otherwise. Key derivation takes three to four times as long on a CI runner as here: a test that makes more than one key, or takes more than half a second here, sets `{ timeoutMs: 60_000 }` as the second argument of `test`.
- Generated-input tests in `tests/property.test.ts` name the seed and round of a failure: add that seed to `SEEDS` to see it again.
- A run in the real engine without a window: start the bundled `claude.exe` with `-p --input-format stream-json --output-format stream-json --verbose --plugin-dir <successor> --no-session-persistence --debug-file <log>`, with a clean environment (only `PATH`, `USERPROFILE`, `APPDATA`, `LOCALAPPDATA`, `SystemRoot`, `TEMP`; none of a host session's `CLAUDE_CODE_*` variables), keep stdin open and write user messages that are slash commands. Commands marked `immediate` answer without a sign-in. Settings go in as `--settings '{"pluginConfigs":{"usage-pro@inline":{"options":{…}}}}'`. From Git Bash, do not pass `/command` as an argument: it is turned into a Windows path. The plugin's store for such a run is `usage-pro_inline-*.json` in the real config's `plugins/store`: remove it afterwards.
- The debug log names every plugin call (`$.store.set (usage-pro@inline): …`) and every failed hook (`ERROR … hook skipped`). Its lines are long: do not cut them when looking for an event list.
- Reference values for `tests/crypt.test.ts` come from Node's `crypto` (`createHash`, `createHmac`, `pbkdf2Sync`, `createCipheriv('chacha20-poly1305')`), never from the code under test. Regenerate them the same way if a vector is added.
- When state shapes change, update the declarations and test fixtures with the new shape, and verify legacy behavior. Read only the matching section of the [test-kit documentation](https://code.claude.com/docs/en/plugins/mods/test) for unknown mock or hook behavior.
