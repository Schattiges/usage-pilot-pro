# Memory and skill suggestions

**Suggestion mode:** `when-useful`

| Mode | Behavior |
| --- | --- |
| `when-useful` | After the current task has progressed, offer one short suggestion when a recurring convention, correction, or tested workflow would save material effort in future sessions. |
| `on-request` | Suggest a memory or skill only when the user asks about saving or reusing it. |
| `off` | Keep working from existing project instructions and skip new persistence suggestions. |

Change the mode by editing the setting above or following the user's instruction in the current chat. This is an agent workflow setting. It does not add a model call or auto-save anything in the plugin.

## Offer the intended scope

| Scope | What to save and where |
| --- | --- |
| Current chat | Use it for the rest of this conversation. Keep it in the chat context. |
| This project | For a stable shared convention, update the confirmed list below or the specific project document after approval. Use a Git-ignored `PREFERENCES.local.md` in this vault for a private project preference. |
| All projects | Offer an exact wording and use the client's supported personal instruction or memory feature only with the user's approval. If global storage is unavailable, return the wording to the user and keep working within the selected local scope. |
| Reusable skill | Suggest a small skill for a tested repeatable procedure with a stable trigger, prerequisites, steps, and a check. State whether it would be project-only or personal before creating it. Keep the reference short and load the skill on demand. |

Offer only applicable scopes. If a naming example uses a leading underscore, confirm exactly what it means before saving it. “Use `_` for intentionally unused TypeScript parameters in this project” is one possible preference. An example alone does not apply that convention. Project scope is the smallest durable scope for a repo-specific rule. Keep secrets, usage transcripts, and private user details out of project memories and reusable skills.

## Confirmed project preferences

- Use English for repository documentation and user-facing project text.
- Prefer a short shared entry point, scoped searches, and notes loaded on demand. Keep `vault/CURRENT.md` short enough to resume without rereading history.
