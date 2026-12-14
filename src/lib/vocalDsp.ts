export interface VocalDspResult {
  levels: Float32Array
  pitches: Float32Array
  musicLevels: Float32Array
  framesPerSecond: number
}

const FPS = 50
const TARGET_RATE = 11025
const FFT_SIZE = 1024
const PITCH_MIN_HZ = 85
const PITCH_MAX_HZ = 950

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value))

interface FftTables {
  hann: Float32Array
  bitReverse: Uint16Array
  cosTable: Float32Array
  sinTable: Float32Array
}

let cachedTables: FftTables | null = null

function getFftTables(): FftTables {
  if (cachedTables) return cachedTables

  const hann = new Float32Array(FFT_SIZE)
  for (let i = 0; i < FFT_SIZE; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1)))
  }

  const bits = Math.log2(FFT_SIZE)
  const bitReverse = new Uint16Array(FFT_SIZE)
  for (let i = 0; i < FFT_SIZE; i++) {
    let reversed = 0
    for (let b = 0; b < bits; b++) {
      if ((i >>> b) & 1) {
        reversed |= 1 << (bits - 1 - b)
      }
    }
    bitReverse[i] = reversed
  }

  const half = FFT_SIZE >>> 1
  const cosTable = new Float32Array(half)
  const sinTable = new Float32Array(half)
  for (let i = 0; i < half; i++) {
    const angle = (-2 * Math.PI * i) / FFT_SIZE
    cosTable[i] = Math.cos(angle)
    sinTable[i] = Math.sin(angle)
  }

  cachedTables = { hann, bitReverse, cosTable, sinTable }
  return cachedTables
}

function fftInPlace(
  real: Float32Array,
  imag: Float32Array,
  tables: FftTables,
) {
  const { bitReverse, cosTable, sinTable } = tables

  for (let i = 0; i < FFT_SIZE; i++) {
    const j = bitReverse[i]
    if (i < j) {
      const tr = real[i]
      const ti = imag[i]
      real[i] = real[j]
      imag[i] = imag[j]
      real[j] = tr
      imag[j] = ti
    }
  }

  for (let size = 2; size <= FFT_SIZE; size <<= 1) {
    const halfSize = size >>> 1
    const step = FFT_SIZE / size

    for (let start = 0; start < FFT_SIZE; start += size) {
      for (let k = 0; k < halfSize; k++) {
        const twiddleIndex = k * step
        const cos = cosTable[twiddleIndex]
        const sin = sinTable[twiddleIndex]

        const even = start + k
        const odd = even + halfSize

        const oddReal = real[odd]
        const oddImag = imag[odd]

        const tReal = oddReal * cos - oddImag * sin
        const tImag = oddReal * sin + oddImag * cos

        real[odd] = real[even] - tReal
        imag[odd] = imag[even] - tImag
        real[even] += tReal
        imag[even] += tImag
      }
    }
  }
}

function applyBandpass(
  input: Float32Array,
  sampleRate: number,
  lowHz: number,
  highHz: number,
): Float32Array {
  const output = new Float32Array(input.length)
  if (input.length === 0 || sampleRate <= 0) return output

  const f0 = Math.sqrt(lowHz * highHz)
  const q = 0.65
  const w0 = (2 * Math.PI * f0) / sampleRate
  const alpha = Math.sin(w0) / (2 * q)

  const a0 = 1 + alpha
  const b0 = alpha / a0
  const b1 = 0
  const b2 = -alpha / a0
  const a1 = (-2 * Math.cos(w0)) / a0
  const a2 = (1 - alpha) / a0

  let x1 = 0
  let x2 = 0
  let y1 = 0
  let y2 = 0

  for (let i = 0; i < input.length; i++) {
    const x0 = input[i]
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
    output[i] = y0
    x2 = x1
    x1 = x0
    y2 = y1
    y1 = y0
  }

  return output
}

function normalizeTimeline(raw: Float32Array): Float32Array {
  const out = new Float32Array(raw.length)
  if (raw.length === 0) return out

  const sorted = Float32Array.from(raw)
  sorted.sort()

  const floor = sorted[Math.floor((sorted.length - 1) * 0.15)]
  const peak = sorted[Math.floor((sorted.length - 1) * 0.97)]

  if (peak < 1e-5) {
    return out
  }

  const range = Math.max(1e-5, peak - floor)
  let prev = 0

  for (let i = 0; i < raw.length; i++) {
    const norm = clamp((raw[i] - floor) / range, 0, 1)
    const coeff = norm >= prev ? 0.55 : 0.25
    prev += (norm - prev) * coeff
    out[i] = prev
  }

  return out
}

