# Direct Gemini API Patterns (google-genai SDK)

Fallback patterns for when the CLI scripts cannot be used (custom pipelines,
Google Search grounding, embedding in other Python code). Always prefer the
CLI scripts in `scripts/` — they handle venv setup, sidecar files, and
transparency automatically.

## Core API Pattern

```python
import os
from google import genai
from google.genai import types

# v1beta serves the preview models and Nano Banana 3's background, task and
# image_metadata fields; google-genai 3.x otherwise defaults to v1
client = genai.Client(
    api_key=os.environ["GEMINI_API_KEY"], http_options={"api_version": "v1beta"}
)

# Basic generation (1K, 1:1 - defaults)
response = client.models.generate_content(
    model="gemini-nano-banana-3",
    contents=["Your prompt here"],
    config=types.GenerateContentConfig(
        response_modalities=['TEXT', 'IMAGE'],
    ),
)

for part in response.parts:
    if part.text:
        print(part.text)
    elif part.inline_data:
        image = part.as_image()
        image.save("output.jpg")
```

**Thought parts (`gemini-nano-banana-3`, `gemini-nano-banana-2.1`, `gemini-3-pro-image`):** all are
thinking models and can return interleaved thought text/images in `response.parts`, marked
with `part.thought == True`. Skip them when extracting output:

```python
for part in response.parts:
    if getattr(part, "thought", None):
        continue  # interim reasoning, not the final output
    if part.text:
        print(part.text)
    elif part.inline_data:
        image = part.as_image()
```

## Custom Resolution & Aspect Ratio

```python
from google.genai import types

response = client.models.generate_content(
    model="gemini-nano-banana-3",
    contents=[prompt],
    config=types.GenerateContentConfig(
        response_modalities=['TEXT', 'IMAGE'],
        image_config=types.ImageConfig(
            aspect_ratio="16:9",  # Wide format
            image_size="2K"       # Higher resolution
        ),
    )
)
```

## Nano Banana 3 Request Fields

Requires google-genai 3.8 or later. Send these fields only to `gemini-nano-banana-3`;
`scripts/models.py` (`build_generate_config`, `image_part`) enforces that.

```python
config = types.GenerateContentConfig(
    response_modalities=['TEXT', 'IMAGE'],
    image_config=types.ImageConfig(
        image_size="8K",            # 1K, 2K, 4K, 8K
        aspect_ratio="8:1",         # also 1:4, 4:1, 1:8
        background="TRANSPARENT",   # AUTO (API default), TRANSPARENT, OPAQUE
        # task="UPSCALE" (image-only input, no aspect_ratio) or task="SVG_LAYERING"
    ),
    thinking_config=types.ThinkingConfig(thinking_level="HIGH"),  # MINIMAL, MEDIUM, HIGH
)

# Hard-mask edit: tag the base image and a same-size binary PNG mask
contents = [
    types.Part(inline_data=types.Blob(data=base_bytes, mime_type="image/png"),
               image_metadata=types.ImageMetadata(reference_type="BASE_IMAGE")),
    types.Part(inline_data=types.Blob(data=mask_bytes, mime_type="image/png"),
               image_metadata=types.ImageMetadata(reference_type="MASK")),
    "Replace the mug inside the masked area with a terracotta mug",
]
```

Layer decomposition, segmentation and layered SVG return several parts: iterate
over every non-thought `inline_data` part. A layered SVG arrives as an
`image/svg+xml` part; write its `inline_data.data` bytes directly, because
`part.as_image()` cannot open it.

## Editing Images

Pass existing images with text prompts:

```python
from PIL import Image

img = Image.open("input.png")
response = client.models.generate_content(
    model="gemini-nano-banana-3",
    contents=["Add a sunset to this scene", img],
    config=types.GenerateContentConfig(
        response_modalities=['TEXT', 'IMAGE'],
    ),
)
```

## Multi-Turn Refinement

Use chat for iterative editing:

```python
from google.genai import types

chat = client.chats.create(
    model="gemini-nano-banana-3",
    config=types.GenerateContentConfig(response_modalities=['TEXT', 'IMAGE'])
)

response = chat.send_message("Create a logo for 'Acme Corp'")
# Save first image...

response = chat.send_message("Make the text bolder and add a blue gradient")
# Save refined image...
```

## Advanced Features

### Google Search Grounding

Generate images based on real-time data (Nano Banana 3, Nano Banana 2.1 and Pro):

```python
response = client.models.generate_content(
    model="gemini-3-pro-image",
    contents=["Visualize today's weather in Tokyo as an infographic"],
    config=types.GenerateContentConfig(
        response_modalities=['TEXT', 'IMAGE'],
        tools=[{"google_search": {}}]
    )
)
```

### Multiple Reference Images (Up to 14)

Combine elements from multiple sources. Use `gemini-3-pro-image` when the
people in the reference images must stay recognizable:

```python
response = client.models.generate_content(
    model="gemini-3-pro-image",
    contents=[
        "Create a group photo of these people in an office",
        Image.open("person1.png"),
        Image.open("person2.png"),
        Image.open("person3.png"),
    ],
    config=types.GenerateContentConfig(
        response_modalities=['TEXT', 'IMAGE'],
    ),
)
```
