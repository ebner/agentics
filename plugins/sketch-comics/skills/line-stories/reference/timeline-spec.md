# Timeline reference

A timeline is one JSON file describing a single-line animation: one or more scenes, each
with a ground line, original line characters ("actors") and a list of actions. Everything
is drawn with one line colour and width on a solid background. Coordinates are pixels in a
frame of `size` (default 640 × 360); x grows to the right, y grows downward.

Working examples are in `../examples/`: a short gag (`gap-gag.json`), a two-scene episode
(`episode.json`) and a cast file with line looks (`.sketch-comics/cast.json`).

## Top level

| Key | Type | Default | Meaning |
|---|---|---|---|
| `scenes` | array | required | Played one after another |
| `size` | `[w, h]` | `[640, 360]` | Frame size in whole pixels, 64 × 64 to 3840 × 2160 |
| `fps` | number | 24 | Frames per second (1-60), for the SVG and the video |
| `background` | colour | `"#2f6fb0"` | Default scene background |
| `lineColor` | colour | `"#ffffff"` | The line |
| `lineWidth` | number | 5 | The line's width |
| `ground` | number | 75 % of the height | Default y of the ground line |
| `title` | string | none | Storyboard heading (written in the single-stroke font) |
| `altText` | string | title | Accessible description (SVG `<title>`) |
| `seed` | number | 1 | Varies the scribble speech |
| `cast` | path | auto | Cast file, relative to the timeline file |

Colours are CSS colours: `#rgb`, `#rrggbb`, a colour name, `rgb()` or `hsl()`.

## Scene

| Key | Type | Default | Meaning |
|---|---|---|---|
| `actors` | object | `{}` | `{"<id>": {actor}}` |
| `actions` | array | `[]` | What happens, in order |
| `background` | colour | top-level | This scene's background |
| `ground` | number | top-level | This scene's ground y |
| `duration` | number | from the actions | Minimum scene length in seconds, before `hold` |
| `hold` | number | 0.6 | Seconds added after the last action (or after `duration`) |

A timeline may be at most 600 seconds long.

The ground line runs across the whole frame and is visible from the start, unless the
scene has a `draw-line` action, which draws it on.

## Actor

| Key | Values | Default |
|---|---|---|
| `x` | number (required): feet position | |
| `who` | id of a character in the cast file; its `line` look is used (a character without one gets the default look) | |
| `body` | `normal`, `tall`, `short`, `round` | `normal` |
| `hair` | `none`, `tuft`, `curl`, `bun`, `spikes`, `long` | `tuft` if `hair`, `hat` and `nose` are all unset, else `none` |
| `hat` | `none`, `cap`, `top`, `beanie`, `bow` | `none` |
| `nose` | `none`, `button` | `none` |
| `arms` | an arm pose (see `pose`) | `down` |
| `facing` | `right`, `left` | `right` |
| `scale` | number | 1: about 150 px to the head top for `normal` (`tall` 170, `short` 120, `round` 140) |
| `risen` | true / false | false if the scene has a `rise` for this actor, else true |

Characters always stand on the ground line, or on the surface of a walkable object
(`hill`, `stairs`, `steps`, `ramp`, `pit`, `bridge`, `line`).

## Actions

Each action has `"do"` and starts when every earlier action in the scene has finished.
Shared keys:

| Key | Meaning |
|---|---|
| `dur` | Seconds (defaults below) |
| `with: "previous"` | Start together with the action listed just before it |
| `at` | Start this many seconds after the scene starts. The next action without `at` or `with` still waits for every earlier action, including this one |
| `hand: true` | A line-drawn hand enters 0.45 s before, does the action with its pencil, and leaves 0.45 s after (`draw-line`, `draw`, `write`, `erase`, `close`). A scene whose first hand action starts earlier than 0.45 s is shifted later to make room. One hand is shown at a time: the hand of the action in progress wins |
| `caption` | Storyboard caption for the moment this action ends |
| `storyboard: true` | Put this moment in the storyboard (if any action has it, only those are used) |

| `id` | Name for a gap, object or text, used by `close`, `unmorph` and `erase` |

