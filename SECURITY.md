# Security

## Reporting a problem

Please report a vulnerability privately, through the repository's **Security → Report a vulnerability** form on GitHub, and not in a public issue. Say what you found, how to reproduce it, and which version (`/usage-diagnostics` in Usage Pilot Pro prints a redacted report that helps). You will get an answer as soon as the maintainer has read it; there is no paid bounty.

## What this plugin can reach

- **Files on this computer:** Claude Code's transcripts, the plugin's store, and files you ask it to write under the Claude configuration folder. The provider report reads enabled Codex or Gemini CLI logs and explicitly selected ChatGPT JSON exports. It extracts usage metadata locally, keeps no prompt or reply text, and makes no provider requests. With device sync on, the token counts and model names read from Codex and Gemini CLI logs go into this device's sync file with Claude's.
- **The network:** `api.github.com` only, and only once you set a token for device sync. Nothing else is declared in the manifest, and there is no telemetry. `/usage-help network` says what leaves the computer with your settings as they are.
- **Model calls:** keep-warm pings, preflight, auto effort, handoffs and routing that changes a request, each only when turned on or asked for. `/usage-stop` holds all of them, in every open chat.

## What to know before relying on it

- **The sync encryption has had no outside review.** The app offers plugins no cipher, so ChaCha20-Poly1305, HMAC-SHA-256 and PBKDF2 are written out in [hooks/crypt.ts](hooks/crypt.ts) and checked against reference values from Node's `crypto` in [tests/crypt.test.ts](tests/crypt.test.ts). The key is made with 20,000 rounds because plugins run in an interpreter, so its strength is your passphrase's: use the seven random words `/usage-pro sync passphrase` makes, or better.
- **A sync place is shared storage.** Everyone who can write to the folder or gist can add a device file. Such files are read as untrusted data (shape, sizes and ids are checked), and with a passphrase set a file that opens with it wins over a plain one of the same device. A device that still writes plain files is shown as such by `/usage-pro sync`.
- **Credential redaction is by pattern.** Likely credentials are taken out of handoffs, notes, templates, the task list, the log and diagnostics before they are shown or kept. A secret in a form no pattern knows is not found: read a handoff before you pass it on.
- **A GitHub token** is taken only in the plugin setting the app keeps as a secret. It needs the `gist` permission and nothing else.
