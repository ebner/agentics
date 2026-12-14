#!/usr/bin/env python3
"""
Regenerate images from .prompt sidecar files.

Reads existing .prompt metadata and dispatches to the correct script:
  - Nano Banana 3 task sidecars (type: upscale, layered_svg, layers,
    segmentation, perception) -> nano_banana_3
  - edit sidecars (source_image) -> edit_image (with mask_image -> hard-mask edit)
  - composition sidecars (source_images) -> compose_images
  - SVG sidecars (format: svg, no task type) -> generate_svg
  - text-only sidecars -> generate_image

Useful for bulk regeneration after model upgrades or with new reference images.

Usage:
    python regenerate.py path/to/image.prompt                    # Dry run (single file)
    python regenerate.py path/to/illustrations/ --recursive      # Dry run (batch)
    python regenerate.py path/to/illustrations/ -r --execute     # Regenerate all
    python regenerate.py path/to/ -r --execute --raster-model gemini-nano-banana-3

Examples:
    # Preview what would be regenerated
    python regenerate.py ./frontend/public/images/illustrations/ -r

    # Regenerate all with a new model (raster only)
    python regenerate.py ./frontend/public/images/illustrations/ -r --execute \
        --raster-model gemini-nano-banana-3

    # Filter by type: svg, raster, edit, composition, or nano-banana-3
    python regenerate.py ./assets/ -r --execute --filter svg
    python regenerate.py ./assets/ -r --execute --filter edit

    # Regenerate with a reference image
    python regenerate.py ./hero.prompt --execute --reference ./source.png

    # Regenerate a single image
    python regenerate.py ./hero-main.prompt --execute

Environment:
    GEMINI_API_KEY - Required API key
"""

import argparse
import sys
import traceback
from pathlib import Path

import yaml

from generate_image import generate_image
from generate_svg import generate_svg
from edit_image import edit_image
from compose_images import compose_images
from models import DEFAULT_MODEL, NANO_BANANA_21, NANO_BANANA_3, NANO_BANANA_3_MODELS
from nano_banana_3 import (
    TASK_TYPES,
    decompose_layers,
    generate_layered_svg,
    perceive,
    segment_objects,
    upscale_images,
)

DISPATCH_LABELS = {
    "generate": "GEN",
    "edit": "EDIT",
    "compose": "COMP",
    "upscale": "UPSC",
    "layered_svg": "LSVG",
    "layers": "LAYR",
    "segmentation": "SEGM",
    "perception": "PERC",
}

TASK_FUNCTIONS = {
    "upscale": upscale_images,
    "layered_svg": generate_layered_svg,
    "layers": decompose_layers,
    "segmentation": segment_objects,
    "perception": perceive,
}


def sidecar_kind(metadata: dict) -> str:
    """Classify a sidecar: a nano_banana_3 TASK_TYPES value, svg, edit, composition, or raster."""
    if metadata.get("type") in TASK_TYPES:
        return metadata["type"]
    if metadata.get("format", "png") == "svg":
        return "svg"
    if "source_image" in metadata:
        return "edit"
    if "source_images" in metadata or metadata.get("type") == "composition":
        return "composition"
    return "raster"


def parse_sidecar(prompt_path: Path) -> dict | None:
    """Parse a .prompt sidecar file into a metadata dict.

    Args:
        prompt_path: Path to the .prompt file

    Returns:
        Parsed YAML dict, or None if parsing fails
    """
    content = prompt_path.read_text()
    if not content.startswith("---"):
        return None

    parts = content.split("---", 2)
    if len(parts) < 2:
        return None

    try:
        return yaml.safe_load(parts[1])
    except yaml.YAMLError:
        return None


def resolve_output_path(prompt_path: Path, fmt: str) -> Path:
    """Determine the image output path from a sidecar path and format.

    Args:
        prompt_path: Path to the .prompt file
        fmt: Output format (png, jpg, webp, svg)

    Returns:
        Path to the image file
    """
    ext = f".{fmt}" if fmt != "jpeg" else ".jpg"
    return prompt_path.with_suffix(ext)


