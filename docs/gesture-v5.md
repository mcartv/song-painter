# Gesture and Echo

Start a track with Follow mood, Gesture, Paintbrush, Vocals + rhythm and Echo.
Echo adds a smaller offset reflection. Choose Side by side for exact symmetry.
For the previous look, select Organic and Side by side before starting a track.
Switching composition repaints stored paths. It cannot reconstruct where a
different strategy would have placed an earlier phrase. Restart to compare paths.

![Gesture samples](gesture-v5.jpg)
![Same samples in grayscale](gesture-gray.jpg)

These are four 270-second simulations using a shared melody, seed and palette.
From left to right the top row uses quiet dark and quiet bright mixes. The
bottom row uses energetic bass-heavy and energetic bright mixes. Each uses 30
updates per second, with 2.5-second repeating phrases and a short rest.
These are synthetic inputs, not recordings or measured emotional responses.

The four broad mood labels are retained. Continuous energy and brightness
select six brush behaviors. Dark quiet phrases descend, mid-tone phrases move
laterally, light phrases climb. Higher energy can produce fragmented lines,
heavy diagonals or radiating strokes. Pitch, bass and treble at the first
four phrase attacks influence placement alongside the existing file seed.
This is a visual variation mechanism, not a stable audio identifier.
Live bristles and flecks are procedural marks. No physical fluid solver,
lyrics analysis, external service or extra browser dependency is used.

New starts follow the current intent. Direction changes still require pitch
or syllable events or an edge reflection. Refrains favor strong marks.
The likelihood of heavy strokes decreases with phrase count. Endings add
thin highlights. Long tracks can still get dense. History grows with playback.

## Checks

Run npm ci, npm test, npm run build and npm run dev. A generated WAV was
checked in Chromium for stroke growth, pause, toggling, composition changes,
radial mirroring and PNG export. A separate Node canvas run at 900 by 450 with
8,100 synthetic updates, 312 marks and Echo measured 0.53 ms at the 95th
percentile for advancing and submitting drawing commands, including rests.
The live and replay PNGs were identical. This one run excludes audio analysis,
display, React and export time. It is not a browser frame-rate guarantee.

## Instrumental passages in Vocals + rhythm

![Same 62 seconds with accent-only behavior above and accompaniment strokes below](ensemble-v5.jpg)

This comparison uses simulated beats and audio levels with no detected pitch,
Gesture, Paintbrush, Follow mood, no mirror and 65% intensity. The earlier
logic counted small beat accents as strokes. Ensemble now follows audible
music when vocal confidence falls. During a long backing passage the brush can
lift between beats after 2.8 seconds. Gesture uses turns instead of scattered
beat accents. Silence stops the brush. Use Vocals for strict vocal gating.
The fallback cannot separate stems.

## Beat movement

![Simulated hits and a drop over a held pitch](rhythm.gif)

In Vocals + rhythm and Music, each detected beat can change the pen's heading.
The next samples keep that direction until the next musical event or edge.
Beat spacing, strength and a seeded random choice control the turn. A drop
or a change in spacing can also start a fresh mark in a less occupied area.
The brush lifts before moving. Its next mark grows from a single point.
Jumps are spaced at least 1.05 seconds apart to keep quick fills together.
On a steady beat a mark needs two seconds before an ordinary hit can move it.
Vocals alone preserves straight sustained notes and syllable turns.

The silent preview uses synthetic events. The analyzer test uses a held tone
and seven bass attacks including three spaced 133 ms apart. Close attacks
can retrigger after 90 ms. Dense mixes and skipped frames can hide hits or
create false triggers. The stored points replay exactly, but live analysis
can vary between runs.
