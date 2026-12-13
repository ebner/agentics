#!/usr/bin/env python3
"""
Nano Banana 3 (gemini-nano-banana-3) tasks that return something other than one image.

Subcommands:
    upscale      Upscale 1-14 images to 2K, 4K or 8K, keeping composition and aspect ratio
    svg-layers   Generate an editable layered SVG plus a flattened PNG preview
    decompose    Split an image into 3-6 full-canvas PNG layers (layer 0 = inpainted background)
    segment      Cut one or more objects out onto transparent RGBA PNGs
    perceive     Produce a pixel-aligned instance-segmentation, metric-depth or surface-normal map

Usage:
    python nano_banana_3.py upscale photo.jpg -o photo_4k.png --size 4K
    python nano_banana_3.py svg-layers "Jazz festival poster, title 'PARIS JAZZ'" poster.svg --aspect 3:4
    python nano_banana_3.py decompose poster.png poster_layers.png --element "the torii gate" \\
        --element "the cat and lantern" --element "the 'KYOTO' title lettering"
    python nano_banana_3.py segment kitchen.jpg machine.png --object "red espresso machine"
    python nano_banana_3.py segment shelf.png bottle.png --object "bottle" --marked shelf_marked.png
    python nano_banana_3.py perceive room.png room_depth.png --map depth

Output naming:
    upscale      one input -> OUTPUT; several -> OUTPUT_1, OUTPUT_2, ... in input order
    svg-layers   OUTPUT (.svg) and OUTPUT_preview.png
    decompose    OUTPUT_layer0.png (background), OUTPUT_layer1.png, ...
    segment      one object -> OUTPUT; several -> OUTPUT_1, OUTPUT_2, ... in --object order
    perceive     OUTPUT
Every run writes one OUTPUT.prompt sidecar that regenerate.py can replay.

Environment:
    GEMINI_API_KEY - Required API key
"""

import argparse
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

import yaml
from PIL import Image, ImageOps
from google import genai

from models import (
    inline_image,
    sidecar_relative,
    API_VERSION,
    ASPECT_RATIO_CHOICES,
    NANO_BANANA_3,
    THINKING_LEVEL_CHOICES,
    build_generate_config,
    extract_outputs,
    image_part,
    nearest_aspect_ratio,
    require_nano_banana_3,
    to_pil,
)

TASK_TYPES = ("upscale", "layered_svg", "layers", "segmentation", "perception")
UPSCALE_SIZES = ["2K", "4K", "8K"]
TASK_SIZES = ["1K", "2K", "4K", "8K"]
PERCEPTION_MAPS = ["instances", "depth", "normals"]

# Prompt templates follow Google's Nano Banana 3 image-generation guide.
DEPTH_PROMPT = (
    "Produce a metric depth map of this image using a continuous rainbow "
    "gradient: black at 0m, dark red at 0.38m, red at 0.80m, orange at 1.28m, "
    "yellow at 1.83m, yellow-green at 2.47m, green at 3.23m, aquamarine at "
    "4.14m, cyan at 5.28m, sky blue at 6.73m, blue at 8.71m, violet at 11.6m, "
    "magenta at 16.5m, pink at 27.4m, pale pink at 50m, and white at infinity. "
    "Blend depth smoothly without original colors, textures, or shadows."
)
DEPTH_GLASS = {
    "through": (
        "For transparent surfaces like glass, ignore them and predict the depth "
        "of the scene behind them."
    ),
    "surface": (
        "For transparent surfaces like glass, treat the glass as opaque and predict "
        "the depth of the glass surface itself, ignoring what is behind it."
    ),
}
NORMALS_PROMPT = (
    "Generate a camera-space 3D surface normal map aligned 1:1 with every "
    "pixel of this image (+x right, +y up, +z toward viewer; "
    "R = (1 - nx)/2 * 255, G = (1 + ny)/2 * 255, B = (1 + nz)/2 * 255): "
    "camera-facing (+Z) is light blue (128, 128, 255), left-facing (-X) is "
    "pinkish red (255, 128, 128), right-facing (+X) is teal (0, 128, 128), "
    "upward-facing (+Y) is light green (128, 255, 128), downward-facing (-Y) "
    "is purple (128, 0, 128), tilted up+camera is pale cyan (128, 218, 218), "
    "tilted left+camera is orchid pink (218, 128, 218), and tilted "
    "right+camera is medium blue (37, 128, 218), blending smoothly across "
    "curves while stripping away all lighting, shadows, and textures."
)


