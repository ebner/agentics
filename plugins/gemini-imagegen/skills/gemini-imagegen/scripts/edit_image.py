#!/usr/bin/env python3
"""
Edit existing images using Gemini API.

Usage:
    python edit_image.py input.png "edit instruction" output.png [options]

Examples:
    python edit_image.py photo.png "Add a rainbow in the sky" edited.jpg
    python edit_image.py room.jpg "Change the sofa to red" room_edited.png --format png --transparent
    python edit_image.py portrait.png "Make it Van Gogh style" artistic.png --format png
    python edit_image.py desk.png "Replace the mug with a terracotta mug" desk2.png --mask mug_mask.png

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

from generate_image import make_transparent
from models import (
    API_VERSION,
    ASPECT_RATIO_CHOICES,
    DEFAULT_MODEL,
    IMAGE_SIZE_CHOICES,
    RASTER_MODEL_CHOICES,
    THINKING_LEVEL_CHOICES,
    background_for,
    build_generate_config,
    default_size_for_model,
    extract_text_and_image,
    image_part,
    inline_image,
    require_nano_banana_3,
    resolve_output_format,
    sidecar_relative,
    uses_white_key,
)


def build_mask_contents(input_path: str, mask_path: str, instruction: str) -> list:
    """Build hard-mask edit contents: base image (BASE_IMAGE), mask (MASK), instruction.

    The mask must be a PNG with the same EXIF-oriented width and height as the
    base image; white pixels (> 127) are editable, black pixels are preserved.

    Raises:
        ValueError: If the mask is not a PNG or its size differs from the base image
    """
    with Image.open(input_path) as base, Image.open(mask_path) as mask:
        if mask.format != "PNG":
            raise ValueError(f"The mask must be a PNG file; {mask_path} is {mask.format}")
        base_size = ImageOps.exif_transpose(base).size
        if mask.size != base_size:
            raise ValueError(
                f"The mask is {mask.size[0]}x{mask.size[1]} but the base image is "
                f"{base_size[0]}x{base_size[1]}; they must match"
            )
    base_bytes, base_mime = inline_image(input_path)
    return [
        image_part(base_bytes, base_mime, "BASE_IMAGE"),
        image_part(Path(mask_path).read_bytes(), "image/png", "MASK"),
        instruction,
    ]


def read_existing_prompt(input_path: str) -> dict | None:
    """Read existing .prompt sidecar file if it exists.

    Args:
        input_path: Path to the input image

    Returns:
        Parsed YAML dict or None if no sidecar exists
    """
    prompt_path = Path(input_path).with_suffix(".prompt")
    if not prompt_path.exists():
        return None

    content = prompt_path.read_text()
    # Parse YAML frontmatter (between --- markers)
    if content.startswith("---"):
        parts = content.split("---", 2)
        if len(parts) >= 2:
            try:
                return yaml.safe_load(parts[1])
            except yaml.YAMLError:
                return None
    return None


def write_edit_prompt_sidecar(
    output_path: str,
    instruction: str,
    model: str,
    aspect_ratio: str | None,
    image_size: str | None,
    output_format: str,
    transparent: bool,
    tolerance: int,
    edge_tolerance: int,
    input_path: str,
    existing_metadata: dict | None = None,
    mask_path: str | None = None,
    thinking_level: str | None = None,
) -> str:
    """Write a .prompt sidecar file for an edited image.

    Args:
        output_path: Path to the output image file
        instruction: The edit instruction used
        model: Model name used
        aspect_ratio: Aspect ratio if specified
        image_size: Resolution if specified
        output_format: Output format (png, jpg, webp)
        transparent: Whether transparency conversion was applied
        tolerance: Color tolerance used
        edge_tolerance: Edge tolerance used
        input_path: Path to the input image
        existing_metadata: Existing metadata from input image's .prompt file
        mask_path: Hard-mask PNG path, if the edit used one
        thinking_level: Thinking level if one was requested

    Returns:
        Path to the created .prompt file
    """
    prompt_path = Path(output_path).with_suffix(".prompt")

    # Build YAML frontmatter
    lines = ["---"]
    lines.append(f"model: {model}")
    if aspect_ratio:
        lines.append(f'aspect_ratio: "{aspect_ratio}"')
    if image_size:
        lines.append(f"resolution: {image_size}")
    lines.append(f"format: {output_format}")
    lines.append(f"transparent: {str(transparent).lower()}")
    if transparent:
        lines.append(f"tolerance: {tolerance}")
        lines.append(f"edge_tolerance: {edge_tolerance}")
    if thinking_level:
        lines.append(f"thinking_level: {thinking_level}")
    lines.append(f"date: {datetime.now(timezone.utc).isoformat()}")
    lines.append('version: "1.0"')
    lines.append(f"source_image: {sidecar_relative(input_path, prompt_path)}")
    if mask_path:
        lines.append(f"mask_image: {sidecar_relative(mask_path, prompt_path)}")

    # Preserve content and template from original if available
    if existing_metadata:
        if "content" in existing_metadata:
            lines.append("")
            lines.append("content: |")
            content = existing_metadata["content"]
            if isinstance(content, str):
                for line in content.strip().split("\n"):
                    lines.append(f"  {line}")

        if "template" in existing_metadata:
            lines.append("")
            lines.append("template: |")
            template = existing_metadata["template"]
            if isinstance(template, str):
                for line in template.strip().split("\n"):
                    lines.append(f"  {line}")

        if "final_prompt" in existing_metadata:
            lines.append("")
            lines.append("original_prompt: |")
            original = existing_metadata["final_prompt"]
            if isinstance(original, str):
                for line in original.strip().split("\n"):
                    lines.append(f"  {line}")

    # Add edit instruction as current prompt
    lines.append("")
    lines.append("edit_instruction: |")
    for line in instruction.strip().split("\n"):
        lines.append(f"  {line}")

    # Build edit history
    lines.append("")
    lines.append("edit_history:")

    # Include previous edit history if available
    if existing_metadata and "edit_history" in existing_metadata:
        prev_history = existing_metadata["edit_history"]
        if isinstance(prev_history, list):
            for entry in prev_history:
                if isinstance(entry, dict):
                    lines.append(f"  - date: {entry.get('date', 'unknown')}")
                    lines.append(f"    instruction: \"{entry.get('instruction', '')}\"")

    # Add current edit
    lines.append(f"  - date: {datetime.now(timezone.utc).isoformat()}")
    lines.append(f'    instruction: "{instruction}"')

    lines.append("---")

    prompt_path.write_text("\n".join(lines) + "\n")
    return str(prompt_path)


def edit_image(
    input_path: str,
    instruction: str,
    output_path: str,
    model: str = DEFAULT_MODEL,
    aspect_ratio: str | None = None,
    image_size: str | None = None,
    output_format: str | None = None,
    transparent: bool = False,
    tolerance: int = 0,
    edge_tolerance: int = 0,
    mask_path: str | None = None,
    thinking_level: str | None = None,
) -> str | None:
    """Edit an existing image based on text instructions.

    Args:
        input_path: Path to the input image
        instruction: Text description of edits to make
        output_path: Path to save the edited image
        model: Gemini model to use
        aspect_ratio: Output aspect ratio
        image_size: Output resolution
        output_format: Output format (png, jpg, webp); None takes it from the
            output path's extension (.png, .jpg/.jpeg, .webp), else jpg
        transparent: Transparent background: native RGBA on Nano Banana 3
            (an RGBA input keeps its alpha), white-to-transparent conversion
            on every other model
        tolerance: Color tolerance for white detection (0-255)
        edge_tolerance: Edge expansion tolerance (0 = disabled)
        mask_path: Binary PNG mask for a hard-mask edit (Nano Banana 3 only)
        thinking_level: minimal, medium or high (models in models.THINKING_LEVELS)

    Returns:
        Any text response from the model, or None

    Raises:
        ValueError: If transparent is True but format is not PNG, an option is
            not supported by the model, or the mask is invalid
        EnvironmentError: If GEMINI_API_KEY is not set
        FileNotFoundError: If input image or mask doesn't exist
        RuntimeError: If no image is generated
    """
    output_format = resolve_output_format(output_path, output_format)

    # Validate transparency requires PNG
    if transparent and output_format != "png":
        raise ValueError(
            f"Transparency requires PNG format, but got '{output_format}'. "
            "Use a .png output path or --format png with --transparent."
        )

    # Pro defaults to 2K when no explicit size was given (same cost as 1K)
    image_size = default_size_for_model(model, image_size)

    if mask_path:
        require_nano_banana_3(model, "Hard-mask editing (--mask)")

    config = build_generate_config(
        model,
        aspect_ratio=aspect_ratio,
        image_size=image_size,
        background=background_for(model, transparent),
        thinking_level=thinking_level,
    )

    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        raise EnvironmentError("GEMINI_API_KEY environment variable not set")

    if not os.path.exists(input_path):
        raise FileNotFoundError(f"Input image not found: {input_path}")
    if mask_path and not os.path.exists(mask_path):
        raise FileNotFoundError(f"Mask image not found: {mask_path}")

    if mask_path:
        contents = build_mask_contents(input_path, mask_path, instruction)
    else:
        contents = [instruction, Image.open(input_path)]

    client = genai.Client(api_key=api_key, http_options={"api_version": API_VERSION})

    # Read existing prompt metadata if available
    existing_metadata = read_existing_prompt(input_path)

    response = client.models.generate_content(
        model=model,
        contents=contents,
        config=config,
    )

    text_response, image = extract_text_and_image(response.parts)

    if image is None:
        raise RuntimeError("No image was generated. Check your instruction and try again.")

    # Convert genai Image to PIL Image for processing
    if hasattr(image, "_pil_image"):
        pil_image = image._pil_image
    else:
        # Fallback: save to bytes and reload with PIL
        import io
        img_bytes = io.BytesIO()
        image.save(img_bytes, format="PNG")
        img_bytes.seek(0)
        pil_image = Image.open(img_bytes)

    # Nano Banana 3 already returned native alpha; other models get the white key
    if uses_white_key(model, transparent):
        pil_image = make_transparent(pil_image, tolerance, edge_tolerance)

    image = pil_image

    # Ensure output directory exists
    Path(output_path).parent.mkdir(parents=True, exist_ok=True)

    # Save with appropriate format
    if output_format == "png":
        image.save(output_path, format="PNG")
    elif output_format == "webp":
        image.save(output_path, format="WEBP")
    else:
        # JPEG doesn't support RGBA, convert if needed
        if image.mode == "RGBA":
            image = image.convert("RGB")
        image.save(output_path, format="JPEG")

    # Write .prompt sidecar file with edit history
    write_edit_prompt_sidecar(
        output_path=output_path,
        instruction=instruction,
        model=model,
        aspect_ratio=aspect_ratio,
        image_size=image_size,
        output_format=output_format,
        transparent=transparent,
        tolerance=tolerance,
        edge_tolerance=edge_tolerance,
        input_path=input_path,
        existing_metadata=existing_metadata,
        mask_path=mask_path,
        thinking_level=thinking_level,
    )

    return text_response


def main():
    parser = argparse.ArgumentParser(
        description="Edit images using Gemini API",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=__doc__,
    )
    parser.add_argument("input", help="Input image path")
    parser.add_argument("instruction", help="Edit instruction")
    parser.add_argument("output", help="Output file path")
    parser.add_argument(
        "--model",
        "-m",
        default=DEFAULT_MODEL,
        choices=RASTER_MODEL_CHOICES,
        help=f"Model to use (default: {DEFAULT_MODEL}; "
        "use gemini-3-pro-image to preserve a person's identity)",
    )
    parser.add_argument(
        "--aspect",
        "-a",
        choices=ASPECT_RATIO_CHOICES,
        help="Output aspect ratio (1:4, 4:1, 1:8, 8:1 not on the pro model)",
    )
    parser.add_argument(
        "--size",
        "-s",
        choices=IMAGE_SIZE_CHOICES,
        help="Output resolution (default: 1K; pro model defaults to 2K; 8K is "
        "gemini-nano-banana-3 only)",
    )
    parser.add_argument(
        "--mask",
        metavar="MASK_PNG",
        help="Binary PNG mask, same size as the input: edits stay inside the white "
        "pixels (gemini-nano-banana-3 only)",
    )
    parser.add_argument(
        "--thinking",
        choices=THINKING_LEVEL_CHOICES,
        help="Thinking level (model default when omitted; see the model table in SKILL.md)",
    )
    parser.add_argument(
        "--format",
        "-f",
        choices=["png", "jpg", "webp"],
        help="Output format (default: taken from the output extension .png, "
        ".jpg/.jpeg or .webp; jpg for any other extension)",
    )
    parser.add_argument(
        "--transparent",
        "-t",
        action="store_true",
        help="Transparent background (requires PNG format): native alpha on "
        "gemini-nano-banana-3, white-to-transparent conversion on other models",
    )
    parser.add_argument(
        "--tolerance",
        type=int,
        default=0,
        metavar="N",
        help="Color tolerance for white detection (0-255, default: 0 = exact #FFFFFF)",
    )
    parser.add_argument(
        "--edge-tolerance",
        type=int,
        default=0,
        metavar="N",
        help="Expand transparency to near-white neighbors (0 = disabled, recommended: 10)",
    )

    args = parser.parse_args()

    try:
        text = edit_image(
            input_path=args.input,
            instruction=args.instruction,
            output_path=args.output,
            model=args.model,
            aspect_ratio=args.aspect,
            image_size=args.size,
            output_format=args.format,
            transparent=args.transparent,
            tolerance=args.tolerance,
            edge_tolerance=args.edge_tolerance,
            mask_path=args.mask,
            thinking_level=args.thinking,
        )

        print(f"Edited image saved to: {args.output}")
        prompt_path = Path(args.output).with_suffix(".prompt")
        print(f"Prompt saved to: {prompt_path}")
        if text:
            print(f"Model response: {text}")

    except Exception as e:
        print(f"Error: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
