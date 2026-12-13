---
description: Start or resume a Socratic tutoring session on a topic
argument-hint: "<topic> [--target 4|5] [--resume]"
allowed-tools: ["Skill", "Read", "Write", "Edit", "Bash", "Glob", "Grep", "WebSearch", "WebFetch", "AskUserQuestion"]
---

# Socratic tutor: learn

Load the **`socratic-tutor` skill** and follow it. This command only maps its arguments onto
that skill. Running it confirms that the user wants a tutoring session, so skip the skill's
intent question.

Arguments (`$ARGUMENTS`):

- `<topic>`: everything that is not a flag. It may name files or directories in the current
  project ("this repository's auth module", `docs/design.md`); then the course is built from
  them. With no topic, ask for one in plain text.
- `--target 4|5`: the target level. Without it the skill's default applies (4, or 5 when the
  topic text asks for full mastery).
- `--resume`: continue the topic's saved progress without asking whether to resume or restart.
  When no progress file exists for the topic, say so in one sentence and start a new course.
