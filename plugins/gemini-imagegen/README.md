# Gemini Image Generation Plugin

Image generation and editing using Google's Gemini API (Nano Banana 3, plus Nano Banana Pro for identity-preserving edits).

## Installation

```bash
/plugin marketplace add ebner/agentics
/plugin install gemini-imagegen@agentics
```

## Prerequisites

- `GEMINI_API_KEY` environment variable must be set (Nano Banana 3 is on Google's paid tier only)
- Python 3.10+ (for the generation scripts)
- Dependencies are auto-installed via virtual environment on first use

## Features

- Text-to-image generation (1K, 2K, 4K, and 8K on Nano Banana 3)
- Image editing with natural language instructions, optionally limited to a PNG mask
- Upscaling of existing images to 2K, 4K or 8K
- Identity/face-preserving style transfer and character consistency (Nano Banana Pro, auto-selected; defaults to 2K)
- SVG vector generation, and editable layered SVG with a PNG preview (Nano Banana 3)
- Layer decomposition, object cutouts, and depth / surface-normal / instance maps (Nano Banana 3)
- Multi-image composition
- Multi-turn interactive refinement
- Transparent PNGs: native alpha on Nano Banana 3, white-to-transparent conversion on other models
- Configurable thinking level (minimal, medium, high)
- Batch regeneration from `.prompt` sidecar files
- Aspect ratios from 1:8 to 8:1 (the 1:4, 4:1, 1:8 and 8:1 ratios are not available on Nano Banana Pro)
- Output formats: JPG, PNG, WebP

## Permissions

The skill invokes generation scripts via `bash .../run.sh`. To avoid repeated
permission prompts, add the following to `~/.claude/settings.json`:

```json
{
  "permissions": {
    "allow": [
      "Bash(find:*gemini-imagegen*)",
      "Bash(bash:*gemini-imagegen/scripts/run.sh*)"
    ]
  }
}
```

The first pattern permits the one-time script discovery (`find`), the second
permits all image generation/editing calls routed through `run.sh`.

## Usage

The skill triggers automatically when you ask Claude to generate or edit images.
You can also invoke it directly:

```
/gemini-imagegen Generate a teal lock icon
```

Or naturally: "generate an image of...", "create an illustration...", "edit this image..."

## License

MIT
