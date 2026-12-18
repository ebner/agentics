# Agentics — Claude Code Plugin Marketplace

A collection of advanced Claude Code plugins for research, content generation, and more.

## Installation

```bash
# Add this marketplace to Claude Code:
/plugin marketplace add ebner/agentics

# Install individual plugins:
/plugin install deep-research@agentics
/plugin install gemini-imagegen@agentics
/plugin install conductor@agentics
/plugin install socratic-tutor@agentics
/plugin install patchday@agentics
/plugin install sketch-comics@agentics
```

## Security and cost

These plugins run with the same permissions as your Claude Code session. Know what each one does
before you install it:

- **deep-research** fetches and reads web pages and runs many research subagents in parallel. A
  deep run can use a large share of your plan's usage or a significant amount of API spend.
- **gemini-imagegen** calls the Google Gemini API, which is billed per image by Google, using the
  `GEMINI_API_KEY` from your environment. The key is never written to disk. On first use it
  creates a Python virtual environment inside the plugin directory and installs the pinned packages
  from `requirements.txt` from PyPI.
- **conductor** runs your project's build and test commands, creates git branches and worktrees,
  and (when installed) runs the OpenAI Codex CLI, which bills against your OpenAI account. Codex
  runs in its sandbox with writes confined to the project and network off. conductor never
  commits to your branch or pushes. The plugin's README describes its safety model in detail.
  Fan-out mode starts many agents in parallel.
- **socratic-tutor** writes one progress file per topic under the agent's home directory (for
  Claude Code, `~/.claude/socratic-tutor/`). It runs your exercise solutions with the language's
  standard interpreter or test runner, and asks before installing packages, using the network, or
  running anything that writes outside the exercise's directory. It may search the web to
  fact-check material before teaching it.
- **patchday** runs your project's build, test and audit commands, pulls and runs scanner and
  service images through Docker (Trivy, and the images it smoke-tests), reads your forge's
  pull requests and security alerts with `gh`, and creates a sweep branch. It merges, pushes,
  tags, releases and deploys only through your repository's own scripts and workflows, and it
  asks first unless your request already asked for that step (see its README for the full
  list of confirmation points).
- **sketch-comics** renders drawings and animations locally with no network access. On first
  use it installs its pinned npm packages (install scripts disabled) into the plugin directory;
  PNG/PDF export asks before downloading Chromium (about 170 MB) if no Chrome is installed, and
  MP4/GIF export runs your installed ffmpeg.

Report a security problem through this repository's private vulnerability reporting (the
**Security** tab), not through a public issue.

## Plugins

### deep-research

Multi-phase web research with 15 domain-specific agent profiles covering health,
finance, legal, technology, consumer products, travel, entertainment, sports,
cooking, science, education, career, parenting, pets, and general topics.
Features interactive research plan preview, iterative follow-up refinement,
batch research across multiple topics, reusable research profiles, saturation-based
termination, multilingual search, anti-misinformation framework with domain-specific
REJECT lists, and fake review detection. Produces citation-backed markdown reports
with source credibility assessment.

### gemini-imagegen

Image generation and editing using Google's Gemini API (Nano Banana 3). Supports text-to-image up
to 8K, image editing (optionally limited to a mask), upscaling, SVG vector generation and editable
layered SVG, layer decomposition, object cutouts, depth and surface-normal maps, multi-image
composition, multi-turn refinement, and transparent PNGs with native alpha. Includes prompt sidecar
metadata files for reproducibility. Nano Banana Pro support adds
identity-preserving style transfer and face-consistent composition.

### conductor

Plan big, execute small — a coordinator/orchestrator for delegated implementation. The
coordinating model plans (from an approved plan file or a raw task description), reviews, and
runs every build/test/merge; a cheaper pluggable implementer — the OpenAI Codex CLI (edit-only,
network-off) or a Claude subagent (edit tools only) — writes all the code. One command
(`/conductor:implement`) with a linear default and a `--fanout` mode (decompose into
file-disjoint units → parallel worktree implementers → verify/merge gate). Backend-agnostic
five-part spec + structured report contract, a cross-backend escalation ladder, cross-model
review on both ends, a project-agnostic build/test gate discovered from the target project's
own config, and an append-only run ledger that lets an interrupted run continue with `--resume`.
Replaces the former codex-orchestration plugin.

### socratic-tutor

A strict Socratic tutor that teaches a topic to mastery: a diagnostic, a 0-5 skill map with
evidence-based levels, one question at a time, spaced review scheduled across days, and a final
assessment. Progress is saved per topic, courses can be built from your own code or documents,
and exercise solutions are checked by running them. The skill is a portable `SKILL.md` that also
runs in Hermes Agent, OpenClaw and Codex CLI. Adapted from Jane Street's `socratic-tutor` skill
(MIT).

### patchday

Security patch day for any stack. Triages and merges the open Dependabot/Renovate PRs (merging
each PR's head so the forge records it as merged; on squash-only repositories, landing one commit
per PR and closing each PR with a pointer to it), then finds the security fixes no PR covers:
advisories in development dependencies that CI scans skip, override pins that a framework bump
turned into downgrades, container base images that lag their distribution's security
repository, and runtime lines past their support window. It verifies the combined result with
the project's own gates plus fresh scans of the built images, and finishes with a hotfix
release through the repository's own release and deploy path. Detects pnpm, npm, yarn, bun,
Maven, Gradle, uv, poetry, pip, Go, Cargo and Docker/compose, and checks GitHub Actions
workflows for actions not pinned to a commit SHA.

### sketch-comics

Original hand-drawn stick-figure comics, illustrations, diagrams and charts in a minimalist
webcomic (xkcd-like) style. Claude writes a JSON scene description and a bundled renderer
draws it as editable SVG with a consistent hand-drawn wobble and hand lettering that covers
European Latin letters, with PNG/PDF export. It supports single panels and multi-panel strips,
flowcharts, line/scatter/bar charts with annotations, a per-project cast file that keeps
characters consistent, and illustrated long-form stories as Markdown + SVG and self-contained
HTML. Output is deterministic per seed, and the skill refuses to recreate existing comics or
characters. The lettering font derives from Humor Sans, whose glyphs were taken from xkcd
comics, so commercial use of the comics is discouraged (see the plugin's README).

A second skill, **line-stories**, makes single-line animations in the style of the Italian
series La Linea: one white line on a solid colour is the ground, an original character and
every object. The line breaks open, ends, or morphs into stairs, ladders and bridges; a
line-drawn hand draws fixes; characters talk in scribble. Output is an animated SVG, MP4/GIF
and a captioned storyboard, from short gags to multi-scene episodes; lettering uses the
OFL single-stroke font Relief SingleLine, and the skill never uses the series' character,
name, music or voice.

## License

MIT
