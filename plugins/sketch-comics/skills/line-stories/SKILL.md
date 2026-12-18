---
name: line-stories
description: >
  Makes original single-line animations: one continuous white line on a solid colour is
  the ground, the character and every object, in the style of the Italian animated series
  La Linea. The line breaks, ends or morphs into stairs and bridges, a line-drawn hand
  draws fixes, and characters talk in scribble. Produces an animated SVG plus MP4/GIF and
  a storyboard of key frames. Use when the user asks for a La Linea-style or
  single-line / one-line / continuous-line animation, an animated line gag, a line
  character walking on a line, or a storyboard for such an animation. Not for stick-figure
  comics or still illustrations (use the sketch-comics skill), and not for
  character animation with faces, colour fills or realistic motion.
allowed-tools:
  - Read
  - Write
  - Edit
  - Glob
  - Bash(find:*sketch-comics*)
  - Bash(bash:*sketch-comics/scripts/run.sh*)
---

# Line stories

Turn an idea into a short single-line animation. You write a JSON timeline (scenes,
original line characters, actions); the renderer, shared with the sketch-comics skill,
turns it into an animated SVG, plus by default an MP4 and a storyboard, and a GIF when
the user asks for one. Animations are always silent. Output is deterministic: the same
timeline always gives the same animation.

**Done means:** the animation and the requested formats exist as files, the storyboard
passed "Check before delivering", and the reply names every file written.

## Scope

- Deliver what was asked: the gag or story, its length, the formats. Default to one
  scene of 8-20 seconds; make a multi-scene episode only when the user asks for one.
- Write the gag yourself when the user gives only a premise; follow their beats when they
  give them.
- Make routine choices yourself: colours, positions, timing, character looks, file names.
  Ask only when the request names no situation or character to animate.
- Write new files only. If a target file exists and this session did not write it, pick
  a new name. Exception: you may add characters, or a `line` look, to the project cast
  file; never change its existing entries.
- Never add an audio track or any sound, original or not.

## Originality rules

Read `reference/gags-and-originality.md` before writing any timeline; its "Originality"
list applies to every output. In short: original characters only (never the big-nosed
profile figure of the series), no series or creator names in any output (the renderer
rejects the character's and creator's names in titles, captions and written text, and
warns on "la linea"), no restaged episodes or ads, the hand
is always the renderer's line-drawn hand, and silent output. If a request needs one of
these, decline that part in one sentence and offer an original version.

## Running the renderer

The renderer belongs to the sketch-comics skill in the same plugin. Resolve its wrapper
once, then write that literal absolute path in every command:

```bash
find ~/.claude -path '*/sketch-comics/scripts/run.sh' -print -quit 2>/dev/null
```

Node.js 20 or newer is required. The first command installs the pinned npm packages;
give it a timeout of 10 minutes. Rendering takes about 1 second per second of animation
for MP4/GIF; give `animate` a timeout of 10 minutes.

| Command | Result |
|---|---|
| `bash <run.sh> animate timeline.json [-o out.svg] [--storyboard] [--mp4] [--gif] [--fps N] [--no-loop] [--cast cast.json]` | Animated SVG (default: next to the timeline file), plus storyboard SVG + PNG, MP4, GIF |
| `bash <run.sh> animate-check timeline.json [--cast cast.json]` | Validates; prints duration, frame count and warnings; writes nothing |
| `bash <run.sh> install-browser` | Downloads Chromium (about 170 MB); timeout 10 minutes |

Both commands print a JSON object with the written paths and a `warnings` list. MP4/GIF
need ffmpeg and a browser, the storyboard PNG a browser. When `animate` reports
`exportError`, the SVG (and storyboard SVG) are still written: deliver those, say which
format is missing and why, and offer `install-browser` (only after the user agrees) or
installing ffmpeg.

Default formats: the animated SVG, the MP4 (`--mp4`) and the storyboard (`--storyboard`).
Add `--gif` when the user asks for a GIF, or names chat, slides or a README as the
destination.

## Writing the timeline

Read `reference/timeline-spec.md` before writing a timeline: it lists every action,
object, character option and default. Start from the closest example:

| Request | Start from |
|---|---|
| A short gag | `examples/gap-gag.json` |
| An episode with several scenes | `examples/episode.json` |
| Recurring characters | `examples/.sketch-comics/cast.json` (give your characters a `line` look in the project cast file) |

Recurring characters belong in the project's cast file `.sketch-comics/cast.json` (at
the git repository root, otherwise the current working directory), as a `line` entry next
to any comic look. Write timeline files where the user asked, otherwise in an
`animations/` folder at the project root.

## Check before delivering

These steps run in order, because each needs the output of the one before:

1. Run `animate` with `--storyboard` and the requested formats.
2. Resolve every warning by changing the timeline and rendering again. Three warnings are
   reported instead of fixed: an animated SVG over 3 MB (deliver the MP4 as the main
   format), a character the font cannot draw that the user asked for, and "la linea" in
   text the user wrote in ordinary Italian. After 3 renders
   that still show the same warning, stop and report it.
3. Read the storyboard PNG and check it against this list: each beat of the gag is
   visible in order (the storyboard holds at most 8 moments: put a `caption` on each
   beat's last action so it is chosen); actors stand on the line or a bridge (not
   floating, not cut off by the frame); objects do not overlap the actor unintentionally; written text is readable
   and inside the frame; nothing in it breaks the originality list. Fix what fails and
   render again.

Without a browser, steps 1-2 run with the SVG only; say in the reply that the animation
was checked by the renderer's warnings only.

## Reply

Lead with what was made, then list the files with their full paths. Report unresolved
warnings and missing formats. If the user says the animation is for commercial use, add
one sentence: a drawing hand with a lone line character still recalls the series, see
the plugin README. At most 6 lines: no recap of the process and no frame-by-frame
description.
