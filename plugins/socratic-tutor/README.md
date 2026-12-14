# socratic-tutor

A strict personal tutor that teaches a topic to mastery with the Socratic method. It does not
lecture; it asks one question at a time and makes you predict, explain and defend your answers.

- **Diagnostic first:** 3 to 5 questions place you on each subskill before any teaching.
- **Skill map:** every subskill is tracked at levels 0 to 5, shown as a bar chart after each
  change. A level is raised only on two logged passes, at least one of them unprompted recall.
- **Saved between sessions:** progress lives in one Markdown file per topic, with a log of every
  check.
- **Spaced review across days:** each subskill gets a review date 1, 2, 4, 8 or 16 days out,
  depending on its level. Resuming a topic starts with whatever is due.
- **Your own material:** "teach me this repository's auth module" builds the course from your
  files, with questions that point at real lines.
- **Real exercises:** where the agent can run commands, it runs your solution to check what it
  actually does. It never writes the solution for you.
- **Final assessment:** a mixed test covering every subskill plus one integrative problem.

The skill is a single, portable `SKILL.md` following the [Agent Skills](https://agentskills.io)
format. It works in Claude Code, Hermes Agent, OpenClaw, Codex CLI and other agents that load
`SKILL.md` skills. File, shell, web and multiple-choice tools are optional; without them it
falls back to plain text and a copy-and-paste state block.

## Installation

### Claude Code

```bash
/plugin marketplace add ebner/agentics
/plugin install socratic-tutor@agentics
```

### Hermes Agent, OpenClaw, Codex CLI and other agents

Copy the skill directory, `plugins/socratic-tutor/skills/socratic-tutor/` (`SKILL.md` and
`LICENSE`), into the agent's skills folder:

| Agent | Skills folder |
| --- | --- |
| Hermes Agent | `~/.hermes/skills/<category>/socratic-tutor/`, for example `~/.hermes/skills/education/socratic-tutor/` |
| OpenClaw | `~/.openclaw/skills/socratic-tutor/` (all local agents) or `<workspace>/skills/socratic-tutor/` (one agent) |
| Codex CLI | `$CODEX_HOME/skills/socratic-tutor/` (default `~/.codex/skills/`) |

For a plain chatbot, paste the body of `SKILL.md` into the chat or a custom prompt, followed by
what you want to learn.

## Usage

Start with a trigger phrase, for example "teach me SQL window functions", "quiz me on Rust
lifetimes", or "help me master this repository's build system". In Claude Code you can also run
the command:

```
/socratic-tutor:learn <topic> [--target 4|5] [--resume]
```

- `--target 5` aims for full mastery ("can teach it"); the default target is 4 ("can do
  independently").
- `--resume` continues the saved progress without asking.

During a session you can say "show progress", "harder", "easier", "just tell me" (a direct
answer for this question only), "save state", or "stop".

## Where progress is saved

One Markdown file per topic, in the host agent's own home directory:

| Agent | Directory |
| --- | --- |
| Claude Code | `~/.claude/socratic-tutor/` |
| Hermes Agent | `~/.hermes/socratic-tutor/` |
| OpenClaw | `~/.openclaw/socratic-tutor/` |
| Codex CLI | `~/.codex/socratic-tutor/` |
| Any other agent | asks once, suggesting `~/.socratic-tutor/` |

Tell the tutor a different directory and it uses that instead. Without file access, "save state"
prints a block you paste back after "resume from:" next time.

## What it runs

- It writes only its own progress files without asking.
- It runs your exercise file with the language's standard interpreter, compiler or test runner.
  It asks before installing packages, using the network, or running anything that writes
  outside the exercise's directory.
- It uses web search, where available, to check facts before teaching material it is not certain
  of, such as API behaviour, software versions or laws.

## Credits

Adapted from the `socratic-tutor` skill in
[janestreet/agent_skills](https://github.com/janestreet/agent_skills/tree/7c6715c2/socratic-tutor)
(commit `7c6715c2`), Copyright (c) 2026 Jane Street Group, LLC, MIT License. The changes add
saved progress, cross-session spaced review, teaching from your own files, exercise checking,
fact-checks, and host-neutral tool use. `skills/socratic-tutor/LICENSE` carries both copyright
notices.