Times must not be negative (`dur`, `at`, and a scene's `hold` and `duration`), and `speed`
must be greater than 0. `close` takes the id of a `gap` or `end`, `unmorph` the id of a
`morph`, and `erase` the id of a `draw` or `write`; each must come earlier in the scene.

The storyboard shows at most 8 moments. Without `storyboard: true`, it uses the end of
every action that is not `with: "previous"`, `wait` or `background`; when there are more
than 8, captioned moments are kept first and the rest are filled evenly.

| `do` | Keys | Default `dur` | Effect |
|---|---|---|---|
| `draw-line` | | 1.2 | The ground line draws on from the left |
| `rise` / `sink` | `actor` | 1 | The actor grows out of the line / sinks back into it |
| `walk` / `run` | `actor`, `to` (x), `speed` | distance at 80 / 190 px/s | Moves along the ground and over walkable objects; turns to face the direction |
| `turn` | `actor`, `facing` (optional) | 0.3 | Turns round, or to the given side |
| `jump` | `actor`, `to` (x, optional), `height` (70) | 0.9 | Crouch, arc, land |
| `fall` | `actor` | 1.2 | Drops out of the frame, through a gap |
| `climb` | `actor`, `height` (100) | 1.5 | Rises (or descends) to `height` px above the ground; put a `ladder` at the same x |
| `pose` | `actor`, `arms`, `lean` (deg), `look` (deg, + is up) | 0.4 | Arms: `down`, `wave`, `point`, `reach`, `hold`, `think`, `hips`, `cheer`, `shrug` |
| `say` | `actor`, `words` (3, at most 12), `keep` | 2.4 | A speech bubble with unreadable scribble; `keep: true` leaves it up |
| `emote` | `actor`, `symbol` (`?`), `keep` | 1.5 | A symbol written above the head, for example `?`, `!`, `?!`; `keep: true` leaves it up |
| `gap` | `from`, `to` | 0.6 | The line breaks open between two x positions |
| `end` | `x` | 0.8 | The ground line ends at x: it retracts from the right edge to x (actors and objects stay) |
| `close` | `id` | 0.6 | Closes a `gap` or `end` |
| `morph` | `object`, `x`, `w`, `h`, `flip` | 1 | The ground line bends up into a ground object |
| `unmorph` | `id` | 0.8 | A morphed object flattens back into the line |
| `draw` | `object`, `x`, `y` (height above ground, 0), `w`, `h`, `flip` | 1.8 | Draws any object stroke by stroke |
| `erase` | `id` | 1 | Removes a drawn object or text, in reverse |
| `write` | `text` (at most 200 characters), `x`, `y` (baseline), `size` (40), `anchor` (`start`, `middle`, `end`; default `middle`) | 0.6 s + 0.09 s per character | Writes text in the single-stroke font; `\n` starts a new line |
| `wait` | | 1 | Nothing happens (timing) |
| `background` | `color` | 0 | Switches the background colour |

Objects: ground objects that the line can `morph` into, or that can be `draw`n:
`hill`, `stairs` (up to a ledge), `steps` (up, a landing, down), `ramp`, `wall`, `pit`,
`bridge`, `door`, `ladder`, `tree`, `house`, `flower`. Free objects, `draw` only: `cloud`, `sun`, `heart`, `balloon`, `star`,
`umbrella`, `line` (a straight walkable stroke, for example a new piece of ground).
Default sizes in px (w × h): hill 160 × 50, stairs 120 × 60, steps 200 × 60, ramp 140 × 50, wall 24 × 90,
pit 90 × 40, bridge 140 × 24, door 50 × 100, ladder 36 × 140, tree 70 × 130, house
120 × 110, flower 30 × 70, cloud 120 × 50, sun 70 × 70, heart 50 × 46, balloon 40 × 110,
star 50 × 50, umbrella 80 × 90, line 100 × 0. `x` is the centre; objects stand on the
ground unless `y` lifts them.

Walkable objects carry actors: `hill`, `stairs`, `steps`, `ramp`, `pit`, `bridge` and `line`, when
they stand on the ground (no `y`), are finished and not erased. A drawn `bridge` or `line`
over a gap carries a walking actor across it. `flip` mirrors an object, its walking surface
included (stairs going down, a ramp sloping the other way).

## Cast

A cast entry can carry a `line` look next to its comic look, so one character works in
both skills:

```json
{ "characters": {
  "pip": { "name": "Pip", "hair": "short", "line": { "body": "normal", "hair": "tuft", "nose": "button" } }
} }
```

Use it with `"actors": {"p": {"who": "pip", "x": 100}}`. A cast `height` becomes the
actor's `scale`. The line look has its own vocabulary, different from the comic look's:
for example `spikes` and `curl` here, `spiky` and `curly` in comics; `top` here, `tophat`
in comics. The cast file is found as for comics: `--cast`, the timeline's `cast` key, or
`.sketch-comics/cast.json` above the timeline file.

## Outputs

`animate` writes the animated SVG (one path whose shape changes every frame; it plays in
browsers and loops unless `--no-loop`) and, on request, the storyboard (`--storyboard`:
SVG plus PNG), an MP4 (`--mp4`) and a GIF (`--gif`, 12 fps, at most 640 px wide). MP4 and
GIF are made by stepping the SVG in Chromium and need ffmpeg; without it the command
reports `exportError` and the SVG and storyboard are still written.

## Warnings

`animate` and `animate-check` warn about: an actor left standing where the line is open
(not falling, not carried by a walkable object), an actor outside the frame, characters
the single-stroke font cannot draw (in the title, written text, emote symbols and
captions), cast names that are also an existing character's name, and an animated SVG
over 3 MB, and "la linea" in text (also the series' title). Errors (exit status 1) name the
scene, the action and the problem, including the series character's or its creator's name
in a title, caption or written text.