function estimatePitchTimeline(
  vocalBand: Float32Array,
  sampleRate: number,
  levels: Float32Array,
  onProgress?: (progress: number) => void,
): Float32Array {
  const pitches = new Float32Array(levels.length)
  if (vocalBand.length === 0 || levels.length === 0 || sampleRate <= 0) {
    return pitches
  }

  const hop = sampleRate / FPS
  const windowSize = 384
  const lowLag = Math.max(4, Math.floor(sampleRate / PITCH_MAX_HZ))
  const highLag = Math.min(160, Math.ceil(sampleRate / PITCH_MIN_HZ))
  const maxStart = vocalBand.length - (windowSize + highLag)

  if (maxStart <= 0 || lowLag >= highLag) {
    return pitches
  }

  const diff = new Float32Array(highLag + 1)
  const cmnd = new Float32Array(highLag + 1)
  let lastMidi = 0
  let pendingJumpMidi = 0
  let pendingJumpCount = 0
  let lastReported = 75

  for (let frame = 0; frame < levels.length; frame += 2) {
    if (onProgress) {
      const pct = Math.min(99, 75 + Math.floor((frame / levels.length) * 24))
      if (pct > lastReported) {
        lastReported = pct
        onProgress(pct)
      }
    }

    if (levels[frame] < 0.12) {
      lastMidi = 0
      pendingJumpCount = 0
      continue
    }

    const start = Math.min(maxStart, Math.floor(frame * hop))
    let energy = 0
    for (let j = 0; j < windowSize; j++) {
      const s = vocalBand[start + j]
      energy += s * s
    }
    if (energy / windowSize < 1e-7) {
      lastMidi = 0
      pendingJumpCount = 0
      continue
    }

    diff[0] = 0
    cmnd[0] = 1
    let cumulative = 0

    for (let lag = 1; lag <= highLag; lag++) {
      let sum = 0
      for (let j = 0; j < windowSize; j++) {
        const d = vocalBand[start + j] - vocalBand[start + j + lag]
        sum += d * d
      }
      diff[lag] = sum
      cumulative += sum
      cmnd[lag] = cumulative > 0 ? (sum * lag) / cumulative : 1
    }

    let bestLag = 0
    let bestScore = 1

    // Prefer the first clear YIN dip below threshold to avoid subharmonic octaves.
    for (let lag = lowLag; lag <= highLag; lag++) {
      const score = cmnd[lag]
      if (score < 0.16) {
        while (lag + 1 <= highLag && cmnd[lag + 1] < cmnd[lag]) {
          lag++
        }
        bestLag = lag
        bestScore = cmnd[lag]
        break
      }
      if (score < bestScore) {
        bestScore = score
        bestLag = lag
      }
    }

    if (bestLag === 0 || bestScore > 0.24) {
      lastMidi = 0
      pendingJumpCount = 0
      continue
    }

    // Parabolic interpolation around bestLag for smoother pitch contours.
    let refinedLag = bestLag
    if (bestLag > lowLag && bestLag < highLag) {
      const prev = cmnd[bestLag - 1]
      const curr = cmnd[bestLag]
      const next = cmnd[bestLag + 1]
      const denom = 2 * (2 * curr - prev - next)
      if (Math.abs(denom) > 1e-7) {
        refinedLag += clamp((prev - next) / denom, -0.5, 0.5)
      }
    }

    const hz = sampleRate / refinedLag
    const midi = 69 + 12 * Math.log2(hz / 440)

    if (!Number.isFinite(midi) || midi < 36 || midi > 88) {
      lastMidi = 0
      pendingJumpCount = 0
      continue
    }

    if (lastMidi > 0 && Math.abs(midi - lastMidi) > 9) {
      if (Math.abs(midi - pendingJumpMidi) < 3) {
        pendingJumpCount++
      } else {
        pendingJumpMidi = midi
        pendingJumpCount = 1
      }

      if (pendingJumpCount < 2) {
        continue
      }
    }

    pendingJumpCount = 0
    lastMidi = midi
    pitches[frame] = midi
    if (frame + 1 < pitches.length) {
      pitches[frame + 1] = midi
    }
  }

  return pitches
}

