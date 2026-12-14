import { describe, expect, it } from 'vitest'
import { analyzeTrackDsp } from './vocalDsp'

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid]
}

describe('analyzeTrackDsp', () => {
  it('separates silence from a center-panned 440 Hz vocal tone and tracks pitch accurately', () => {
    const sampleRate = 44100
    const seconds = 3
    const total = sampleRate * seconds
    const left = new Float32Array(total)
    const right = new Float32Array(total)

    const startSample = sampleRate // 1s silence, 2s 440 Hz tone (MIDI 69)
    for (let i = startSample; i < total; i++) {
      const sample = 0.5 * Math.sin((2 * Math.PI * 440 * (i - startSample)) / sampleRate)
      left[i] = sample
      right[i] = sample
    }

    const result = analyzeTrackDsp(left, right, sampleRate)
    expect(result.framesPerSecond).toBe(50)
    expect(result.levels.length).toBeGreaterThan(140)

    const silentFrames = result.levels.slice(5, 40)
    const maxSilent = Math.max(...silentFrames)
    expect(maxSilent).toBeLessThan(0.1)

    const voicedFrames = result.levels.slice(65, 140)
    const avgVoiced =
      voicedFrames.reduce((sum, val) => sum + val, 0) / voicedFrames.length
    expect(avgVoiced).toBeGreaterThan(0.6)

    const detectedPitches = Array.from(result.pitches.slice(65, 140)).filter(
      (p) => p > 0,
    )
    expect(detectedPitches.length).toBeGreaterThan(30)

    const medPitch = median(detectedPitches)
    expect(Math.abs(medPitch - 69)).toBeLessThanOrEqual(1.5)
  })

  it('rejects wide anti-phase stereo accompaniment from vocal levels', () => {
    const sampleRate = 44100
    const total = sampleRate * 2
    const left = new Float32Array(total)
    const right = new Float32Array(total)

    // First second: center-panned 440 Hz vocal
    for (let i = 0; i < sampleRate; i++) {
      const s = 0.5 * Math.sin((2 * Math.PI * 440 * i) / sampleRate)
      left[i] = s
      right[i] = s
    }

    // Second second: anti-phase (wide stereo) 440 Hz signal
    for (let i = sampleRate; i < total; i++) {
      const s = 0.5 * Math.sin((2 * Math.PI * 440 * (i - sampleRate)) / sampleRate)
      left[i] = s
      right[i] = -s
    }

    const result = analyzeTrackDsp(left, right, sampleRate)
    const centerVocalAvg =
      Array.from(result.levels.slice(10, 40)).reduce((a, b) => a + b, 0) / 30
    const sideVocalAvg =
      Array.from(result.levels.slice(60, 90)).reduce((a, b) => a + b, 0) / 30
    const sideMusicAvg =
      Array.from(result.musicLevels.slice(60, 90)).reduce((a, b) => a + b, 0) / 30

    expect(centerVocalAvg).toBeGreaterThan(0.6)
    expect(sideVocalAvg).toBeLessThan(0.15)
    expect(sideMusicAvg).toBeGreaterThan(0.6)
  })

  it('processes 5 seconds of 44.1 kHz stereo audio in under 1 second', () => {
    const sampleRate = 44100
    const total = sampleRate * 5
    const left = new Float32Array(total)
    const right = new Float32Array(total)

    for (let i = 0; i < total; i++) {
      const v = 0.4 * Math.sin((2 * Math.PI * 330 * i) / sampleRate)
      left[i] = v
      right[i] = v * 0.9
    }

    const t0 = performance.now()
    const result = analyzeTrackDsp(left, right, sampleRate)
    const elapsedMs = performance.now() - t0

    expect(result.levels.length).toBeGreaterThan(240)
    expect(elapsedMs).toBeLessThan(1000)
  })
})
