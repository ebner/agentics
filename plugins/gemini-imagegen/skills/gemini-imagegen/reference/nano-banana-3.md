# Nano Banana 3 features

Read this file when a request needs one of the Nano Banana 3-only features listed
below. Every feature here requires `gemini-nano-banana-3` (the default model); the
scripts refuse these options for any other model before making a request.

| Need | Command |
|------|---------|
| Transparent PNG with real alpha | `generate_image.py` / `edit_image.py` / `compose_images.py` with `--format png --transparent` |
| Output larger than 4K | any raster script with `--size 8K` |
| Very wide or tall images | `--aspect 1:4`, `4:1`, `1:8` or `8:1` (also on `gemini-nano-banana-2.1` and `gemini-3.1-flash-image`) |
| Change only a marked region of a photo | `edit_image.py --mask mask.png` |
| Enlarge existing images without re-generating them | `nano_banana_3.py upscale` |
| An editable vector version of a poster or illustration | `nano_banana_3.py svg-layers` |
| Split an image into background and foreground layers | `nano_banana_3.py decompose` |
| Cut objects out onto transparent backgrounds | `nano_banana_3.py segment` |
| Depth map, surface normals, or per-object segmentation colors | `nano_banana_3.py perceive` |
| Faster or more careful generation | `--thinking minimal`, `medium` (default) or `high` |

Every command writes a `.prompt` sidecar named after its output path, and
`regenerate.py` replays it (`--filter nano-banana-3` selects only these). A
command refuses to run, before any API call, when an output or its sidecar would
overwrite an input image or that input's `.prompt` (for example
`upscale hero.png -o hero.png`); choose a different output name.

## Transparency (native alpha)

On Nano Banana 3, `--transparent` sends `imageConfig.background = TRANSPARENT`
and saves the returned RGBA PNG as is; the white-key conversion
(`--tolerance`, `--edge-tolerance`) applies only to the other models. Without
`--transparent` the scripts send `OPAQUE`, so a JPG never receives an alpha
channel. Editing an RGBA PNG with `--transparent` keeps its alpha; without it
the asset is placed on an opaque background.

Prompting rules for native alpha (they replace the "white background" advice
that applies to the other models):

- Describe only the subject, or write "isolated on a transparent background".
- Do not write "white background", "black background", "solid background" or
  "checkerboard": they leave fringes or get painted into the pixels.
- For glass, smoke and soft shadows, state the alpha behavior: "a crystal
  goblet, semi-transparent in the alpha channel".
- When trimming or slicing, treat pixels with alpha below 16 as empty; the
  model can leave trace pixels with alpha 1 to 5.

## Hard-mask editing

```bash
bash "$RUN_SH" edit_image.py desk.png "Replace the mug inside the masked area with a matte terracotta mug" \
    desk_new.png --format png --mask mug_mask.png
```

- The mask is a PNG with exactly the base image's (EXIF-oriented) width and
  height. White pixels (> 127) may change; black pixels (<= 127) are preserved.
  At least one pixel must be white.
- The base image must be at least 512x512 and at most the 2K tier, with an
  aspect ratio no wider than 8:1.
- The script checks the PNG format and the size match before calling the API;
  the sidecar records `mask_image`, and regeneration reuses it.

## upscale

```bash
bash "$RUN_SH" nano_banana_3.py upscale photo.jpg -o photo_4k.png --size 4K
bash "$RUN_SH" nano_banana_3.py upscale a.png b.png c.png -o set.png --size 2K   # set_1.png, set_2.png, set_3.png
```

- 1 to 14 images per call, image-only (no prompt); composition and aspect
  ratio are preserved, one output per input in input order.
- `--size` is `2K` (default), `4K` or `8K`. 8K needs a 2K-tier input (long
  side at least 4,096 px, or more than 2,048 patches of 32x32 px, e.g.
  2048x2048); the script refuses smaller inputs. To reach 8K from 1K, upscale
  to 2K first, then upscale that output to 8K.
- `--format` (default `png`) sets the output encoding; an `-o` extension that
  contradicts it (`-o x.jpg` with `--format png`) is refused.
- Billing follows the actual output tier, capped at the requested one: a
  512x512 input upscaled with `--size 4K` returns 2048x2048 and bills as 2K.

## svg-layers

```bash
bash "$RUN_SH" nano_banana_3.py svg-layers \
    "Mid-century modern jazz festival poster, geometric saxophone, title 'PARIS JAZZ'" poster.svg --aspect 3:4
```

