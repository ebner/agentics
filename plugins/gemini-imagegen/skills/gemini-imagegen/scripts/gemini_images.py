"""
Gemini Image Generation Library

A simple Python library for generating and editing images with the Gemini API.

Usage:
    from gemini_images import GeminiImageGenerator

    gen = GeminiImageGenerator()
    gen.generate("A sunset over mountains", "sunset.png")
    gen.generate("Illustration", "logo.png", output_format="png", transparent=True)
    gen.edit("input.png", "Add clouds", "output.png")

Environment:
    GEMINI_API_KEY - Required API key
"""

import os
from pathlib import Path
from typing import Literal

from PIL import Image
from google import genai
from google.genai import types

from generate_image import make_transparent, write_prompt_sidecar
from edit_image import write_edit_prompt_sidecar, read_existing_prompt
from compose_images import write_compose_prompt_sidecar
from models import (
    API_VERSION,
    NANO_BANANA_3,
    PRO_MODEL,
    background_for,
    build_generate_config,
    default_size_for_model,
    extract_text_and_image,
    resolve_output_format,
    to_pil,
    uses_white_key,
)


AspectRatio = Literal[
    "1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9",
    "1:4", "4:1", "1:8", "8:1",
]
ImageSize = Literal["1K", "2K", "4K", "8K"]
ThinkingLevel = Literal["minimal", "medium", "high"]
Model = Literal[
    "gemini-nano-banana-3",
    "gemini-3-pro-image",
    "gemini-nano-banana-2.1",
    "gemini-3.1-flash-image",
    "gemini-3.1-flash-image-preview",
    "gemini-3-pro-image-preview",
    "gemini-2.5-flash-image",
]
OutputFormat = Literal["png", "jpg", "webp"]


