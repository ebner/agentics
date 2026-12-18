# Raster route through gemini-imagegen

Read this only when the user wants something the vector renderer cannot draw: painterly
shading, textures, a detailed background, or a picture to sit alongside the stick figures.
The output is a raster image (PNG/JPG), not editable SVG, and each image is billed by
Google to the user's `GEMINI_API_KEY`. Offer the route with the number of images you
would generate, and generate only after the user agrees.

## Availability

This route needs the separate `gemini-imagegen` plugin. Check for it before offering it:

```bash
find ~/.claude -path '*/gemini-imagegen/scripts/run.sh' -print -quit 2>/dev/null
```

If this prints nothing, tell the user the route needs `/plugin install gemini-imagegen@agentics`
and stay with SVG. Follow that plugin's own SKILL.md for the commands; do not guess them.

## Prompt rules

- Describe the look in neutral words: "minimalist hand-drawn stick figures, black ink
  lines on white, no faces, hand-lettered text, lots of white space".
- Never put a comic's name, an artist's name or "in the style of <creator>" in the
  prompt, and never pass images of an existing comic as references. Both push the model
  toward reproducing that creator's work.
- Describe the characters with the cast's features (hair, hat, glasses), never with an
  existing character's description.
- A rendered sketch from this skill (`--png`) is a good reference image for composition.

## Checking the result

Read each generated image before delivering it. Reject and regenerate (at most twice per
image) when it contains a signature, logo, URL or creator name (image models invent
these), resembles an existing comic or character, or has unreadable lettering. The
originality rules 1-3 in `storytelling.md` apply to raster output as they do to SVG.
