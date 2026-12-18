# Scene spec reference

A scene is one JSON file: a comic (one or more panels), a single illustration, a diagram or a
chart. The renderer draws every stroke with the same wobble, so all of them share one
hand-drawn look. Coordinates are pixels; x grows to the right and y grows downward. Each
panel has its own coordinate system with (0, 0) at its top-left corner.

Working examples are in `../examples/`: a single panel (`single-panel.json`), a three-panel
strip (`strip.json`), a flowchart (`flowchart.json`), charts (`charts.json`), a cast file
(`.sketch-comics/cast.json`, which the examples use) and a long-form story (`story.md`).

## Top level

| Key | Type | Default | Meaning |
|---|---|---|---|
| `panels` | array | required | One object per panel, in reading order |
| `title` | string | none | Drawn centred above the panels |
| `caption` | string | none | Drawn centred below the panels |
| `altText` | string | `title`, else "Hand-drawn comic" (in stories: the sketch name) | Accessible description, stored as the SVG `<title>` and used as the image alt text in stories |
| `seed` | integer | 1 | Change it to redraw the same scene with different wobbles |
| `fontSize` | number | 15 | Lettering size for dialogue and labels |
| `lineWidth` | number | 2 | Stroke width |
| `border` | boolean | true | Panel borders (a panel can override) |
| `background` | colour or `"none"` | `"#fff"` | `"none"` gives a transparent background |
| `cast` | path | auto | Cast file, relative to the scene file (see "Cast" below); ignored inside stories |
| `layout` | object | see below | Panel sizes and arrangement |
| `name` | string | `sketch-NN` | File name for this sketch inside a long-form story |

`layout`: `panelWidth` (300, or 420 for a single panel), `panelHeight` (300), `columns`
(number of panels up to 4, otherwise 3), `gap` (14) and `margin` (10).

## Panel

| Key | Type | Default | Meaning |
|---|---|---|---|
| `elements` | array | `[]` | Drawn in the order given |
| `width`, `height` | number | from `layout` | This panel's size |
| `narration` | string | none | Narration box across the top of the panel |
| `ground` | boolean | false | Draws a ground line at `groundY` |
| `groundY` | number | `height - 22` | Where figures and props stand when they have no `y` |
| `border` | boolean | scene `border` | Set false for illustrations, diagrams and charts |

## Elements

Every element has a `type`. Colours are any CSS colour; the default is black. Shapes take
`color` (stroke), `fill`, `fillStyle` (`solid` default, or `hachure` / `cross-hatch` /
`zigzag` / `dots` for sketched shading), `width` (stroke width) and `dashed`.

### `figure`: a stick figure

| Key | Values | Default |
|---|---|---|
| `x` | number (required) | |
| `y` | feet position | `groundY` |
| `id` | name used by `say`, `arrow` and `label`; unique within the panel (give each figure its own `id` when one character appears twice) | `who` |
| `who` | id of a character in the cast file | none |
| `pose` | `stand`, `walk`, `run`, `wave`, `point`, `cheer`, `shrug`, `think`, `facepalm`, `hold`, `present`, `sit`, `type`, `sit_think`, `sit_floor`, `jump`, `slump`, or a custom pose object | `stand` |
| `facing` | `right`, `left` | `right` |
| `scale` | number (0.7 reads as a child) | 1 |
| `hair` | `none`, `short`, `long`, `ponytail`, `bun`, `spiky`, `curly` | `none` |
| `hat` | `none`, `cap`, `beanie`, `hardhat`, `party`, `tophat`, `crown` | `none` |
| `glasses` | `none`, `round`, `square` | `none` |
| `beard`, `tie`, `skirt` | boolean | false |
| `holding` | `none`, `mug`, `phone`, `laptop`, `book`, `sign`, `balloon`, `pointer`, `paper`, `sword`, `flower` | `none` |
| `signText` | text on a held sign | none |
| `height` | multiplies `scale` (as in the cast) | 1 |
| `label` | small caption under the feet | none |
| `hairColor`, `hatColor`, `tieColor`, `skirtColor`, `itemColor`, `headFill`, `color` | colours | |

