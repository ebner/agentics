"""Shared Gemini image-model IDs, capability gates, request builders and response helpers.

Single source of truth for model identifiers and per-model capabilities used by
generate_image.py, edit_image.py, compose_images.py, multi_turn_chat.py,
gemini_images.py, generate_svg.py, nano_banana_3.py, and regenerate.py.
"""

import math
import os
from io import BytesIO
from pathlib import Path

from google.genai import types
from PIL import Image

# GA model IDs (canonical)
NANO_BANANA_3 = "gemini-nano-banana-3"     # Nano Banana 3 -- default
NANO_BANANA_21 = "gemini-nano-banana-2.1"  # Nano Banana 2.1
PRO_MODEL = "gemini-3-pro-image"           # Nano Banana Pro

# Superseded IDs still accepted so existing .prompt sidecars regenerate unchanged
LEGACY_MODELS = [
    NANO_BANANA_21,
    "gemini-3.1-flash-image",
    "gemini-3.1-flash-image-preview",
    "gemini-3-pro-image-preview",
    "gemini-2.5-flash-image",
]

DEFAULT_MODEL = NANO_BANANA_3

# Gemini API version for every client. google-genai 3.x defaults to the stable "v1" API,
# which does not serve preview models (the SVG text model and the legacy preview image IDs).
# Nano Banana 3's background, task and image_metadata fields are also v1beta-only.
API_VERSION = "v1beta"

# argparse --model choices for every raster script
RASTER_MODEL_CHOICES = [NANO_BANANA_3, PRO_MODEL, *LEGACY_MODELS]

# Models that default to 2K output (Pro costs the same at 1K and 2K)
PRO_MODELS = frozenset({PRO_MODEL, "gemini-3-pro-image-preview"})

# --- Capability gates -------------------------------------------------------

BASE_ASPECT_RATIOS = ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"]
EXTENDED_ASPECT_RATIOS = ["1:4", "4:1", "1:8", "8:1"]
ASPECT_RATIO_CHOICES = BASE_ASPECT_RATIOS + EXTENDED_ASPECT_RATIOS
# Models that accept the 1:4, 4:1, 1:8 and 8:1 ratios (Pro and 2.5 Flash do not)
EXTENDED_ASPECT_MODELS = frozenset({NANO_BANANA_3, NANO_BANANA_21, "gemini-3.1-flash-image"})

IMAGE_SIZE_CHOICES = ["1K", "2K", "4K", "8K"]
EIGHT_K_MODELS = frozenset({NANO_BANANA_3})

# imageConfig.background, imageConfig.task and Part.image_metadata (hard masks)
NANO_BANANA_3_MODELS = frozenset({NANO_BANANA_3})

THINKING_LEVEL_CHOICES = ["minimal", "medium", "high"]
THINKING_LEVELS = {
    NANO_BANANA_3: ("minimal", "medium", "high"),
    NANO_BANANA_21: ("minimal", "medium", "high"),
    "gemini-3.1-flash-image": ("minimal", "high"),
}

SVG_MIME_TYPE = "image/svg+xml"

# Inline input image types the Gemini API accepts
ACCEPTED_INPUT_MIME_TYPES = frozenset(
    {"image/png", "image/jpeg", "image/webp", "image/heic", "image/heif"}
)

# Raster output formats keyed by file extension
FORMAT_BY_SUFFIX = {".png": "png", ".jpg": "jpg", ".jpeg": "jpg", ".webp": "webp"}
FALLBACK_OUTPUT_FORMAT = "jpg"


def resolve_output_format(output_path, requested: str | None) -> str:
    """Return the raster format to write: an explicit format wins, else the
    output path's extension, else FALLBACK_OUTPUT_FORMAT for an unknown extension."""
    if requested:
        return requested
    return FORMAT_BY_SUFFIX.get(Path(output_path).suffix.lower(), FALLBACK_OUTPUT_FORMAT)


def default_size_for_model(model: str, image_size: str | None) -> str | None:
    """Return the effective image size for a request.

    An explicit image_size always wins. With no explicit size, Pro models
    default to "2K" (same cost as 1K, more detail); all other models return
    None so the API default (1K) applies.
    """
    if image_size is not None:
        return image_size
    if model in PRO_MODELS:
        return "2K"
    return None


def require_nano_banana_3(model: str, feature: str) -> None:
    """Raise ValueError unless the model supports Nano Banana 3-only features."""
    if model not in NANO_BANANA_3_MODELS:
        raise ValueError(f"{feature} requires --model {NANO_BANANA_3}; got {model}")


def validate_request(
    model: str,
    aspect_ratio: str | None = None,
    image_size: str | None = None,
    thinking_level: str | None = None,
) -> None:
    """Raise ValueError when an option is not supported by the chosen model."""
    if aspect_ratio in EXTENDED_ASPECT_RATIOS and model not in EXTENDED_ASPECT_MODELS:
        supported = ", ".join(sorted(EXTENDED_ASPECT_MODELS))
        raise ValueError(f"Aspect ratio {aspect_ratio} is supported only by {supported}; got {model}")
    if image_size == "8K" and model not in EIGHT_K_MODELS:
        raise ValueError(f"8K output requires --model {NANO_BANANA_3}; got {model}")
    if thinking_level is not None:
        levels = THINKING_LEVELS.get(model, ())
        if thinking_level not in levels:
            allowed = ", ".join(levels) if levels else "none"
            raise ValueError(
                f"Thinking level '{thinking_level}' is not supported by {model} "
                f"(supported: {allowed})"
            )


