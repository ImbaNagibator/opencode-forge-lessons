# opencode-forge-lessons

A self-improving memory plugin for [OpenCode](https://opencode.ai) v2. When the agent makes a mistake and you correct it, Forge turns the correction into a lesson draft. You review drafts in the TUI, and approved lessons are injected into future requests for this project — so the same mistake does not happen twice.

Part of the **Forge** family:

- [`opencode-forge-lessons`](https://github.com/ImbaNagibator/opencode-forge-lessons) — project lessons (this repo)
- [`opencode-forge-contract`](https://github.com/ImbaNagibator/opencode-forge-contract) — spec-locked acceptance criteria
- [`opencode-forge-pilot`](https://github.com/ImbaNagibator/opencode-forge-pilot) — live session supervision panel
- [`opencode-forge-graph`](https://github.com/ImbaNagibator/opencode-forge-graph) — local TS/JS code graph; appends related approved lessons to its tool results
- [`opencode-forge-verify`](https://github.com/ImbaNagibator/opencode-forge-verify) — runs verification commands and records evidence, using graph-impacted tests in its suggestions
- [`opencode-forge-method`](https://github.com/ImbaNagibator/opencode-forge-method) — skill pack (brainstorm, plan, TDD, debug, review, finish, handoff, UI accessibility) wired into the Forge plugins
- [`opencode-forge-crew`](https://github.com/ImbaNagibator/opencode-forge-crew) — role subagents, `/crew-*` commands, enforced destructive-command guard and edit freeze

Each package is independent; install only what you need. `opencode-forge-pilot` reads the state created by the other packages to show a summary.

## What it does

**1. The agent can record a lesson.** The server part registers the `forge_lesson` tool:

- `action: "add"` with `title` and `body` — saves a **draft** for the user to review. The tool description tells the agent to call it immediately whenever the user corrects it or it discovers a non-obvious project pitfall.
- `action: "list"` — shows approved lessons and pending drafts.

**2. Corrections are caught automatically.** A `prompt` hook watches incoming user messages. A small bilingual (Russian/English) heuristic detects messages that look like a correction ("нет, не так…", "я же говорил…", "actually, don't…") and saves the message as a draft lesson. No model is called and duplicates are ignored. Because every automatic draft still requires approval, a false positive costs one click.

**3. Approved lessons shape future requests.** A `context` hook appends an approved-lessons block to the system instructions of every model request in this project. Only lessons with `status: "approved"` are included. The block is capped at **25 lessons / 6000 characters**; the most recent lessons win.

**4. Review in the TUI.**

- `/lessons` (or palette → **Forge Lessons: review drafts**) — pick a draft, then approve or reject it.
- `/lesson some rule to remember` — add an approved lesson directly. `/lesson` without arguments opens a two-step prompt (title, body).
- While drafts are waiting, a subtle `lessons: N drafts to review` indicator appears in the prompt footer.

## Install

Install from npm:

```bash
opencode plugin add opencode-forge-lessons@latest
```

Or add it to the `plugins` array in `opencode.json` (or `opencode.jsonc`) — global (`~/.config/opencode/opencode.json`) or project-local:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    "opencode-forge-lessons@latest"
  ]
}
```

`@latest` follows new releases; pin a version or range instead if you want stable updates. Config reloads live; no restart is needed. Run `/lessons` to verify the TUI part loaded.

For local development, clone the repo, install dependencies and point OpenCode at the package directory:

```bash
git clone https://github.com/ImbaNagibator/opencode-forge-lessons.git ~/src/opencode-forge-lessons
cd ~/src/opencode-forge-lessons
npm install
```

```jsonc
"plugins": ["/Users/you/src/opencode-forge-lessons"]
```

Or symlink it into `.opencode/plugins/opencode-forge-lessons`.

## State

Everything lives in the project directory:

```text
<project>/.opencode/forge/lessons.json
```

The project root is the nearest ancestor containing `.git` or `.opencode` (falling back to the current directory), so starting OpenCode in a subdirectory uses the same file. Writes are atomic (temp file + rename).

```jsonc
{
  "version": 1,
  "lessons": [
    {
      "id": "l-3f9a1c",
      "title": "Use pnpm, not npm",
      "body": "The repo uses pnpm-lock.yaml; npm install breaks the lockfile.",
      "status": "approved",      // "draft" | "approved"
      "source": "agent",         // "agent" | "auto" | "user"
      "createdAt": 1766400000000,
      "sessionID": "ses_..."     // optional
    }
  ]
}
```

`lessons.json` can be committed to git to share approved lessons with the team. Delete the file to reset all lessons.

## Limits and notes

- `title` is capped at 120 characters, `body` at 2000 characters (whitespace-trimmed).
- Duplicate lessons (same body ignoring whitespace and case) are not added twice.
- Only the TUI part can approve/reject drafts; the server part never approves anything on its own.
- State is file-based, so the TUI and the OpenCode server are expected to share a filesystem (local sessions). Remote-server setups are not supported yet.
- The TUI polls the state file every 1.5 seconds while a TUI is open.
- No hooks modify your messages or tool inputs; the plugin only adds a system block and drafts.

## Development

```bash
npm install
npm run typecheck
npm test
```

`src/lessons.ts` contains all pure logic (deduplication, limits, the correction heuristic, formatting) and is covered by `node --test`. `src/index.ts` is the server part (`@opencode/plugin`), `src/tui.tsx` is the TUI part (`@opencode/plugin/tui`).

## License

MIT