Element values override the cast entry. A figure is about 98 px tall at scale 1 (head
radius 11). Feet stand on `y`. The seated poses `sit`, `type` and `sit_think` put the hips
about 21 px above `y`, on a `chair` (seat 19 px) placed at the same `x`; `sit_floor` puts
them about 7 px above `y`.

Custom pose: `{"lean": 10, "arms": {"front": [45, 95], "back": [-22, -14]}, "legs": {"front": [13, 13], "back": [-13, -13]}, "lift": 0}`.
Each pair is [upper, lower] in degrees from straight down; positive swings toward the
direction the figure faces. `lift` raises the figure off the ground (in pixels at scale 1).

### `say`: dialogue

| Key | Meaning |
|---|---|
| `text` | required; `\n` forces a line break |
| `by` | id of a figure in the same panel; draws a short tail to its head |
| `from` | instead of `by`: `left`, `right` or `top` (speaker outside the panel), or `[x, y]` |
| `x`, `y` | fixed centre x and/or top y; each one omitted is placed by the layout |
| `width` | wrap width (default: 62 % of the panel, between 90 and 230 px) |
| `size`, `color` | lettering size and colour |
| `tail` | false for no tail |

Automatic placement stacks dialogue in the order the `say` elements appear (earlier is
higher, as it is read first) and as close above each speaker as the lines below allow.
Text is drawn without balloons, with a short line to the speaker.

### `text`, `label`

`text`: `text`, `x`, `y` (top of the text block), `size`, `anchor` (`start`, `middle`,
`end`), `wrap` (wrap width), `valign` (`top` or `middle`), `rotate` (degrees), `color`.

`label`: text centred at (`x`, `y`) with a curved pointer line to `to`, which is `[x, y]` or
the id of a figure (anywhere in the panel) or of a box, prop or chart defined earlier in
the panel. Also takes `size`, `wrap` and `color`.

### `prop`: scenery and objects

`kind`, `x` (centre), `y` (floor or surface; default `groundY`), `scale`, `facing`, `id`,
`text` (only `sign`, `whiteboard` and `monitor`) with its `size`, `color`, `fill`.

| Kind | Notes |
|---|---|
| `desk`, `table` | 90 × 38; the surface is 38 px above `y` |
| `chair` | seat 19 px above `y`; its back is behind a figure facing the same way |
| `laptop`, `monitor`, `mug` | put on a desk: `y` = desk `y` − 38 |
| `door`, `window`, `house`, `bed`, `crate`, `ladder`, `podium` | |
| `tree`, `bush`, `plant`, `cloud`, `sun` | `cloud` and `sun` take any `y` to float in the sky |
| `sign`, `whiteboard` | `text` is wrapped onto the board |
| `server`, `car`, `lamp` | |

### Free drawing: `line`, `path`, `circle`, `ellipse`, `rect`, `polygon`

For anything the figure and prop vocabulary lacks: a shaped object, a gesture mark,
motion lines or a map. Every shape gets the same wobble as the rest of the drawing.

| Type | Keys |
|---|---|
| `line` | `points` (≥ 2 pairs), `arrow` (`start`, `end`, `both`), `smooth` (curve through the points) |
| `path` | `d`: any SVG path data, absolute or relative, curves and arcs included |
| `circle` | `cx`, `cy`, `r` |
| `ellipse` | `cx`, `cy`, `rx`, `ry` |
| `rect` | `x`, `y`, `w`, `h` |
| `polygon` | `points` (≥ 3 pairs) |

### Diagrams: `box`, `arrow`

