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
music when vocal confidence falls. After 150 ms of backing, beats can turn
the brush. A later beat can start another phrase after 2.8 seconds, with
a 4.8-second limit during continuous backing. Gesture folds backing accents
into the brush instead of scattering dots. Silence stops the brush.
Use Vocals for strict vocal gating. Dense instrumental sounds can still be
mistaken for vocals, and the fallback cannot separate stems.

## Beat movement

![Seven simulated hits over a held pitch, cropped from the canvas](rhythm.gif)

In Vocals + rhythm and Music, each detected attack briefly lifts the pen and
returns it to its melodic path over about 123 ms. Drops get a larger movement.
At the top edge the pulse turns inward. Vocals alone retains straight sustains.
Quick attacks can retrigger after 90 ms, with stricter spectral filtering for
close hits. Sustained bass does not repeatedly trigger the effect. Background
tabs, slow frames and overlapping sounds may hide or add transients.
The silent example uses seven simulated beat events. The analyzer test uses
a held tone and seven bass attacks including three spaced 133 ms apart.