def collect_sidecars(target: Path, recursive: bool) -> list[Path]:
    """Find all .prompt sidecar files in a path.

    Args:
        target: A single .prompt file or a directory
        recursive: Whether to search directories recursively

    Returns:
        Sorted list of .prompt file paths
    """
    if target.is_file():
        if target.suffix == ".prompt":
            return [target]
        # Try finding a sidecar for an image file
        sidecar = target.with_suffix(".prompt")
        if sidecar.exists():
            return [sidecar]
        return []

    if target.is_dir():
        pattern = "**/*.prompt" if recursive else "*.prompt"
        return sorted(target.glob(pattern))

    return []


def _resolve_source(prompt_path: Path, image: str) -> str:
    """Resolve a sidecar image path relative to the sidecar; raise ValueError if missing."""
    path = Path(image)
    if not path.is_absolute():
        path = prompt_path.parent / path
    if not path.exists():
        raise ValueError(f"Source image not found: {path}")
    return str(path)


def plan_task_regeneration(
    metadata: dict,
    prompt_path: Path,
    raster_model: str | None,
    reference_images: list[str] | None = None,
) -> dict:
    """Build a regeneration plan for a Nano Banana 3 task sidecar (see nano_banana_3.py)."""
    kind = metadata["type"]
    fmt = metadata.get("format", "png")
    original_model = metadata.get("model", "")
    model = raster_model or original_model or DEFAULT_MODEL
    if model not in NANO_BANANA_3_MODELS:
        raise ValueError(f"{kind} sidecars need {NANO_BANANA_3}; got {model}")
    if reference_images:
        print(f"Warning: --reference ignored for {kind} sidecar {prompt_path}", file=sys.stderr)

    prompt = metadata.get("final_prompt") or ""
    if isinstance(prompt, str):
        prompt = prompt.strip()
    if kind != "upscale" and not prompt:
        raise ValueError("No prompt found in sidecar (checked final_prompt)")

    size = metadata.get("resolution")
    thinking = metadata.get("thinking_level")
    if kind == "upscale":
        kwargs = {
            "image_paths": [_resolve_source(prompt_path, p) for p in metadata.get("input_images") or []],
            "image_size": size or "2K",
            "output_format": fmt,
        }
    elif kind == "layered_svg":
        kwargs = {
            "prompt": prompt,
            "aspect_ratio": metadata.get("aspect_ratio"),
            "image_size": size,
            "thinking_level": thinking,
        }
    else:
        if not metadata.get("input_image"):
            raise ValueError(f"No input_image in {kind} sidecar")
        kwargs = {
            "input_path": _resolve_source(prompt_path, metadata["input_image"]),
            "prompt": prompt,
            "image_size": size,
            "thinking_level": thinking,
        }
        if kind == "layers":
            kwargs["elements"] = metadata.get("elements")
        elif kind == "segmentation":
            kwargs["objects"] = metadata.get("objects")
            kwargs["centered"] = bool(metadata.get("centered", False))
            marked = metadata.get("marked_image")
            kwargs["marked_path"] = _resolve_source(prompt_path, marked) if marked else None
        else:
            kwargs["map_type"] = metadata.get("map")

    return {
        "format": fmt,
        "is_svg": False,
        "output_path": str(resolve_output_path(prompt_path, fmt)),
        "model": model,
        "original_model": original_model,
        "model_changed": model != original_model,
        "kwargs": kwargs,
        "prompt": prompt,
        "dispatch": kind,
        "source_image": None,
        "source_images": None,
    }