Writes `poster.svg` (self-contained, with `<g>` groups and editable `<text>`)
and `poster_preview.png`. Use it for illustrative posters, flyers and
logos whose text or groups must stay editable; for a small hand-tuned icon or an
animated SVG, use `generate_svg.py` (text model) instead. The SVG can embed raster
fragments, so files of several MB are normal. Single-turn only; no grounding.

## decompose

```bash
bash "$RUN_SH" nano_banana_3.py decompose poster.png poster_layers.png \
    --element "the torii gate" --element "the cat and lantern" --element "the 'KYOTO' title lettering"
```

- Name 2 to 5 foreground elements; the result is 3 to 6 full-canvas PNGs:
  `poster_layers_layer0.png` is the inpainted background (opaque), and each
  following layer holds one element on transparency at its original position.
- The script matches the input's aspect ratio and defaults to
  `--thinking high` (lower it to `medium` for simple 3-layer studio scenes).
- Layer 0 is regenerated across the whole frame, so untouched background
  pixels can shift slightly. Layers are raster; for editable text use
  `svg-layers`.
- `--prompt` replaces the generated instruction when the element list is not
  enough.

## segment

```bash
bash "$RUN_SH" nano_banana_3.py segment kitchen.jpg machine.png --object "red espresso machine"
bash "$RUN_SH" nano_banana_3.py segment room.jpg items.png --object "armchair" --object "floor lamp"   # items_1.png, items_2.png
bash "$RUN_SH" nano_banana_3.py segment shelf.png bottle.png --object "bottle" --marked shelf_marked.png
```

- Each cutout is an RGBA PNG; by default the object keeps its canvas position
  and scale (for re-compositing). `--centered` centers it with even margins
  (catalog images, stickers, icons).
- With several look-alike objects, draw a red box, circle or arrow on a copy
  of the image and pass it with `--marked`, together with exactly one
  `--object`. The clean original stays the first input, so no red bleeds in.
- Two or more objects default to `--thinking high`.

## perceive

```bash
bash "$RUN_SH" nano_banana_3.py perceive room.png room_depth.png --map depth
bash "$RUN_SH" nano_banana_3.py perceive room.png room_depth_glass.png --map depth --glass surface
bash "$RUN_SH" nano_banana_3.py perceive portrait.png normals.png --map normals --target "the person"
bash "$RUN_SH" nano_banana_3.py perceive corn.png kernels.png --map instances --target "corn kernel"
```

| `--map` | Output encoding |
|---------|-----------------|
| `instances` | each `--target` instance in a distinct flat color, everything else black (`--target` required) |
| `depth` | metric depth as a rainbow gradient: black 0 m, red 0.8 m, yellow 1.83 m, green 3.23 m, cyan 5.28 m, blue 8.71 m, magenta 16.5 m, pale pink 50 m, white at infinity; `--glass through` (default) measures what is behind glass, `--glass surface` the glass itself |
| `normals` | camera-space normals: R = (1 - nx)/2*255, G = (1 + ny)/2*255, B = (1 + nz)/2*255 (+x right, +y up, +z toward the viewer) |

`--steer` appends an instruction (for example "Ignore the paper creases") and
`--prompt` replaces the template. Defaults to `--thinking high`. The
`generateContent` API has no output-MIME setting, so a map can arrive
JPEG-compressed; the script always saves PNG. Google's cookbook has decoders
that turn these maps into masks, meters and unit normals.

## Thinking levels

| Model | `--thinking` values | Default |
|-------|--------------------|---------|
| `gemini-nano-banana-3`, `gemini-nano-banana-2.1` | `minimal`, `medium`, `high` | `medium` |
| `gemini-3.1-flash-image` | `minimal`, `high` | `minimal` |
| `gemini-3-pro-image` and the remaining legacy IDs | not configurable | |

`high` helps dense layouts, multi-object segmentation and complex layer splits;
`minimal` is fastest. Upscaling ignores thinking.

## Cost and time

Nano Banana 3 is paid-tier only (no free tier). Standard prices per image:
1K $0.034, 2K $0.050, 4K $0.113, 8K $0.340 (Batch API: half). Layer splits,
multi-object segmentation, perception maps and layered SVG take 30 seconds to
several minutes; the scripts set no client timeout, so let them finish.