# ---------------------------------------------------------------------------
# Prompt builders (pure)
# ---------------------------------------------------------------------------

def _enumerate(items: list[str]) -> str:
    """Render items as '(1) a, (2) b, and (3) c' ('(1) a and (2) b' for two)."""
    numbered = [f"({i}) {item}" for i, item in enumerate(items, 1)]
    if len(numbered) == 1:
        return numbered[0]
    if len(numbered) == 2:
        return f"{numbered[0]} and {numbered[1]}"
    return ", ".join(numbered[:-1]) + f", and {numbered[-1]}"


def decompose_prompt(elements: list[str]) -> str:
    """Prompt for layer decomposition: background plus 2-5 named foreground elements."""
    if not 2 <= len(elements) <= 5:
        raise ValueError("Layer decomposition takes 2 to 5 --element values (3 to 6 layers)")
    layers = ["the clean, fully inpainted background with all foreground subjects and text removed"]
    layers += [
        f"{element} isolated at its exact original position and size on a transparent background"
        for element in elements
    ]
    return (
        f"Decompose this image into {len(layers)} separate full-canvas registered layers, "
        "keeping every element at its EXACT original pixel coordinates and scale "
        "(do not re-center, enlarge, or crop any layer): "
        f"{_enumerate(layers)}."
    )


def segment_prompt(objects: list[str], centered: bool = False, marked: bool = False) -> str:
    """Prompt for object segmentation onto transparent backgrounds."""
    if not objects:
        raise ValueError("Segmentation needs at least one --object")
    if marked and len(objects) != 1:
        raise ValueError("--marked selects one object; pass exactly one --object with it")
    placement = (
        "Center the isolated object on the canvas with even transparent margins "
        "and preserve all fine details."
        if centered
        else "Keep the object at its original canvas position, scale, lighting, and edge detail."
    )
    if marked:
        return (
            "Image 1 is the clean original photo. Image 2 has red markup (a box, circle, "
            f"or arrow) around one specific {objects[0]}. Extract ONLY the {objects[0]} "
            "indicated by the red markup from Image 1 onto a transparent background. "
            f"{placement} Do not include the red markup or any neighboring objects."
        )
    if len(objects) == 1:
        return (
            f"Segment and extract only the {objects[0]} onto a transparent background. "
            f"{placement} Remove all other objects, their shadows, and the background."
        )
    each = (
        "Center each object on its own canvas with even transparent margins."
        if centered
        else "Keep each object at its original position and scale on a transparent background."
    )
    return (
        f"Extract {len(objects)} separate full-canvas transparent cutouts from this image, "
        f"returning one image per object in order: {_enumerate(objects)}. {each}"
    )


def perception_prompt(
    map_type: str,
    target: str | None = None,
    glass: str = "through",
    steer: str | None = None,
) -> str:
    """Prompt for a dense perception map (instances, depth, or normals)."""
    if map_type == "instances":
        if not target:
            raise ValueError("--map instances needs --target (the objects to segment)")
        prompt = (
            f"Segment each {target} in a distinct solid color, the other pixels will be "
            "solid black. No gradients, no borders, just solid colors."
        )
    elif map_type == "depth":
        prompt = f"{DEPTH_PROMPT} {DEPTH_GLASS[glass]}"
        if target:
            prompt += f" Predict the depth of {target}."
    elif map_type == "normals":
        prompt = NORMALS_PROMPT
        if target:
            prompt += f" Predict the 3D surface normals of {target}."
    else:
        raise ValueError(f"Unknown map type: {map_type}")
    if steer:
        prompt += f" {steer.strip()}"
    return prompt