export function analyzeTrackDsp(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  onProgress?: (progress: number) => void,
): VocalDspResult {
  const sampleCount = Math.min(left.length, right.length)
  if (sampleCount === 0 || sampleRate <= 0) {
    onProgress?.(100)
    return {
      levels: new Float32Array(0),
      pitches: new Float32Array(0),
      musicLevels: new Float32Array(0),
      framesPerSecond: FPS,
    }
  }

  const downsample = Math.max(1, Math.round(sampleRate / TARGET_RATE))
  const effectiveRate = sampleRate / downsample
  const downLength = Math.floor(sampleCount / downsample)

  if (downLength === 0) {
    onProgress?.(100)
    return {
      levels: new Float32Array(0),
      pitches: new Float32Array(0),
      musicLevels: new Float32Array(0),
      framesPerSecond: FPS,
    }
  }

  const mid = new Float32Array(downLength)
  const side = new Float32Array(downLength)
  let midEnergy = 0
  let sideEnergy = 0

  for (let i = 0; i < downLength; i++) {
    const base = i * downsample
    let sumL = 0
    let sumR = 0
    for (let j = 0; j < downsample; j++) {
      sumL += left[base + j]
      sumR += right[base + j]
    }
    const avgL = sumL / downsample
    const avgR = sumR / downsample
    const m = 0.5 * (avgL + avgR)
    const s = 0.5 * (avgL - avgR)
    mid[i] = m
    side[i] = s
    midEnergy += m * m
    sideEnergy += s * s
  }

  const isStereo = sideEnergy > midEnergy * 0.001
  const vocalBand = applyBandpass(mid, effectiveRate, 150, 2600)

  const hop = effectiveRate / FPS
  const frameCount = Math.max(1, Math.ceil(downLength / hop))
  const rawVocal = new Float32Array(frameCount)
  const rawMusic = new Float32Array(frameCount)

  const tables = getFftTables()
  const midReal = new Float32Array(FFT_SIZE)
  const midImag = new Float32Array(FFT_SIZE)
  const sideReal = new Float32Array(FFT_SIZE)
  const sideImag = new Float32Array(FFT_SIZE)

  const binHz = effectiveRate / FFT_SIZE
  const halfBins = FFT_SIZE >>> 1
  const halfWindow = FFT_SIZE >>> 1
  let lastReported = -1

  for (let f = 0; f < frameCount; f++) {
    if (onProgress) {
      const pct = Math.min(74, Math.floor((f / frameCount) * 75))
      if (pct > lastReported) {
        lastReported = pct
        onProgress(pct)
      }
    }

    const center = Math.floor(f * hop)
    const start = center - halfWindow

    for (let i = 0; i < FFT_SIZE; i++) {
      const idx = start + i
      const w = tables.hann[i]
      if (idx >= 0 && idx < downLength) {
        midReal[i] = mid[idx] * w
        sideReal[i] = isStereo ? side[idx] * w : 0
      } else {
        midReal[i] = 0
        sideReal[i] = 0
      }
      midImag[i] = 0
      sideImag[i] = 0
    }

    fftInPlace(midReal, midImag, tables)
    if (isStereo) {
      fftInPlace(sideReal, sideImag, tables)
    }

    let vocalEnergy = 0
    let musicEnergy = 0
    let logSum = 0
    let arithSum = 0
    let flatBins = 0

    for (let bin = 1; bin < halfBins; bin++) {
      const hz = bin * binHz
      const mr = midReal[bin]
      const mi = midImag[bin]
      const m2 = mr * mr + mi * mi

      const sr = isStereo ? sideReal[bin] : 0
      const si = isStereo ? sideImag[bin] : 0
      const s2 = sr * sr + si * si

      if (hz >= 30 && hz < 160) {
        musicEnergy += m2
      }

      if (isStereo && hz >= 80 && hz <= 5000) {
        musicEnergy += s2
      }

      if (hz >= 160 && hz <= 3600) {
        let bandWeight = 1
        if (hz < 280) {
          bandWeight = (hz - 160) / (280 - 160)
        } else if (hz > 2800) {
          bandWeight = (3600 - hz) / (3600 - 2800)
        }

        const total = m2 + s2 + 1e-12
        const centerMask = isStereo
          ? Math.pow(Math.max(0, (m2 - 0.85 * s2) / total), 1.25)
          : 1

        vocalEnergy += m2 * bandWeight * centerMask

        if (isStereo) {
          musicEnergy += (s2 / total) * m2
        }
      } else if (hz > 3600 && hz <= 5500) {
        musicEnergy += m2
      }

      if (hz >= 220 && hz <= 3200) {
        const power = m2 + 1e-12
        logSum += Math.log(power)
        arithSum += power
        flatBins++
      }
    }

    let tonality = 1
    if (flatBins > 0 && arithSum > 0) {
      const geoMean = Math.exp(logSum / flatBins)
      const arithMean = arithSum / flatBins
      const flatness = geoMean / arithMean
      tonality = clamp((0.72 - flatness) / 0.45, 0.18, 1)
    }

    rawVocal[f] = Math.sqrt(vocalEnergy) * tonality
    rawMusic[f] = Math.sqrt(musicEnergy)
  }

  const levels = normalizeTimeline(rawVocal)
  const musicLevels = normalizeTimeline(rawMusic)
  const pitches = estimatePitchTimeline(vocalBand, effectiveRate, levels, onProgress)

  onProgress?.(100)

  return {
    levels,
    pitches,
    musicLevels,
    framesPerSecond: FPS,
  }
}