def background_for(model: str, transparent: bool) -> str | None:
    """Return the imageConfig.background to request, or None for models without it.

    Nano Banana 3 defaults to AUTO, which can return an RGBA PNG for any prompt.
    The scripts keep the earlier contract instead: opaque output unless
    transparency is requested, and then a native RGBA image.
    """
    if model not in NANO_BANANA_3_MODELS:
        return None
    return "TRANSPARENT" if transparent else "OPAQUE"


def uses_white_key(model: str, transparent: bool) -> bool:
    """True when transparency must come from keying out white pixels locally.

    Nano Banana 3 returns native alpha, so the white-key conversion applies
    only to the other models.
    """
    return transparent and model not in NANO_BANANA_3_MODELS


def build_generate_config(
    model: str,
    *,
    aspect_ratio: str | None = None,
    image_size: str | None = None,
    background: str | None = None,
    task: str | None = None,
    thinking_level: str | None = None,
    tools: list | None = None,
) -> types.GenerateContentConfig:
    """Build a GenerateContentConfig, refusing options the model does not support.

    background is one of AUTO, TRANSPARENT, OPAQUE; task is UPSCALE or SVG_LAYERING.
    Both are Nano Banana 3-only, as are 8K output and hard masks.
    """
    validate_request(model, aspect_ratio, image_size, thinking_level)
    if background is not None:
        require_nano_banana_3(model, "Background control")
    if task is not None:
        require_nano_banana_3(model, f"The {task} task")

    image_config = {}
    if aspect_ratio:
        image_config["aspect_ratio"] = aspect_ratio
    if image_size:
        image_config["image_size"] = image_size
    if background:
        image_config["background"] = background
    if task:
        image_config["task"] = task

    config = {"response_modalities": ["TEXT", "IMAGE"]}
    if image_config:
        config["image_config"] = types.ImageConfig(**image_config)
    if thinking_level:
        config["thinking_config"] = types.ThinkingConfig(thinking_level=thinking_level.upper())
    if tools:
        config["tools"] = tools
    return types.GenerateContentConfig(**config)


def image_part(data: bytes, mime_type: str, reference_type: str | None = None) -> types.Part:
    """Build an inline image Part, optionally tagged BASE_IMAGE or MASK for hard-mask edits."""
    kwargs = {"inline_data": types.Blob(data=data, mime_type=mime_type)}
    if reference_type:
        kwargs["image_metadata"] = types.ImageMetadata(reference_type=reference_type)
    return types.Part(**kwargs)


def inline_image(path: str) -> tuple[bytes, str]:
    """Return (bytes, MIME type) for an input image, in a type the Gemini API accepts.

    Pillow reports many camera and phone JPEGs as MPO (image/mpo), which the API
    rejects; those are sent unchanged as image/jpeg. Any other format outside
    ACCEPTED_INPUT_MIME_TYPES is re-encoded as PNG.
    """
    with Image.open(path) as img:
        mime = "image/jpeg" if img.format == "MPO" else Image.MIME.get(img.format or "", "")
        if mime in ACCEPTED_INPUT_MIME_TYPES:
            return Path(path).read_bytes(), mime
        buffer = BytesIO()
        img.save(buffer, format="PNG")
    return buffer.getvalue(), "image/png"


def sidecar_relative(path: str, sidecar_path: str) -> str:
    """Return path relative to the sidecar's directory, which is how regenerate.py resolves it."""
    sidecar_dir = os.path.dirname(os.path.abspath(sidecar_path))
    return os.path.relpath(os.path.abspath(path), sidecar_dir)


def nearest_aspect_ratio(width: int, height: int, model: str = NANO_BANANA_3) -> str:
    """Return the supported aspect ratio closest to width:height (log-ratio distance)."""
    candidates = list(BASE_ASPECT_RATIOS)
    if model in EXTENDED_ASPECT_MODELS:
        candidates += EXTENDED_ASPECT_RATIOS
    target = math.log(width / height)

    def distance(ratio: str) -> float:
        w, h = ratio.split(":")
        return abs(math.log(int(w) / int(h)) - target)

    return min(candidates, key=distance)


def extract_outputs(parts):
    """Split response parts into (text, raster images, SVG documents).

    Skips thought parts: Nano Banana 3, Nano Banana 2.1 and Nano Banana Pro are
    thinking models that can return interleaved thought text/images marked
    with part.thought == True. Raster images are the part.as_image() results in
    response order; an image/svg+xml part (layered SVG) is returned as bytes,
    because it cannot be opened as a raster image. Text is the last non-thought
    text part, or None.
    """
    text = None
    images = []
    svgs = []
    for part in parts or []:
        if getattr(part, "thought", None):
            continue
        if part.text is not None:
            text = part.text
        elif part.inline_data is not None:
            if getattr(part.inline_data, "mime_type", None) == SVG_MIME_TYPE:
                svgs.append(part.inline_data.data)
            else:
                images.append(part.as_image())
    return text, images, svgs


def extract_text_and_image(parts):
    """Extract the final text and image from response parts.

    Returns (text, image) where image is the last non-thought raster image
    (see extract_outputs), or None for either slot if absent.
    """
    text, images, _ = extract_outputs(parts)
    return text, (images[-1] if images else None)


def to_pil(image):
    """Return a PIL image for a google.genai Image (or pass a PIL image through)."""
    if hasattr(image, "_pil_image"):
        return image._pil_image
    return image