def plan_regeneration(
    metadata: dict,
    prompt_path: Path,
    raster_model: str | None,
    svg_model: str | None,
    reference_images: list[str] | None = None,
) -> dict:
    """Build a regeneration plan from sidecar metadata.

    Args:
        metadata: Parsed sidecar YAML
        prompt_path: Path to the .prompt file
        raster_model: Override model for raster images, or None
        svg_model: Override model for SVG images, or None
        reference_images: Optional list of reference image paths for edit/compose

    Returns:
        Dict with keys: format, output_path, model, kwargs, prompt,
        dispatch, source_image, source_images
    """
    if metadata.get("type") in TASK_TYPES:
        return plan_task_regeneration(metadata, prompt_path, raster_model, reference_images)

    fmt = metadata.get("format", "png")
    is_svg = fmt == "svg"
    output_path = resolve_output_path(prompt_path, fmt)

    source_image: str | None = None
    source_images: list[str] | None = None

    if metadata.get("source_image"):
        dispatch = "edit"
        source_image = metadata["source_image"]
        prompt = metadata.get("edit_instruction", "")
    elif metadata.get("source_images") or metadata.get("type") == "composition":
        dispatch = "compose"
        source_images = metadata.get("source_images")
        prompt = metadata.get("final_prompt", "")
    else:
        dispatch = "generate"
        prompt = metadata.get("final_prompt", "")

    if isinstance(prompt, str):
        prompt = prompt.strip()

    if reference_images and not is_svg:
        if len(reference_images) == 1:
            dispatch = "edit"
            source_image = reference_images[0]
            source_images = None
        else:
            dispatch = "compose"
            source_image = None
            source_images = reference_images
    elif reference_images and is_svg:
        print(
            f"Warning: --reference ignored for SVG sidecar {prompt_path}",
            file=sys.stderr,
        )

    if dispatch == "edit" and source_image:
        src = Path(source_image)
        if not src.is_absolute():
            src = prompt_path.parent / src
        if not src.exists():
            raise ValueError(f"Source image not found: {src}")
        source_image = str(src)

    if dispatch == "compose" and source_images:
        resolved: list[str] = []
        for img in source_images:
            p = Path(img)
            if not p.is_absolute():
                p = prompt_path.parent / p
            if not p.exists():
                raise ValueError(f"Source image not found: {p}")
            resolved.append(str(p))
        source_images = resolved

    if not prompt:
        raise ValueError("No prompt found in sidecar (checked final_prompt and edit_instruction)")

    original_model = metadata.get("model", "")
    if is_svg:
        model = svg_model or original_model or "gemini-3.1-pro-preview"
    else:
        model = raster_model or original_model or DEFAULT_MODEL

    model_changed = model != original_model

    # Transparency recorded on any other model came from keying out a white background,
    # and the prompt asks for that background. Nano Banana 3 would instead request native
    # alpha against a white-background prompt and skip the white key.
    if (
        not is_svg
        and metadata.get("transparent")
        and model in NANO_BANANA_3_MODELS
        and original_model not in NANO_BANANA_3_MODELS
    ):
        raise ValueError(
            f"its transparency was made by keying out a white background on "
            f"{original_model or 'a pre-Nano Banana 3 model'}, which {NANO_BANANA_3} does not do. "
            f"Regenerate it with --raster-model {original_model or NANO_BANANA_21}, or rewrite its "
            f"prompt without the white background and set model: {NANO_BANANA_3}"
        )

    if is_svg:
        kwargs = {
            "viewbox": metadata.get("viewbox"),
            "animated": metadata.get("animated", False),
            "style": metadata.get("style"),
        }
    else:
        kwargs = {
            "aspect_ratio": metadata.get("aspect_ratio"),
            "image_size": metadata.get("resolution"),
            "output_format": fmt,
            "transparent": metadata.get("transparent", False),
            "tolerance": metadata.get("tolerance", 0),
            "edge_tolerance": metadata.get("edge_tolerance", 0),
            "thinking_level": metadata.get("thinking_level"),
        }
        if dispatch == "edit" and metadata.get("mask_image") and not reference_images:
            kwargs["mask_path"] = _resolve_source(prompt_path, metadata["mask_image"])
        if dispatch == "generate":
            kwargs["content"] = metadata.get("content")
            kwargs["template"] = metadata.get("template")

    return {
        "format": fmt,
        "is_svg": is_svg,
        "output_path": str(output_path),
        "model": model,
        "original_model": original_model,
        "model_changed": model_changed,
        "kwargs": kwargs,
        "prompt": prompt,
        "dispatch": dispatch,
        "source_image": source_image,
        "source_images": source_images,
    }


