# Working on the Usage Pilot successor

This is the local working repo. The reference clone is `../original-usage-pilot/`. The planning documents this guide and the vault link to with `../` (the requirements register, progress table and release handoff) are the owner's handoff folder beside this repository: they are not part of it, and a clone without them works from the code, the tests and [CHANGELOG.md](CHANGELOG.md). Use English for source documentation, UI copy, and project notes.

1. Start with the requested outcome. For resumed work, read [vault/CURRENT.md](vault/CURRENT.md). For a new task, use the relevant row below.
2. Search by requirement ID, symbol, or event. Open a bounded excerpt around the result. Expand to callers, tests, and schemas only when necessary.
3. Run the relevant tests, then the full native checks before marking a slice verified. Update `vault/CURRENT.md` after a substantive change. Keep it short and current.

| Need | Open |
| --- | --- |
| Find a source path, hook, command, test, or requirement section | [vault/MAP.md](vault/MAP.md) |
| Run validation and tests, or inspect a host API | [vault/TOOLING.md](vault/TOOLING.md) |
| Check confirmed product, privacy, and release decisions | [vault/DECISIONS.md](vault/DECISIONS.md) |
| Consider saving a convention, memory, or repeatable skill | [vault/PREFERENCES.md](vault/PREFERENCES.md) |

Read only the applicable sections and use normal links for on-demand context. Keep the full planning register and the reference copy out of routine startup reads. For accepted behavior, consult the exact requirement row and relevant behavior setting in `../REQUIREMENTS.md`.

### Constraints for every change

Keep accounting accurate and label estimates and stale readings. Keep independent account quotas. Critical automation and extra model calls are off by default. Automatic Escalation and Usage Milestones are excluded. Preserve the original notices and authorship. Keep work local until the owner authorizes a remote action.

For memory or skill suggestions, follow the mode and scope in `vault/PREFERENCES.md`. A short proposal is sufficient when a new rule could be useful again. Persist it only within the scope the user selects.