# ---------------------------------------------------------------------------
# Output naming, sidecars and validation (pure)
# ---------------------------------------------------------------------------

def numbered_paths(output_path: str, count: int, start: int = 1, prefix: str = "") -> list[Path]:
    """OUTPUT for a single result (start=1, no prefix); otherwise OUTPUT_<prefix><n>."""
    path = Path(output_path)
    if count == 1 and start == 1 and not prefix:
        return [path]
    return [path.with_name(f"{path.stem}_{prefix}{n}{path.suffix}") for n in range(start, start + count)]


# Sidecar fields that hold input image paths; written relative to the sidecar,
# which is how regenerate.py resolves them
_PATH_FIELDS = ("input_image", "marked_image", "input_images")


def write_task_sidecar(output_path: str, fields: dict, prompt: str | None) -> str:
    """Write OUTPUT.prompt for a Nano Banana 3 task; None-valued fields are omitted."""
    prompt_path = Path(output_path).with_suffix(".prompt")
    data = {k: v for k, v in fields.items() if v is not None}
    for key in _PATH_FIELDS:
        if isinstance(data.get(key), str):
            data[key] = sidecar_relative(data[key], prompt_path)
        elif isinstance(data.get(key), list):
            data[key] = [sidecar_relative(item, prompt_path) for item in data[key]]
    data["date"] = datetime.now(timezone.utc).isoformat()
    data["version"] = "1.0"
    if prompt:
        data["final_prompt"] = prompt
    body = yaml.safe_dump(data, sort_keys=False, allow_unicode=True, width=1000)
    prompt_path.write_text(f"---\n{body}---\n")
    return str(prompt_path)


def check_no_clobber(inputs: list[str], paths: list) -> None:
    """Raise ValueError when any path would overwrite an input image or an input's .prompt."""
    protected = set()
    for item in inputs:
        resolved = Path(item).resolve()
        protected |= {resolved, resolved.with_suffix(".prompt")}
    for path in paths:
        if Path(path).resolve() in protected:
            raise ValueError(
                f"{path} would overwrite an input image or its .prompt sidecar; "
                "choose a different output path"
            )


def _guard(inputs: list[str], output_path: str) -> None:
    """Check the output path and its sidecar before any API call."""
    check_no_clobber(inputs, [output_path, Path(output_path).with_suffix(".prompt")])


def check_upscale_input(path: str, image_size: str) -> None:
    """Raise ValueError when an input cannot be upscaled to image_size.

    8K needs a 2K-tier input: more than 2,048 patches of 32x32 px, or a long
    side of at least 4,096 px. Upscale to 2K first, then to 8K.
    """
    if image_size not in UPSCALE_SIZES:
        raise ValueError(f"Upscale size must be one of {', '.join(UPSCALE_SIZES)}; got {image_size}")
    if image_size != "8K":
        return
    with Image.open(path) as img:
        width, height = img.size
    if (width * height) / (32 * 32) <= 2048 and max(width, height) < 4096:
        raise ValueError(
            f"{path} is {width}x{height}; 8K upscaling needs a 2K-tier input. "
            "Upscale it to 2K first, then upscale that result to 8K."
        )


# ---------------------------------------------------------------------------
# API plumbing
# ---------------------------------------------------------------------------

def _client() -> genai.Client:
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        raise EnvironmentError("GEMINI_API_KEY environment variable not set")
    return genai.Client(api_key=api_key, http_options={"api_version": API_VERSION})


def _file_part(path: str):
    if not os.path.exists(path):
        raise FileNotFoundError(f"Image not found: {path}")
    data, mime = inline_image(path)
    return image_part(data, mime)


def _save(image, path: Path, output_format: str = "png") -> None:
    pil = to_pil(image)
    path.parent.mkdir(parents=True, exist_ok=True)
    if output_format == "jpg":
        if pil.mode == "RGBA":
            pil = pil.convert("RGB")
        pil.save(path, format="JPEG")
    elif output_format == "webp":
        pil.save(path, format="WEBP")
    else:
        pil.save(path, format="PNG")


