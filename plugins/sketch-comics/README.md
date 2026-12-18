# sketch-comics

Original hand-drawn stick-figure comics, illustrations, diagrams and charts in a
minimalist webcomic style (the look people call "xkcd-style"). Claude writes a small JSON
scene description, and a bundled renderer draws it as editable SVG with a consistent
hand-drawn wobble and hand lettering. It can also export PNG and PDF, and build
illustrated long-form stories.

![A three-panel strip about estimates](docs/example-strip.png)

![Three hand-drawn charts](docs/example-charts.png)

## Installation

```bash
/plugin marketplace add ebner/agentics
/plugin install sketch-comics@agentics
```

Requires **Node.js 20 or newer**. On first use the skill installs its pinned npm packages
into the plugin's own directory. PNG and PDF export need headless Chromium: the skill uses
an installed Google Chrome if there is one; otherwise it asks before downloading Chromium
once (about 170 MB, into Playwright's cache folder). SVG output works without it.

## Usage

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

## Originality and licensing

- The skill creates new comics in a general visual style. It will not redraw existing
  comics, jokes or recurring characters, put another creator's name on its output, or use
  any font other than the bundled one. Names of existing webcomic characters are rejected
  in the cast file. This plugin is not affiliated with or endorsed by xkcd or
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
- The code is MIT-licensed. Dependencies: rough.js (MIT), opentype.js (MIT), subset-font
  (BSD-3-Clause), marked (MIT), playwright-core (Apache-2.0).

## Security and cost

The renderer runs locally and makes no network requests. The npm install on first use
fetches the pinned packages from the npm registry with install scripts disabled.
`install-browser` downloads Chromium from Playwright's CDN, and only after you agree. The
optional raster route bills images to your own Gemini API key through the gemini-imagegen
plugin.

## Development

```bash
cd plugins/sketch-comics/skills/sketch-comics
npm ci --ignore-scripts
npm test            # node:test; the PNG test is skipped when no Chromium is available
npm run build-font  # rebuilds fonts/StickfolkSans-Regular.otf from fonts/source/
```
