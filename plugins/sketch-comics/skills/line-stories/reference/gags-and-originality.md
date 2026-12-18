# Writing line gags, and staying original

## How a single-line gag works

The world is one line. The character is made of it, walks on it, and depends on it, so
the comedy comes from the line misbehaving and from what the character makes of it:

- **The line fails:** it breaks open (`gap`), runs out (`end`), bends into an obstacle
  (`morph` a `wall` or a `pit`), or sinks under the character.
- **The line helps:** it becomes what the character needs (`morph` stairs, a ladder, a
  bridge), or a line-drawn hand (`hand: true`) draws a fix, sometimes the wrong one.
- **The character reacts:** stops, emotes (`?`, `!`), argues in scribble speech (`say`),
  tries something (`jump`, `climb`), succeeds or falls.

A gag has three beats: setup (the character walks, rises, starts a task), trouble (the
line does something), payoff (a fix, a twist, or a fall). Typical length: 8-20 seconds.
Leave a `wait` of about 0.5 s before the payoff so it lands.

Episodes chain gags as scenes. Give each scene one idea and change the background colour
between scenes, so the cut reads.

## Craft rules

- One actor per gag, two at most; a second actor is a foil (blocks the way, wants the
  same bridge).
- Speech is never readable: `say` draws scribble. Meaning comes from timing, posture
  (`pose` with `lean` and `look`), `emote` symbols and the action. Use `write` for a title,
  a sign or "The end", not for dialogue.
- Keep characters at least 60 px from the frame edges, and stage them on ground that
  exists; `animate` warns about actors left over a gap.
- A storyboard caption per beat (`caption` on the action that ends the beat) makes the
  storyboard read as a summary.

## Originality

The single continuous line, solid-colour backgrounds, the line breaking or turning into
things, and a hand that draws are general techniques and fine to use. One specific
animated character is protected (its creator died in 2007, so it stays protected in the
EU until the end of 2077), its rights are actively licensed, and its sound is recorded
music and a voice performance. Before delivering, check every output against this list:

1. **Original characters only.** Build characters from the body, hair, hat and nose
   options, and give each at least one of them (the renderer adds a `tuft` when none is
   set). Never draw a profile figure with a big nose walking on the line (the
   signature of the series this style comes from), and never name a character after it
   or its creator.
2. **No series names in the output.** Never put the series' or its creator's name into
   the drawing, `title`, `altText`, captions, file and folder names. The renderer rejects
   the character's and the creator's names in `title`, `altText`, captions and written
   text, and warns on "la linea" (also plain Italian for "the line"); it cannot check file and folder
   names, so keep those clean yourself. Describing the style
   as "in the style of La Linea" in conversation with the user is fine.
3. **No recreations.** Do not restage a known episode, opening or advertisement from the
   series, even with a new character.
4. **The hand stays a drawing.** The hand is the line-drawn hand from the renderer. Never
   replace it with a photographic or realistic hand, which is the series' own device.
5. **Silent.** The renderer makes silent video, and nothing is added to it: no music,
   voice or effects, original or not. In particular never the series' theme music, its
   gibberish voice recordings, or imitations of either.

If the user asks for any of 1-5, decline that part, say why in one sentence, and offer an
original version of the idea. Together, a line-drawn hand and a lone walking character
still recall the series; mention this once if the user says the animation is for
commercial use.