`box`: `x`, `y` (centre), `text`, `shape` (`rect`, `round`, `ellipse`, `diamond`, `none`),
`id`, optional `w`/`h` (otherwise sized to the text), `size`, `textColor`, plus the shape
styles. `arrow`: `from` and `to` (the id of a figure anywhere in the panel, the id of a
box, prop or chart defined earlier in the panel, or `[x, y]`), `bend` (pixels of sideways
curve; sign picks the side), `head` (`end`, `start`, `both`, `none`), `label` (drawn at
0.85 × `size`), `labelDx` (default 0), `labelDy` (default −12), `dashed`, `color`,
`width`. Arrows stop at the edge of the shape they point at.

### `chart`

`kind` (`line` default, `scatter`, `bar`), `x`, `y` (default 0), `width`, `height` (the
whole chart including labels), `id`, `title`, `xLabel`, `yLabel`, `xRange`, `yRange`
(`[min, max]`; default: fitted to the data, and for bars always including 0), `xTicks`,
`yTicks` (values, or `[value, "label"]` pairs; default: no ticks, as in hand-drawn charts),
`arrows` (arrowheads on the axes), `legend` (true/false; line and scatter only), `color`,
`fontSize`.

- `line`, `scatter`: `series`: `[{"points": [[x, y], [x, y]], "label", "color", "dashed", "smooth", "radius", "width"}]`, one `[x, y]` pair per data point.
  Lines with more than 8 points are drawn smooth unless `"smooth": false`; a single point
  is drawn as a dot.
- `bar`: `bars`: `[{"label", "value", "color"}]`, plus `barWidth` (0-1 of the slot, default 0.6) and
  `barFill`/`fillStyle` for uncoloured bars. Annotations address bars by index (`[0, value]`).
- `annotations`: `[{"at": [x, y], "text", "dx", "dy", "size", "color"}]`: text offset by (`dx`, `dy`) px from the
  data point (default 40, −40) with a pointer line to it. This is the signature move of
  hand-drawn charts: label the interesting point instead of adding a legend.

## Cast

A cast file keeps characters looking the same across comics:

```json
{ "characters": {
  "ada": { "name": "Ada", "hair": "long", "glasses": "round", "notes": "lead engineer, dry humour" },
  "ben": { "name": "Ben", "hat": "cap", "height": 0.95, "notes": "intern, eager" }
} }
```

Fields: `name`, `notes` (personality, for writing), `hair`, `hairColor`, `hat`, `hatColor`,
`glasses`, `beard`, `tie`, `tieColor`, `skirt`, `skirtColor`, `height` (0.4-1.6, multiplies
`scale`), `color`, `holding`, `headFill`, `itemColor`, and `line` (the character's look in
single-line animations; see the line-stories skill). Use the character with
`{"type": "figure", "who": "ada", "x": 100}`.

The renderer uses, in this order: `--cast <file>`, the scene's `cast` key, or the first
`.sketch-comics/cast.json` found walking up from the scene file's folder (for `story`:
`--cast` or the project cast file). Character ids and names that match the best-known
recurring characters of an existing webcomic are rejected; a few common first names that
are also such characters' names produce a warning.

## Long-form stories

A story is a Markdown file. Each fenced block with the info string `sketch` holds a scene
(or `{"src": "path/to/scene.json"}`, relative to the story file, with any other top-level
keys overriding the file's). Give each block a unique `name` so its SVG file gets a stable
name. `story` writes, into the output folder (default `<story>-out/` next to the story; it
refuses the story's own folder, where it would overwrite the story):

- `<story>.md`: the text with each block replaced by `![altText](images/<name>.svg)`;
- `images/<name>.svg`: one standalone SVG per sketch;
- `<story>.html`: one self-contained page with every sketch inline and the font embedded once;
- `<story>.pdf` with `--pdf`.

## Warnings

`render`, `check` and `story` print warnings for: dialogue running outside its panel or
overlapping a figure or other text, dialogue placed below its speaker's head, a dialogue
tail crossing other dialogue, boxes overlapping, characters the font cannot draw, and
cast names that are also an existing comic character's name. Layout warnings name the
panel and the text they concern.

Errors (exit status 1) name the panel, the element and the problem, for example an
unknown pose, a missing key, two figures with the same id, or a value of the wrong type
(every size and position must be a number).
