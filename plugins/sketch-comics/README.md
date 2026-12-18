# sketch-comics

Hand-drawn comics and line animation, as two skills that share one renderer:

- **sketch-comics**: original stick-figure comics, illustrations, diagrams and charts in a
  minimalist webcomic style (the look people call "xkcd-style"), as editable SVG with PNG
  and PDF export, plus illustrated long-form stories.
- **line-stories**: original single-line animations in the style of the Italian series
  La Linea: one continuous line is the ground, the character and every object, as an
  animated SVG with MP4/GIF export and a storyboard.

Claude writes a small JSON description (a scene or a timeline) and the bundled renderer
draws it.

![A three-panel strip about estimates](docs/example-strip.png)

![Three hand-drawn charts](docs/example-charts.png)

![A single-line gag: the line breaks open, a hand draws a bridge](docs/example-line.gif)

## Installation

```bash
/plugin marketplace add ebner/agentics
/plugin install sketch-comics@agentics
```

Requires **Node.js 20 or newer**. On first use the skill installs its pinned npm packages
into the plugin's own directory. PNG and PDF export need headless Chromium: the skill uses
an installed Google Chrome if there is one; otherwise it asks before downloading Chromium
once (about 170 MB, into Playwright's cache folder). SVG output works without it. MP4 and
GIF animation export also need **ffmpeg** on the `PATH`.

## Comics (sketch-comics skill)

Ask for what you want; the skill triggers on requests such as:

- "Draw an xkcd-style comic about flaky tests"
- "Make a three-panel stick-figure strip where the intern estimates two days"
- "A hand-drawn chart of my enthusiasm over the sprint, with the first standup annotated"
- "Sketch a flowchart of our bug triage process"
- "Write a short illustrated story about our database migration, with a few stick-figure sketches"

What you get:

| Output | Files |
|---|---|
| Comic, illustration, diagram or chart | `name.svg` (the font subset is embedded, so text stays selectable), plus `name.png` / `name.pdf` on request |
| Illustrated story | `story.md` + `images/*.svg`, a self-contained `story.html`, and `story.pdf` on request |

Characters stay consistent through a per-project cast file, `.sketch-comics/cast.json`,
which the skill creates when a comic introduces named characters and reuses afterwards.

The drawing vocabulary covers 17 poses; hair, hats, glasses, beards and held objects;
23 props (desks, chairs, laptops, signs, whiteboards, servers, trees and more); free-form
paths; flowchart boxes and arrows; and line, scatter and bar charts with annotations.
The skill's [scene reference](skills/sketch-comics/reference/scene-spec.md) documents
the format, and [examples](skills/sketch-comics/examples/) holds working scenes.

For painterly or shaded raster images it can hand off to the
[gemini-imagegen](../gemini-imagegen) plugin when that plugin is installed.

## Line animations (line-stories skill)

Triggers on requests such as:

- "Make a La Linea-style animation where the line ends under the character"
- "A single-line animation: a little guy walks, the line turns into stairs, he climbs them"
- "Animate a one-line gag for our sprint review: the build breaks, a hand draws a fix"

Each animation is one white line on a solid background. Characters rise out of the line,
walk, run, jump, climb, fall through gaps, react with `?` and `!`, and talk in unreadable
scribble speech. The line can break open, end, or morph into hills, stairs, steps, ramps, walls,
pits, bridges, doors, ladders, trees and houses, and a line-drawn hand can draw or erase
things. Titles and signs are written stroke by stroke in a single-line font.

| Output | Files |
|---|---|
| Animation | `name.svg` (animated, plays in browsers; loops) and `name.mp4`; `name.gif` on request |
| Storyboard | `name.storyboard.svg` and `.png`: the key moments with captions |

Short gags (8-20 s) are the default; multi-scene episodes are supported. Animations are
silent. Characters come from the same cast file as the comics (a `line` look per
character). The [timeline reference](skills/line-stories/reference/timeline-spec.md)
documents the format, and [examples](skills/line-stories/examples/) holds working
timelines.

## Originality and licensing

### Comics

- The skill creates new comics in a general visual style. It will not redraw existing
  comics, jokes or recurring characters, put another creator's name on its output, or use
  any font other than the bundled one. Names of existing webcomic characters (and of the
  line series below) are rejected in the cast file. This plugin is not affiliated with or endorsed by xkcd or
  Randall Munroe; "xkcd" is used only to describe the style.
- The lettering font, **Stickfolk Sans**, is a Modified Version of Humor Sans (© 2009
  Michael Ciuffo) under the SIL Open Font License 1.1. It adds accented Latin letters
  composed from the original strokes (see `fonts/FONTLOG.txt`). Each SVG carries a short
  credit in its metadata.
- **Commercial use is discouraged.** According to its creator's
  [2009 release post](http://xkcdsucks.blogspot.com/2009/03/xkcdsucks-is-proud-to-present-humor.html),
  Humor Sans "was made with characters from the comics", that is, from Randall Munroe's
  hand lettering in xkcd, which is licensed for non-commercial use only (CC BY-NC 2.5). The
  OFL grant came from the font's maker, not from Munroe, so it may not cover the letter
  shapes. Typeface designs are generally not protected by US copyright, but some
  jurisdictions, including several EU countries, do protect them. Use the output for
  personal, educational and other non-commercial purposes; for commercial use, replace
  the font with an original one first. This is not legal advice.

### Line animations

- The single continuous line, solid backgrounds, the line breaking or morphing, and a
  drawing hand are general techniques. The series' own character (Osvaldo Cavandoli's
  big-nosed line man, protected in the EU until the end of 2077 and actively licensed),
  its name, its episodes, its theme music and its voice recordings are not used: the
  skill draws only original characters from generic parts, rejects the series character's
  and its creator's names in titles, captions and written text (and warns on its title), uses only its own line-drawn hand
  (never a realistic one), and makes silent video. Together, a drawing hand and a lone line character still recall the
  series; for commercial use, weigh that before publishing. This is not legal advice.
- Lettering is **Relief SingleLine** (© 2022 The Relief SingleLine Project Authors, SIL
  Open Font License 1.1), a single-stroke font, so text is drawn as lines. Its glyphs are
  converted to paths in the output.
- This plugin is not affiliated with or endorsed by the series' rights holders.

### Code

- MIT-licensed. Dependencies: rough.js (MIT), opentype.js (MIT), subset-font
  (BSD-3-Clause), marked (MIT), playwright-core (Apache-2.0), svgpath (MIT),
  points-on-path (MIT).

## Security and cost

The renderer runs locally and makes no network requests. The npm install on first use
fetches the pinned packages from the npm registry with install scripts disabled.
`install-browser` downloads Chromium from Playwright's CDN, and only after you agree.
Animation export runs your installed ffmpeg locally. The
optional raster route bills images to your own Gemini API key through the gemini-imagegen
plugin.

## Development

```bash
cd plugins/sketch-comics/skills/sketch-comics
npm ci --ignore-scripts
npm test            # node:test; PNG and video tests are skipped without Chromium / ffmpeg
npm run build-font  # rebuilds fonts/StickfolkSans-Regular.otf from fonts/source/
```
