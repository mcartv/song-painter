# Follow mood

V4 enables **Follow mood** by default. Try Organic, Vocals + rhythm and Side by
side. Toggle it during playback to change upcoming strokes. Use New canvas and
restart the same track to compare with V3 behavior. The footer shows the current
estimate, not a verdict on the whole song.

![Melancholic and Serene above Tense and Euphoric](moods.jpg)

These four 50-second simulations share a melody, vocal envelope, seed and palette.
The top row uses slow pulses and lower energy. The bottom row has stronger,
faster pulses. The right column has brighter treble and less bass.

A decaying beat count, normalized energy and drops control stride, turns and
Organic ribbon width. Treble, bass and confidence-weighted pitch steer the
pigment between indigo, sea glass, crimson and gold. The selected palette
contributes a third of the tint. The two axes are smoothed over roughly
one to two seconds. Labels use separate thresholds to avoid rapid flicker.
Held notes keep a straight heading until a note change, syllable or boundary.
Geometric and Expressive keep their existing decorative forms.

This local heuristic does not read lyrics or infer personal feelings. A bright
sad song can register as upbeat. Mastering and loud percussion affect estimates.
There are no external calls, models or new dependencies. The per-point pigment
adds memory to the existing replay history.

Run npm test and npm run build. One Node run processing 5,400 synthetic frames
in Organic took about 69 ms for feature-to-mark generation alone. This excludes
audio extraction, canvas drawing, React and export. It is not a browser FPS test.
