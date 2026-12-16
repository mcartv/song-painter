# Song Painter V3

Choose **Vocals + rhythm** and **Side by side**, play a local track, then switch
Composition while paused to compare the same painting. Organic follows the vocal brush with layered
pigment, Geometric builds intersecting facets, and Expressive uses rough edges
and pigment flecks. Changing composition or symmetry replays the recorded marks.
Changing the source, seeking, or loading another file clears the canvas.

![Organic, Geometric and Expressive, top to bottom](composition-v3.jpg)

These examples use the same three-minute synthetic sequence of vocal and beat
features and the Aurora palette. They were rendered with the project's canvas
renderer. Recorded songs will produce different results.

## How it works

The live pen still follows sustained notes and changes direction on estimated
syllables and pitch intervals. Phrase starts sample branches from a common
center and prefer less occupied areas. Repeated pitch and energy combinations
recall a branch. New forms are recorded on individual points so a resize or
PNG export can replay them. Quieter beat accents are grouped, stronger ones
remain independent, and the interval between large forms increases over time.

The opening and ending use elapsed time and playback progress. Fast and slow
energy averages and detected drops guide the intervening passages. These are
artistic estimates. The engine cannot identify lyrics, isolate stems, or
reliably label a verse or chorus. V2's live timing and long-track journal
limitations still apply. Very dense tracks or radial modes can overlap heavily.
All processing stays local. No new runtime dependency or API key is needed.

## Checks

Run `npm ci`, `npm test`, `npm run build` and `npm run dev`.
Tests cover silence, density, repeatable geometry, grouped beats, drops, and
the ending alongside the existing playback feature and brush tests. The browser
smoke test used a generated WAV in headless Chromium. Audition your own tracks
to judge musical accuracy and visual balance.

### Progressive strokes

In Organic, every broad stroke starts at a point. The brush widens with vocal
pressure and a brief beat boost. Each new sample connects to the previous one,
so a sustained note extends a straight stroke until a turn or canvas boundary.
The ribbon stops immediately in vocal gaps. Beat accents can still appear.
Switching styles retains the pen widths and the other styles’ timed passes.

This silent five-second demo uses simulated pitches and a final vocal gap.

![Organic brush following four notes](organic-brush.gif)

In Geometric and Expressive, large forms grow over playback time, with faster passes on drops. Their
bristles and pigment layers start at slightly different times. A form can
finish across a short vocal gap. Pausing freezes it, and changing style,
resizing or exporting replays only the portions already painted. A song
ending mid-stroke leaves the last stroke unfinished. Small beat accents
remain immediate. The journal stores one extra entry per active form per
analysis update, increasing the work for replay and export on long tracks.

The same simulated sustained note is shown at three points in playback.
Rows show Organic, Geometric and Expressive.

![Early, middle and late brush passes](progressive-strokes.png)