def print_plan(plans: list[dict], total_skipped: int) -> None:
    """Print a summary of planned regenerations."""
    svg_count = sum(1 for p in plans if p["is_svg"])
    edit_count = sum(1 for p in plans if p["dispatch"] == "edit")
    compose_count = sum(1 for p in plans if p["dispatch"] == "compose")
    task_count = sum(1 for p in plans if p["dispatch"] in TASK_TYPES)
    generate_count = len(plans) - svg_count - edit_count - compose_count - task_count
    model_changes = sum(1 for p in plans if p["model_changed"])

    dispatch_labels = DISPATCH_LABELS

    print(f"\n{'=' * 60}")
    print(f"Regeneration Plan")
    print(f"{'=' * 60}")
    print(f"  Total sidecars found:  {len(plans) + total_skipped}")
    print(f"  To regenerate:         {len(plans)}")
    if total_skipped:
        print(f"  Skipped (filtered):    {total_skipped}")
    if generate_count:
        print(f"  Generate (text-only):  {generate_count}")
    if edit_count:
        print(f"  Edit (with ref image): {edit_count}")
    if compose_count:
        print(f"  Compose (multi-ref):   {compose_count}")
    if svg_count:
        print(f"  Vector (svg):          {svg_count}")
    if task_count:
        print(f"  Nano Banana 3 tasks:   {task_count}")
    if model_changes:
        print(f"  Model upgrades:        {model_changes}")
    print()

    for i, plan in enumerate(plans, 1):
        path = plan["output_path"]
        model_info = plan["model"]
        if plan["model_changed"]:
            model_info = f"{plan['original_model']} -> {plan['model']}"
        fmt_label = "SVG" if plan["is_svg"] else plan["format"].upper()
        dispatch_label = dispatch_labels.get(plan["dispatch"], "GEN")
        print(f"  [{i:3d}] {fmt_label:4s}  {dispatch_label:4s}  {path}")
        if plan["dispatch"] in TASK_TYPES and plan["kwargs"].get("input_path"):
            print(f"               input: {plan['kwargs']['input_path']}")
        if plan["model_changed"]:
            print(f"               model: {model_info}")
        if plan["dispatch"] == "edit" and plan.get("source_image"):
            print(f"               ref: {plan['source_image']}")
        if plan["dispatch"] == "compose" and plan.get("source_images"):
            count = len(plan["source_images"])
            refs = ", ".join(plan["source_images"][:3])
            suffix = f" (+{count - 3} more)" if count > 3 else ""
            print(f"               refs: {refs}{suffix}")

    print(f"\n{'=' * 60}")
    print("Dry run - no files changed. Use --execute to regenerate.")
    print(f"{'=' * 60}\n")


def execute_regeneration(plans: list[dict]) -> tuple[int, int]:
    """Execute all planned regenerations.

    Returns:
        Tuple of (success_count, failure_count)
    """
    successes = 0
    failures = 0
    total = len(plans)
    dispatch_labels = DISPATCH_LABELS

    for i, plan in enumerate(plans, 1):
        output_path = plan["output_path"]
        fmt_label = "SVG" if plan["is_svg"] else plan["format"].upper()
        model_note = ""
        if plan["model_changed"]:
            model_note = f" (model: {plan['original_model']} -> {plan['model']})"

        dispatch = plan["dispatch"]
        dispatch_label = dispatch_labels.get(dispatch, "GEN")

        print(f"[{i}/{total}] {fmt_label} {dispatch_label} {output_path}{model_note}")

        try:
            if dispatch in TASK_FUNCTIONS:
                TASK_FUNCTIONS[dispatch](
                    output_path=output_path,
                    model=plan["model"],
                    **plan["kwargs"],
                )
            elif dispatch == "edit":
                edit_image(
                    input_path=plan["source_image"],
                    instruction=plan["prompt"],
                    output_path=output_path,
                    model=plan["model"],
                    **plan["kwargs"],
                )
            elif dispatch == "compose":
                compose_images(
                    instruction=plan["prompt"],
                    output_path=output_path,
                    image_paths=plan["source_images"],
                    model=plan["model"],
                    **plan["kwargs"],
                )
            elif plan["is_svg"]:
                generate_svg(
                    prompt=plan["prompt"],
                    output_path=output_path,
                    model=plan["model"],
                    **plan["kwargs"],
                )
            else:
                generate_image(
                    prompt=plan["prompt"],
                    output_path=output_path,
                    model=plan["model"],
                    **plan["kwargs"],
                )
            print(f"  -> OK")
            successes += 1

        except Exception as e:
            print(f"  -> FAILED: {e}", file=sys.stderr)
            traceback.print_exc(file=sys.stderr)
            failures += 1

    print(f"\nDone: {successes} succeeded, {failures} failed out of {total}")
    return successes, failures


