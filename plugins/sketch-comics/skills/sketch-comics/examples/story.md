# The Migration

It started, as these things do, with a small database change. Ben had found a column called
`usr_nm_2` and decided the world deserved better.

```sketch
{ "name": "monday", "altText": "Ben proposes renaming one column; Ada is unconvinced.", "seed": 5, "panels": [ { "elements": [
  { "type": "figure", "who": "ben", "x": 110, "pose": "present" },
  { "type": "figure", "who": "ada", "x": 300, "facing": "left", "pose": "think" },
  { "type": "say", "by": "ben", "text": "It's just one column rename." },
  { "type": "say", "by": "ada", "text": "Famous last words." }
] } ] }
```

By Friday, nobody remembered what the column had been called, and the production database
had opinions about all three names.

```sketch
{ "name": "friday", "altText": "Late on Friday, Ben facepalms next to the server rack.", "caption": "Friday, 17:58", "seed": 6, "panels": [ { "elements": [
  { "type": "prop", "kind": "server", "x": 330 },
  { "type": "figure", "who": "ben", "x": 150, "pose": "facepalm" },
  { "type": "say", "by": "ben", "text": "Why does prod have three of them?" }
] } ] }
```
