# Experimental real-time Song Painter V2

## Try it locally

```sh
git fetch origin
git switch experimental/realtime-song-painter-v2
npm ci
npm run dev
```

Upload a supported local audio file, press Play, and leave the source set to
**Vocals + rhythm**. Start with the Paintbrush and Side by side mirror modes.
Try a song with long sustained vocals, then a fast rhythmic song. Change
sensitivity if the vocal is too quiet or instruments are triggering strokes.
Vocals mode suppresses beat accents; Music / accompaniment responds to overall
energy and percussion instead of pitch. Palette, intensity, all six mirror
modes, New canvas and PNG export remain available.

## Implementation

- Playback connects to a native Web Audio AnalyserNode. There is no second audio
  decode, full-song preprocessing gate, upload, server, AI API, or new package.
- The analyser provides waveform and FFT data; a reusable, bounded YIN-like
  pitch detector estimates a prominent fundamental, while adaptive spectral flux,
  bass and energy envelopes detect transients and probable drops. Features are
  sampled at roughly 30 Hz against the audio element's currentTime.
- A held vocal moves the brush along a straight heading. Onsets and meaningful
  pitch changes turn the brush; brief gaps are tolerated and silence lifts it.
  Pitch biases the starting height and palette, while level controls pressure
  and speed. Boundary reflection keeps sustained strokes inside the composition.
- Seeded phrase placement and a small occupancy grid distribute origins, reserve
  bilateral mirrored regions and limit repeated central clustering. Brush
  bristles remain stable, and beat/drop fans add contrasting geometric accents
  without interrupting the active vocal. The filename and file size seed
  placement; this is not a full acoustic fingerprint.
- The canvas retains its pixels and draws only new segments directly into the
  display context. Preview DPR is capped at 1.5. A chronological journal
  preserves compositing order during mirror changes, resize and PNG replay.
  Export can still render higher resolution.
- Unused neural-runtime dependencies and the unused public ONNX WASM asset were
  removed from the experimental branch. The old offline DSP files remain for
  reference and their existing tests.

## Limitations

This is mixed-track DSP, not source separation or speech recognition. A centered
instrument can be mistaken for a voice; harmony, distortion, heavy bass, and
quiet consonants can reduce pitch/syllable accuracy. Beat/drop detection is
heuristic; it does not infer a complete tempo grid or musical structure.
Live analysis is intentionally lightweight and frame-timing-dependent. It
does not promise identical pixels on every playback or device. Background
tabs can throttle rendering; missed audio is not fabricated. Seeking, changing
the source mode or uploading a new file clears the canvas; pausing retains it.
Very long tracks and high-resolution export still accumulate segment history,
and complex radial modes draw more copies. No optional AI isolation, motif
recognition, or offline feature cache is included in this version.

## Validation

- `npm run build` passed.
- `npm test` passed 19 tests across five test files, including new synthetic
  pitch, silence, transient/retrigger, sustain, turn, accent and occupancy tests.
- A focused synthetic test took 95.9 ms for 300 feature frames (10 seconds of
  simulated playback, about 0.32 ms/frame) on the development environment.
  The test supplies simulated waveform and FFT arrays; this is not a real-browser
  end-to-end latency or FPS benchmark.
- Real-browser listening and visual quality testing are still needed. Test
  vocals, instrumental tracks, a strong beat drop, pause/resume, seek, upload
  replacement, mirror switching, resizing, and PNG export on your machine.