def _call(model: str, contents: list, config):
    client = _client()  # keep a reference: the SDK closes a client once it is collected
    response = client.models.generate_content(model=model, contents=contents, config=config)
    return extract_outputs(response.parts)


# ---------------------------------------------------------------------------
# Tasks
# ---------------------------------------------------------------------------

def upscale_images(
    image_paths: list[str],
    output_path: str,
    image_size: str = "2K",
    output_format: str = "png",
    model: str = NANO_BANANA_3,
) -> list[Path]:
    """Upscale 1-14 images; returns the written paths in input order."""
    require_nano_banana_3(model, "Direct upscaling")
    if not 1 <= len(image_paths) <= 14:
        raise ValueError("Upscaling takes 1 to 14 images")
    suffix_format = {".png": "png", ".jpg": "jpg", ".jpeg": "jpg", ".webp": "webp"}
    suffix = Path(output_path).suffix.lower()
    if suffix in suffix_format and suffix_format[suffix] != output_format:
        raise ValueError(
            f"{output_path} has a {suffix} extension but --format is {output_format}; make them match"
        )
    _guard(image_paths, output_path)
    for path in image_paths:
        check_upscale_input(path, image_size)
    # Image-only input: a text part or an aspect ratio returns 400 INVALID_ARGUMENT
    config = build_generate_config(model, image_size=image_size, task="UPSCALE")
    _, images, _ = _call(model, [_file_part(p) for p in image_paths], config)
    if len(images) != len(image_paths):
        raise RuntimeError(f"Expected {len(image_paths)} upscaled images, got {len(images)}")
    outputs = numbered_paths(output_path, len(images))
    check_no_clobber(image_paths, outputs)
    for image, path in zip(images, outputs):
        _save(image, path, output_format)
    write_task_sidecar(output_path, {
        "model": model, "type": "upscale", "format": output_format,
        "resolution": image_size, "input_images": list(image_paths),
        "outputs": [p.name for p in outputs],
    }, prompt=None)
    return outputs


def generate_layered_svg(
    prompt: str,
    output_path: str,
    aspect_ratio: str | None = None,
    image_size: str | None = None,
    thinking_level: str | None = None,
    model: str = NANO_BANANA_3,
) -> list[Path]:
    """Generate OUTPUT (.svg) and OUTPUT_preview.png; returns [svg, preview]."""
    require_nano_banana_3(model, "Layered SVG generation")
    if Path(output_path).suffix.lower() != ".svg":
        raise ValueError("svg-layers output must end in .svg")
    config = build_generate_config(
        model, aspect_ratio=aspect_ratio, image_size=image_size,
        task="SVG_LAYERING", thinking_level=thinking_level,
    )
    _, images, svgs = _call(model, [prompt], config)
    if not svgs:
        raise RuntimeError("No image/svg+xml part was returned.")
    svg_path = Path(output_path)
    svg_path.parent.mkdir(parents=True, exist_ok=True)
    svg_path.write_bytes(svgs[-1])
    written = [svg_path]
    if images:
        preview = svg_path.with_name(f"{svg_path.stem}_preview.png")
        _save(images[-1], preview)
        written.append(preview)
    write_task_sidecar(output_path, {
        "model": model, "type": "layered_svg", "format": "svg",
        "aspect_ratio": aspect_ratio, "resolution": image_size,
        "thinking_level": thinking_level, "outputs": [p.name for p in written],
    }, prompt=prompt)
    return written