class GeminiImageGenerator:
    """High-level interface for Gemini image generation."""

    NANO_BANANA = NANO_BANANA_3        # Nano Banana 3 (default)
    NANO_BANANA_PRO = PRO_MODEL        # Nano Banana Pro
    FLASH = "gemini-2.5-flash-image"   # legacy

    def __init__(self, api_key: str | None = None, model: Model = NANO_BANANA):
        """Initialize the generator.

        Args:
            api_key: Gemini API key (defaults to GEMINI_API_KEY env var)
            model: Default model to use
        """
        self.api_key = api_key or os.environ.get("GEMINI_API_KEY")
        if not self.api_key:
            raise EnvironmentError("GEMINI_API_KEY not set")

        self.client = genai.Client(
            api_key=self.api_key, http_options={"api_version": API_VERSION}
        )
        self.model = model

    def _build_config(
        self,
        model: str,
        aspect_ratio: AspectRatio | None = None,
        image_size: ImageSize | None = None,
        google_search: bool = False,
        transparent: bool = False,
        thinking_level: ThinkingLevel | None = None,
    ) -> types.GenerateContentConfig:
        """Build generation config, refusing options the model does not support."""
        return build_generate_config(
            model,
            aspect_ratio=aspect_ratio,
            image_size=image_size,
            background=background_for(model, transparent),
            thinking_level=thinking_level,
            tools=[{"google_search": {}}] if google_search else None,
        )

    def _save_image(
        self,
        image,
        output: Path,
        output_format: OutputFormat,
        model: str,
        transparent: bool,
        tolerance: int,
        edge_tolerance: int,
    ) -> Image.Image:
        """Save image with format and transparency handling.

        Args:
            image: google.genai Image or PIL Image to save
            output: Output file path
            output_format: Output format (png, jpg, webp)
            model: Model that produced the image (Nano Banana 3 alpha is native)
            transparent: Whether to apply transparency
            tolerance: Color tolerance for white detection
            edge_tolerance: Edge expansion tolerance

        Returns:
            The processed image (possibly with transparency applied)
        """
        image = to_pil(image)
        # Nano Banana 3 already returned native alpha; other models get the white key
        if uses_white_key(model, transparent):
            image = make_transparent(image, tolerance, edge_tolerance)

        # Ensure output directory exists
        output.parent.mkdir(parents=True, exist_ok=True)

        # Save with appropriate format
        if output_format == "png":
            image.save(output, format="PNG")
        elif output_format == "webp":
            image.save(output, format="WEBP")
        else:
            # JPEG doesn't support RGBA, convert if needed
            if image.mode == "RGBA":
                image = image.convert("RGB")
            image.save(output, format="JPEG")

        return image

    def generate(
        self,
        prompt: str,
        output: str | Path,
        *,
        model: Model | None = None,
        aspect_ratio: AspectRatio | None = None,
        image_size: ImageSize | None = None,
        output_format: OutputFormat | None = None,
        transparent: bool = False,
        tolerance: int = 0,
        edge_tolerance: int = 0,
        google_search: bool = False,
        content: str | None = None,
        template: str | None = None,
        thinking_level: ThinkingLevel | None = None,
    ) -> tuple[Path, str | None]:
        """Generate an image from a text prompt.

        Args:
            prompt: Text description
            output: Output file path
            model: Override default model
            aspect_ratio: Output aspect ratio
            image_size: Output resolution
            output_format: Output format (png, jpg, webp); None takes it from the
                output path's extension (.png, .jpg/.jpeg, .webp), else jpg
            transparent: Transparent background (requires PNG): native alpha on
                Nano Banana 3, white-to-transparent conversion on other models
            tolerance: Color tolerance for white detection (0-255)
            edge_tolerance: Edge expansion tolerance (0 = disabled)
            google_search: Enable Google Search grounding
            content: Optional content description for .prompt sidecar
            template: Optional template text for .prompt sidecar
            thinking_level: minimal, medium or high (models in models.THINKING_LEVELS)

        Returns:
            Tuple of (output path, optional text response)

        Raises:
            ValueError: If transparent is True but format is not PNG
        """
        output_format = resolve_output_format(output, output_format)
        if transparent and output_format != "png":
            raise ValueError(
                f"Transparency requires PNG format, but got '{output_format}'. "
                "Use a .png output path or output_format='png' with transparent=True."
            )

        output = Path(output)
        used_model = model or self.model
        # Pro defaults to 2K when no explicit size was given (same cost as 1K)
        image_size = default_size_for_model(used_model, image_size)
        config = self._build_config(
            used_model, aspect_ratio, image_size, google_search, transparent, thinking_level
        )

        response = self.client.models.generate_content(
            model=used_model,
            contents=[prompt],
            config=config,
        )

        text, image = extract_text_and_image(response.parts)

        if image is None:
            raise RuntimeError("No image was generated. Check your prompt and try again.")

        self._save_image(
            image, output, output_format, used_model, transparent, tolerance, edge_tolerance
        )

        # Write .prompt sidecar file
        write_prompt_sidecar(
            output_path=str(output),
            prompt=prompt,
            model=used_model,
            aspect_ratio=aspect_ratio,
            image_size=image_size,
            output_format=output_format,
            transparent=transparent,
            tolerance=tolerance,
            edge_tolerance=edge_tolerance,
            content=content,
            template=template,
            thinking_level=thinking_level,
        )

        return output, text

    def edit(
        self,
        input_image: str | Path | Image.Image,
        instruction: str,
        output: str | Path,
        *,
        model: Model | None = None,
        aspect_ratio: AspectRatio | None = None,
        image_size: ImageSize | None = None,
        output_format: OutputFormat | None = None,
        transparent: bool = False,
        tolerance: int = 0,
        edge_tolerance: int = 0,
        thinking_level: ThinkingLevel | None = None,
    ) -> tuple[Path, str | None]:
        """Edit an existing image.

        Args:
            input_image: Input image (path or PIL Image)
            instruction: Edit instruction
            output: Output file path
            model: Override default model
            aspect_ratio: Output aspect ratio
            image_size: Output resolution
            output_format: Output format (png, jpg, webp); None takes it from the
                output path's extension (.png, .jpg/.jpeg, .webp), else jpg
            transparent: Transparent background (requires PNG): native alpha on
                Nano Banana 3, white-to-transparent conversion on other models
            tolerance: Color tolerance for white detection (0-255)
            edge_tolerance: Edge expansion tolerance (0 = disabled)
            thinking_level: minimal, medium or high (models in models.THINKING_LEVELS)

        Returns:
            Tuple of (output path, optional text response)

        Raises:
            ValueError: If transparent is True but format is not PNG
        """
        output_format = resolve_output_format(output, output_format)
        if transparent and output_format != "png":
            raise ValueError(
                f"Transparency requires PNG format, but got '{output_format}'. "
                "Use a .png output path or output_format='png' with transparent=True."
            )

        output = Path(output)
        used_model = model or self.model
        # Pro defaults to 2K when no explicit size was given (same cost as 1K)
        image_size = default_size_for_model(used_model, image_size)
        input_path_str = None

        if isinstance(input_image, (str, Path)):
            input_path_str = str(input_image)
            input_image = Image.open(input_image)

        # Read existing prompt metadata if available
        existing_metadata = None
        if input_path_str:
            existing_metadata = read_existing_prompt(input_path_str)

        config = self._build_config(
            used_model, aspect_ratio, image_size, False, transparent, thinking_level
        )

        response = self.client.models.generate_content(
            model=used_model,
            contents=[instruction, input_image],
            config=config,
        )

        text, image = extract_text_and_image(response.parts)

        if image is None:
            raise RuntimeError("No image was generated. Check your instruction and try again.")

        self._save_image(
            image, output, output_format, used_model, transparent, tolerance, edge_tolerance
        )

        # Write .prompt sidecar file with edit history
        write_edit_prompt_sidecar(
            output_path=str(output),
            instruction=instruction,
            model=used_model,
            aspect_ratio=aspect_ratio,
            image_size=image_size,
            output_format=output_format,
            transparent=transparent,
            tolerance=tolerance,
            edge_tolerance=edge_tolerance,
            input_path=input_path_str or "unknown",
            existing_metadata=existing_metadata,
            thinking_level=thinking_level,
        )

        return output, text

    def compose(
        self,
        instruction: str,
        images: list[str | Path | Image.Image],
        output: str | Path,
        *,
        model: Model | None = None,
        aspect_ratio: AspectRatio | None = None,
        image_size: ImageSize | None = None,
        output_format: OutputFormat | None = None,
        transparent: bool = False,
        tolerance: int = 0,
        edge_tolerance: int = 0,
        thinking_level: ThinkingLevel | None = None,
    ) -> tuple[Path, str | None]:
        """Compose multiple images into one.

        Args:
            instruction: Composition instruction
            images: List of input images (up to 14)
            output: Output file path
            model: Override default model (Pro recommended)
            aspect_ratio: Output aspect ratio
            image_size: Output resolution
            output_format: Output format (png, jpg, webp); None takes it from the
                output path's extension (.png, .jpg/.jpeg, .webp), else jpg
            transparent: Transparent background (requires PNG): native alpha on
                Nano Banana 3, white-to-transparent conversion on other models
            tolerance: Color tolerance for white detection (0-255)
            edge_tolerance: Edge expansion tolerance (0 = disabled)
            thinking_level: minimal, medium or high (models in models.THINKING_LEVELS)

        Returns:
            Tuple of (output path, optional text response)

        Raises:
            ValueError: If transparent is True but format is not PNG
        """
        output_format = resolve_output_format(output, output_format)
        if transparent and output_format != "png":
            raise ValueError(
                f"Transparency requires PNG format, but got '{output_format}'. "
                "Use a .png output path or output_format='png' with transparent=True."
            )

        output = Path(output)
        used_model = model or self.model
        # Pro defaults to 2K when no explicit size was given (same cost as 1K)
        image_size = default_size_for_model(used_model, image_size)

        # Load images and track paths
        loaded = []
        source_paths = []
        for img in images:
            if isinstance(img, (str, Path)):
                source_paths.append(str(img))
                loaded.append(Image.open(img))
            else:
                source_paths.append("inline_image")
                loaded.append(img)

        config = self._build_config(
            used_model, aspect_ratio, image_size, False, transparent, thinking_level
        )
        contents = [instruction] + loaded

        response = self.client.models.generate_content(
            model=used_model,
            contents=contents,
            config=config,
        )

        text, image = extract_text_and_image(response.parts)

        if image is None:
            raise RuntimeError("No image was generated.")

        self._save_image(
            image, output, output_format, used_model, transparent, tolerance, edge_tolerance
        )

        # Write .prompt sidecar file
        write_compose_prompt_sidecar(
            output_path=str(output),
            instruction=instruction,
            model=used_model,
            aspect_ratio=aspect_ratio,
            image_size=image_size,
            output_format=output_format,
            transparent=transparent,
            tolerance=tolerance,
            edge_tolerance=edge_tolerance,
            source_images=source_paths,
            thinking_level=thinking_level,
        )

        return output, text

    def chat(self) -> "ImageChat":
        """Start an interactive chat session for iterative refinement."""
        return ImageChat(self.client, self.model)


class ImageChat:
    """Multi-turn chat session for iterative image generation."""

    def __init__(self, client: genai.Client, model: Model):
        self.client = client
        self.model = model
        self._chat = self._create_chat()
        self.current_image: Image.Image | None = None

    def _create_chat(self):
        """Create a chat session (Pro 2K default; opaque Nano Banana 3 images)."""
        return self.client.chats.create(
            model=self.model,
            config=build_generate_config(
                self.model,
                image_size=default_size_for_model(self.model, None),
                background=background_for(self.model, transparent=False),
            ),
        )

    def send(
        self,
        message: str,
        image: Image.Image | str | Path | None = None,
    ) -> tuple[Image.Image | None, str | None]:
        """Send a message and optionally an image.

        Returns:
            Tuple of (generated image or None, text response or None)
        """
        contents = [message]
        if image:
            if isinstance(image, (str, Path)):
                image = Image.open(image)
            contents.append(image)

        response = self._chat.send_message(contents)

        text, img = extract_text_and_image(response.parts)
        if img is not None:
            self.current_image = img

        return img, text

    def reset(self):
        """Reset the chat session."""
        self._chat = self._create_chat()
        self.current_image = None