def main():
    parser = argparse.ArgumentParser(
        description="Regenerate images from .prompt sidecar files",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=__doc__,
    )
    parser.add_argument(
        "target",
        help="A .prompt file, image file, or directory to scan",
    )
    parser.add_argument(
        "--recursive",
        "-r",
        action="store_true",
        help="Scan directories recursively",
    )
    parser.add_argument(
        "--execute",
        action="store_true",
        help="Actually regenerate (default is dry run)",
    )
    parser.add_argument(
        "--raster-model",
        metavar="MODEL",
        help="Override model for raster images (png/jpg/webp)",
    )
    parser.add_argument(
        "--svg-model",
        metavar="MODEL",
        help="Override model for SVG generation",
    )
    parser.add_argument(
        "--filter",
        choices=["svg", "raster", "edit", "composition", "nano-banana-3"],
        help="Only regenerate a specific type: svg, raster, edit, composition, or "
        "nano-banana-3 (upscale, layered_svg, layers, segmentation, perception sidecars)",
    )
    parser.add_argument(
        "--reference",
        nargs="+",
        metavar="IMAGE",
        help="Reference image(s) to pass alongside the prompt",
    )

    args = parser.parse_args()

    target = Path(args.target)
    if not target.exists():
        print(f"Error: {target} does not exist", file=sys.stderr)
        sys.exit(1)

    if args.reference:
        resolved_refs = []
        for ref_path in args.reference:
            p = Path(ref_path)
            if not p.exists():
                print(f"Error: reference image not found: {ref_path}", file=sys.stderr)
                sys.exit(1)
            resolved_refs.append(str(p.resolve()))
        args.reference = resolved_refs

    sidecars = collect_sidecars(target, args.recursive)
    if not sidecars:
        print(f"No .prompt sidecar files found in {target}")
        sys.exit(0)

    plans = []
    skipped = 0
    parse_errors = 0

    for sidecar in sidecars:
        metadata = parse_sidecar(sidecar)
        if metadata is None:
            print(f"Warning: could not parse {sidecar}", file=sys.stderr)
            parse_errors += 1
            continue

        kind = sidecar_kind(metadata)
        wanted = {
            None: True,
            "svg": kind == "svg",
            "raster": kind == "raster",
            "edit": kind == "edit",
            "composition": kind == "composition",
            "nano-banana-3": kind in TASK_TYPES,
        }[args.filter]
        if not wanted:
            skipped += 1
            continue

        try:
            plan = plan_regeneration(
                metadata, sidecar, args.raster_model, args.svg_model,
                reference_images=args.reference,
            )
            plans.append(plan)
        except ValueError as e:
            print(f"Warning: skipping {sidecar}: {e}", file=sys.stderr)
            skipped += 1

    if parse_errors:
        print(f"\n{parse_errors} sidecar(s) could not be parsed.", file=sys.stderr)

    if not plans:
        print("No images to regenerate after filtering.")
        sys.exit(0)

    if args.execute:
        print(f"Regenerating {len(plans)} image(s)...\n")
        _, failures = execute_regeneration(plans)
        sys.exit(1 if failures else 0)
    else:
        print_plan(plans, skipped)


if __name__ == "__main__":
    main()