def decompose_layers(
    input_path: str,
    output_path: str,
    prompt: str,
    elements: list[str] | None = None,
    image_size: str | None = None,
    thinking_level: str | None = "high",
    model: str = NANO_BANANA_3,
) -> list[Path]:
    """Split an image into full-canvas layers; returns OUTPUT_layer0.png onwards."""
    require_nano_banana_3(model, "Layer decomposition")
    _guard([input_path], output_path)
    part = _file_part(input_path)
    with Image.open(input_path) as img:
        aspect_ratio = nearest_aspect_ratio(*ImageOps.exif_transpose(img).size)
    # background stays AUTO: TRANSPARENT would also strip the background layer
    config = build_generate_config(
        model, aspect_ratio=aspect_ratio, image_size=image_size, thinking_level=thinking_level,
    )
    _, images, _ = _call(model, [part, prompt], config)
    if not images:
        raise RuntimeError("No layers were returned.")
    outputs = numbered_paths(output_path, len(images), start=0, prefix="layer")
    check_no_clobber([input_path], outputs)
    for image, path in zip(images, outputs):
        _save(image, path)
    write_task_sidecar(output_path, {
        "model": model, "type": "layers", "format": "png",
        "aspect_ratio": aspect_ratio, "resolution": image_size,
        "thinking_level": thinking_level, "input_image": input_path,
        "elements": elements, "outputs": [p.name for p in outputs],
    }, prompt=prompt)
    return outputs


def segment_objects(
    input_path: str,
    output_path: str,
    prompt: str,
    objects: list[str] | None = None,
    marked_path: str | None = None,
    centered: bool = False,
    image_size: str | None = None,
    thinking_level: str | None = None,
    model: str = NANO_BANANA_3,
) -> list[Path]:
    """Cut objects out onto transparent RGBA PNGs; returns the written paths."""
    require_nano_banana_3(model, "Object segmentation")
    inputs = [input_path] + ([marked_path] if marked_path else [])
    _guard(inputs, output_path)
    contents = [_file_part(input_path)]
    if marked_path:
        contents.append(_file_part(marked_path))
    contents.append(prompt)
    config = build_generate_config(
        model, image_size=image_size, background="TRANSPARENT", thinking_level=thinking_level,
    )
    _, images, _ = _call(model, contents, config)
    if not images:
        raise RuntimeError("No cutouts were returned.")
    outputs = numbered_paths(output_path, len(images))
    check_no_clobber(inputs, outputs)
    for image, path in zip(images, outputs):
        _save(image, path)
    write_task_sidecar(output_path, {
        "model": model, "type": "segmentation", "format": "png",
        "resolution": image_size, "thinking_level": thinking_level,
        "input_image": input_path, "marked_image": marked_path,
        "objects": objects, "centered": centered or None,
        "outputs": [p.name for p in outputs],
    }, prompt=prompt)
    return outputs


def perceive(
    input_path: str,
    output_path: str,
    prompt: str,
    map_type: str | None = None,
    image_size: str | None = None,
    thinking_level: str | None = "high",
    model: str = NANO_BANANA_3,
) -> list[Path]:
    """Produce one pixel-aligned perception map at OUTPUT."""
    require_nano_banana_3(model, "Dense visual perception")
    _guard([input_path], output_path)
    config = build_generate_config(model, image_size=image_size, thinking_level=thinking_level)
    _, images, _ = _call(model, [_file_part(input_path), prompt], config)
    if not images:
        raise RuntimeError("No map was returned.")
    path = Path(output_path)
    _save(images[-1], path)
    write_task_sidecar(output_path, {
        "model": model, "type": "perception", "format": "png",
        "resolution": image_size, "thinking_level": thinking_level,
        "input_image": input_path, "map": map_type, "outputs": [path.name],
    }, prompt=prompt)
    return [path]


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------

