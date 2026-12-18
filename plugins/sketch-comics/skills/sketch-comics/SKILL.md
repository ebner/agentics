---
name: sketch-comics
description: >
  Draws original hand-drawn stick-figure comics, illustrations, diagrams and charts in a
  minimalist webcomic style (the look people call "xkcd-style"), as editable SVG with
  PNG/PDF export, and illustrated long-form stories (Markdown + SVG, self-contained HTML).
  Use when the user asks for an xkcd-style comic, a stick-figure or sketch-style comic
  strip or gag panel, a stick-figure illustration, a hand-drawn or sketchy chart, graph,
  flowchart or diagram, an illustrated story or explainer with stick figures, or a
  recurring cast of stick-figure characters. Not for manga, painted or detailed
  illustrations, photos, precise technical diagrams (Mermaid, Graphviz), or animation
  (single-line animation is the line-stories skill; other animation is not supported).
allowed-tools:
  - Read
  - Write
  - Edit
  - Glob
  - Bash(find:*sketch-comics*)
  - Bash(bash:*sketch-comics/scripts/run.sh*)
---

# Sketch comics

Turn an idea into an original stick-figure comic, illustration, diagram or chart. You
write a JSON scene description; the bundled renderer draws it with a consistent
hand-drawn wobble, hand lettering (the bundled Stickfolk Sans font, with European Latin
letters) and deterministic output: the same scene and seed always give the same SVG.

**Done means:** the requested drawings exist as files, each passed "Check before
delivering", and the reply names every file written.

## Scope

- Deliver what was asked: the number of panels, the subject, the format. Do not add
  panels, characters, a title or a caption the user did not ask for. Exceptions: always
  add an `altText`, and a single panel may carry its punchline as the caption.
- Writing the joke or story is part of the job when the user gives only a premise; when
  they give the dialogue, use their words.
- Make routine choices yourself: seed, positions, poses, panel sizes, file names. Ask
  only when the request names no subject or situation to draw.
- Write new files only. If a target file exists and this session did not write it, pick
  a new name instead of overwriting it.

## Originality rules

These apply to every output (comics, illustrations, charts, diagrams, stories, raster
images). The full list is the "Originality" section of `reference/storytelling.md`; read
it before writing any scene. In short: never redraw an existing comic, chart, diagram or
table, its joke or its dialogue; never use an existing webcomic's recurring characters;
never put a comic's or creator's name in the output (drawings, `title`, `caption`,
`altText`, file and folder names, story text). Describing the style as "xkcd-like" in
conversation is fine. SVG lettering uses only the bundled Stickfolk Sans; never add or
reference another font. If a request needs one of these,
decline that part in one sentence and offer an original version of the idea.

## Running the renderer

Resolve the wrapper's path once, then write that literal absolute path in every command
(a shell variable does not survive between commands):

```bash
find ~/.claude -path '*/sketch-comics/scripts/run.sh' -print -quit 2>/dev/null
```

Node.js 20 or newer is required. The first command installs the pinned npm packages;
give it a timeout of 10 minutes.

| Command | Result |
|---|---|
| `bash <run.sh> render scene.json [-o out.svg] [--png [file.png]] [--pdf [file.pdf]] [--scale 2] [--outline-text] [--cast cast.json]` | SVG (default: next to the scene file), optionally PNG/PDF |
| `bash <run.sh> check scene.json [--cast cast.json]` | Validates and reports layout warnings; writes nothing |
| `bash <run.sh> story story.md [-o outdir] [--pdf] [--cast cast.json]` | Long-form story into `outdir` (default: `<story>-out/` next to the story): Markdown + SVGs, HTML, optional PDF |
| `bash <run.sh> export file.svg --png` or `export story.html --pdf` | Converts an existing render |
| `bash <run.sh> install-browser` | Downloads Chromium (about 170 MB) for PNG/PDF export; timeout 10 minutes |

`render`, `check` and `story` print a JSON object with the written paths and a `warnings`
list; `export` prints the written paths. `--outline-text` turns lettering into paths, for
editors that ignore embedded fonts (the text is then no longer selectable).

PNG/PDF export uses headless Chromium or an installed Google Chrome. When `render`
reports `exportError` ("No Chromium available"), the SVG is still written: check the
drawing with the renderer's warnings only, deliver the SVG, and offer the one-time
download (about 170 MB) in the reply. Run `install-browser` only after the user agrees.

## Writing the scene

Read `reference/scene-spec.md` before writing a scene: it lists every element, pose,
prop and option, with the sizes needed to place things (figure height, chair and desk
heights). Copy the closest file from `examples/` as a starting point:

| Request | Start from |
|---|---|
| A single gag panel | `examples/single-panel.json` |
| A multi-panel strip | `examples/strip.json` |
| A flowchart or diagram | `examples/flowchart.json` |
| A chart or graph | `examples/charts.json` |
| An illustrated story or explainer | `examples/story.md` |
| Recurring characters | `examples/.sketch-comics/cast.json` (the examples use these characters; define your own in the project cast file) |

For comics and stories, read `reference/storytelling.md` for beats, dialogue length and
staging.

Characters that appear in more than one panel or comic belong in the cast file
`.sketch-comics/cast.json` at the project root (the git repository root, otherwise the
current working directory); the renderer finds it from any subfolder. Create it when a
comic introduces named characters, and reuse it in later comics. Write scene files where
the user asked, otherwise in a `comics/` folder at the project root.

Use free-drawing elements (`path`, `line`, `circle`, `ellipse`, `rect`, `polygon`) for
anything the figure and prop vocabulary lacks; they get the same wobble.

## Check before delivering

These steps run in order, because each needs the output of the one before:

1. Render with `--png`. For a story, run `story`, then `export images/<name>.svg --png`
   for each sketch.
2. Resolve every warning: change the scene and render again. Two warnings may stay and
   are reported in the reply instead: a character the font cannot draw that the user
   asked for, and a cast name the renderer flags as an existing character's name when
   the user chose that name. After 3 renders that still show the same warning, stop
   changing the scene and report the warning.
3. Read each PNG and check it against this list: every line of dialogue is readable and
   attached to the right speaker; no text crosses a line, figure or other text; figures
   face whom they talk to; the punchline is in the last panel; chart labels and
   annotations do not collide; nothing in the drawing breaks the originality rules. Fix
   what fails and render again.

Without a browser, steps 1-2 run on the SVG and its warnings; say in the reply that the
drawing was checked by the renderer's layout warnings only.

To vary a drawing that looks off (an awkward wobble, a stroke through a letter), change
`seed` before changing the layout.

## Raster images

For painterly or shaded images the vector renderer cannot draw, read
`reference/raster-route.md`. It uses the separate gemini-imagegen plugin and is billed to
the user's Gemini API key: offer it with the number of images, and generate only after
the user agrees.

## Reply

Lead with what was made, then list the files (SVG, and PNG/PDF/HTML/Markdown when
produced) with their full paths. Add the comic's text only if the user cannot open
images. Report unresolved warnings and anything not done. If the user says the output is
for commercial use, add one sentence: the bundled lettering derives from xkcd's lettering,
so the plugin's README discourages commercial use. At most 6 lines: no recap of
the process, no description of each panel.
