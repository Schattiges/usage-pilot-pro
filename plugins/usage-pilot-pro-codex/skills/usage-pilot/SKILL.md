---
name: usage-pilot
description: "Answer questions about the person's AI usage, cost and limits (Claude Code, Codex, Gemini CLI and chat exports) from files on this computer, with the Usage Pilot Pro tools."
---

# Usage Pilot Pro

Use the `usage-pilot-pro` MCP tools whenever the person asks how much they used, spent or have left, which model or project cost the most, or how close they are to a limit.

- `usage_summary`: Claude Code today, this week, this month and all time, and Codex's own token use with the limits Codex last reported. Start here.
- `usage_breakdown`: Claude Code as a table by `day`, `week`, `month`, `model`, `project`, `session`, `hour` or `weekday`.
- `provider_usage`: Codex and Gemini CLI from their own logs (`provider`: `codex`, `gemini` or `all`).
- `export_usage`: counts a ChatGPT, claude.ai or Google Takeout (Gemini) data export at a path the person gives.
How to answer:

- Quote the figures the tool gives; do not work out new totals in your head.
- Costs are at API list prices. On a Claude or ChatGPT subscription they show the value used, not what was billed. Say so when it matters.
- Codex and Gemini figures are tokens only unless the person set prices of their own. Never invent a price for them.
- Everything is read from this computer. Usage on other computers, the web apps or the phone is not included, except what an export holds.
- The tools only read. They change nothing and send nothing anywhere.
