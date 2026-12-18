# Writing the comic

The sections on style, gags and stories are for comics and stories. The "Originality"
section applies to every output, charts and diagrams included.

## The minimalist stick-figure style

- Plain figures with no faces: pose, position and props carry the emotion. A figure who
  facepalms, slumps or throws up both arms says more than a described expression.
- Black lines on white. Use colour only when it carries meaning: one highlighted bar, a
  red line on a chart.
- Few words, set in hand lettering, without speech balloons: dialogue floats above the
  speaker with a short tail.
- Empty space is fine. A panel with two figures and two lines of dialogue is the norm.
- Charts and diagrams are drawn in the same hand, with annotations pointing at the
  interesting part instead of legends and grid lines.

## Shaping a gag or a strip

- **One idea per comic.** State it to yourself in one sentence before drawing.
- **Beats:** a single panel holds setup and punchline at once (often the punchline is the
  caption or the second speaker). Three panels: setup, development, punchline. Four:
  setup, development, turn, punchline, or a fourth "beat" panel with no words for timing.
- **Punchline last:** in the final panel, and in that panel's last line of dialogue.
- **Dialogue:** at most 20 words per `say`; at most 3 `say` elements per panel.
  Split a longer exchange across panels.
- **Show, don't tell:** if the narration says "Ada is frustrated", cut it and use
  `facepalm`.
- **Consistency:** the same character keeps the same features in every panel: use the
  cast file or give the figure the same keys each time.
- **Staging:** speakers face each other (`facing`), the first speaker stands on the left,
  and figures keep their positions between panels unless they move on purpose.

## Long-form stories

Alternate prose and sketches; a sketch earns its place when it shows something the prose
can't (a situation, a reaction, a chart). One sketch per 150-300 words of prose is a good
rate. Keep sketches small (one or two panels) so the text stays the main thread.

## Originality

Making new comics in a minimalist stick-figure style is fine. Copying someone's specific
work is not. Before delivering any output, check it against this list:

1. **No recreations.** Do not redraw an existing comic, chart, diagram or table, its
   joke, its layout or its dialogue, even with changed names or details.
2. **No existing characters.** Invent the cast. Generic features (bald, bun, ponytail,
   beanie) are fine; do not pair them with an existing character's name, role or
   personality, and do not draw berets or black brimmed hats with free-drawing elements
   (the figure vocabulary leaves them out on purpose). The renderer rejects the best-known
   character names and warns on a few common first names that are also character names.
3. **No names in the output.** Never put a comic's or creator's name, signature, logo or
   URL into the output: the drawing, `title`, `caption`, `altText`, file and folder
   names, or story text, and never describe the output as being "by" or "from" another
   creator. Describing the style as "xkcd-like" in conversation with the user is fine.
4. **Bundled lettering only.** SVG output is lettered only in the bundled Stickfolk Sans.
   Never add or reference another font, in particular the xkcd fonts from
   ipython/xkcd-font (licensed CC BY-NC, which rules out commercial use); the skill keeps
   to its one bundled font. Raster images
   from the gemini-imagegen route draw their own lettering; rule 4 does not apply to
   them, rules 1-3 do.

If the user asks for any of 1-4, decline that part, say why in one sentence, and offer an
original take on the same idea.