def _add_common(sub, size_choices=TASK_SIZES, thinking_default=None):
    sub.add_argument("--size", "-s", choices=size_choices, help="Output resolution (default: 1K)")
    sub.add_argument(
        "--thinking", choices=THINKING_LEVEL_CHOICES, default=thinking_default,
        help=f"Thinking level (default: {thinking_default or 'model default, medium'})",
    )


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Nano Banana 3 tasks: upscale, layered SVG, layers, segmentation, perception",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=__doc__,
    )
    subs = parser.add_subparsers(dest="task", required=True)

    up = subs.add_parser("upscale", help="Upscale 1-14 images")
    up.add_argument("images", nargs="+", help="Input images (1-14)")
    up.add_argument("--output", "-o", required=True, help="Output path (numbered for several inputs)")
    up.add_argument("--size", "-s", choices=UPSCALE_SIZES, default="2K", help="Target size (default: 2K)")
    up.add_argument("--format", "-f", choices=["png", "jpg", "webp"], default="png")

    svg = subs.add_parser("svg-layers", help="Layered, editable SVG plus PNG preview")
    svg.add_argument("prompt")
    svg.add_argument("output", help="Output .svg path")
    svg.add_argument("--aspect", "-a", choices=ASPECT_RATIO_CHOICES)
    _add_common(svg)

    dec = subs.add_parser("decompose", help="Split an image into 3-6 full-canvas layers")
    dec.add_argument("input")
    dec.add_argument("output", help="Output .png path; layers are OUTPUT_layer0.png onwards")
    dec.add_argument("--element", action="append", default=[],
                     help="A foreground element to isolate (2-5; repeat the flag)")
    dec.add_argument("--prompt", help="Replace the generated decomposition prompt")
    _add_common(dec, thinking_default="high")

    seg = subs.add_parser("segment", help="Cut objects out onto transparent PNGs")
    seg.add_argument("input")
    seg.add_argument("output", help="Output .png path (numbered for several objects)")
    seg.add_argument("--object", action="append", default=[], dest="objects",
                     help="An object to extract (repeat the flag)")
    seg.add_argument("--marked", help="Copy of INPUT with red markup around the one target object")
    seg.add_argument("--centered", action="store_true",
                     help="Center each cutout with even margins instead of keeping its canvas position")
    seg.add_argument("--prompt", help="Replace the generated segmentation prompt")
    _add_common(seg)

    per = subs.add_parser("perceive", help="Instance-segmentation, depth or surface-normal map")
    per.add_argument("input")
    per.add_argument("output", help="Output .png path")
    per.add_argument("--map", choices=PERCEPTION_MAPS, required=True)
    per.add_argument("--target", help="What to segment (instances) or measure (depth, normals)")
    per.add_argument("--glass", choices=["through", "surface"], default="through",
                     help="Depth through glass, or of the glass surface (depth only)")
    per.add_argument("--steer", help="Extra instruction appended to the prompt")
    per.add_argument("--prompt", help="Replace the generated perception prompt")
    _add_common(per, thinking_default="high")
    return parser


def main():
    args = build_parser().parse_args()
    try:
        if args.task == "upscale":
            written = upscale_images(args.images, args.output, args.size, args.format)
        elif args.task == "svg-layers":
            written = generate_layered_svg(
                args.prompt, args.output, args.aspect, args.size, args.thinking
            )
        elif args.task == "decompose":
            prompt = args.prompt or decompose_prompt(args.element)
            written = decompose_layers(
                args.input, args.output, prompt, args.element or None, args.size, args.thinking
            )
            requested = len(args.element) + 1
            if args.element and len(written) != requested:
                print(f"Note: asked for {requested} layers, got {len(written)}", file=sys.stderr)
        elif args.task == "segment":
            prompt = args.prompt or segment_prompt(args.objects, args.centered, bool(args.marked))
            thinking = args.thinking or ("high" if len(args.objects) > 1 else None)
            written = segment_objects(
                args.input, args.output, prompt, args.objects or None, args.marked,
                args.centered, args.size, thinking,
            )
        else:
            prompt = args.prompt or perception_prompt(args.map, args.target, args.glass, args.steer)
            written = perceive(args.input, args.output, prompt, args.map, args.size, args.thinking)
    except Exception as e:
        print(f"Error: {e}", file=sys.stderr)
        sys.exit(1)

    for path in written:
        print(f"Saved: {path}")
    print(f"Prompt saved to: {Path(args.output).with_suffix('.prompt')}")


if __name__ == "__main__":
    main()
