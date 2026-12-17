// Lightweight local feature extraction. Native AnalyserNode performs the FFT;
// only pitch detection and event classification run in JavaScript.
export interface MusicFrame {
  vocal: number
  music: number
  pitch: number
  confidence: number
  syllable: boolean
  beat: boolean
  hitStrength?: number
  drop: boolean
  bass: number
  brightness: number
}

const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v))

export class LiveMusicAnalyzer {
  private wave: Float32Array<ArrayBuffer>
  private spectrum: Float32Array<ArrayBuffer>
  private previous: Float32Array
  private samples = new Float32Array(1024)
  private cmnd = new Float32Array(256)
  private vocalPeak = 0.025
  private musicPeak = 0.04
  private slowBass = 0
  private lastBass = 0
  private slowEnergy = 0
  private fluxAverage = 0.001
  private voiceAverage = 0
  private lastVocalRms = 0
  private lastBeat = -Infinity
  private lastSyllable = -Infinity
  private lastDrop = -Infinity
  private lastPitch = 0
  private previousTime = -1
  private initialized = false

  constructor(private readonly analyser: Pick<AnalyserNode, 'fftSize' | 'frequencyBinCount' | 'context' | 'getFloatTimeDomainData' | 'getFloatFrequencyData'>) {
    this.wave = new Float32Array(analyser.fftSize)
    this.spectrum = new Float32Array(analyser.frequencyBinCount)
    this.previous = new Float32Array(analyser.frequencyBinCount)
  }

  read(time: number): MusicFrame {
    this.analyser.getFloatTimeDomainData(this.wave)
    this.analyser.getFloatFrequencyData(this.spectrum)
    const sampleRate = this.analyser.context.sampleRate
    const dt = this.previousTime < 0 ? 0.033 : clamp(time - this.previousTime, 0.001, 0.2)
    this.previousTime = time
    const hzPerBin = sampleRate / this.analyser.fftSize
    let bassPower = 0, voicePower = 0, highPower = 0, totalPower = 0
    let flux = 0, voiceFlux = 0
    for (let i = 1; i < this.spectrum.length; i++) {
      const hz = i * hzPerBin
      if (hz > 10000) break
      const m = Number.isFinite(this.spectrum[i]) ? Math.pow(10, this.spectrum[i] / 20) : 0
      const increase = Math.max(0, m - this.previous[i])
      this.previous[i] = m
      totalPower += m * m
      flux += increase
      if (hz < 180) bassPower += m * m
      if (hz >= 180 && hz < 3500) { voicePower += m * m; voiceFlux += increase }
      if (hz >= 3500) highPower += m * m
    }
    const bass = Math.sqrt(bassPower)
    const energy = Math.sqrt(totalPower)
    const voiceRms = Math.sqrt(voicePower)
    const { midi, confidence } = voiceRms > 0.002 ? this.estimatePitch(sampleRate) : { midi: 0, confidence: 0 }
    const tonalVoice = voiceRms * (0.12 + 0.88 * confidence)
    this.vocalPeak = Math.max(0.025, tonalVoice, this.vocalPeak * Math.exp(-dt / 8))
    this.musicPeak = Math.max(0.04, energy, this.musicPeak * Math.exp(-dt / 8))
    const vocal = clamp(tonalVoice / this.vocalPeak) * clamp(confidence * 1.5)
    const music = clamp(energy / this.musicPeak)
    // Allow a fresh kick or sharp attack inside the old 190 ms window.
    // Require a new rise so a sustained bass note cannot retrigger itself.
    const gap = time - this.lastBeat
    const bassAttack = bass > Math.max(0.008, this.slowBass * 1.22, this.lastBass * 1.23)
      && bassPower > totalPower * 0.08
    const fluxAttack = flux > Math.max(0.025, this.fluxAverage * (gap < 0.19 ? 2.85 : 2.1))
    const beat = this.initialized && gap >= 0.09 && energy > 0.012 && (bassAttack || fluxAttack)
    const hitStrength = beat ? clamp(0.55 * Math.max(0, bass - this.lastBass) /
      Math.max(0.015, energy) + 0.45 * flux / Math.max(0.06, this.fluxAverage * 5)) : 0
    const drop = beat && time - this.lastDrop > 2 && this.initialized &&
      bass > Math.max(0.025, this.slowBass * 2.6) && energy > Math.max(0.05, this.slowEnergy * 1.55)
    const pitchChange = midi > 0 && this.lastPitch > 0 && Math.abs(midi - this.lastPitch) > 1.7
    const attack = voiceRms > Math.max(0.003, this.lastVocalRms * 1.28) &&
      voiceFlux > Math.max(0.012, this.fluxAverage * 0.7)
    const syllable = vocal > 0.13 && time - this.lastSyllable > 0.11 &&
      (this.voiceAverage < 0.1 || attack || pitchChange)
    if (beat) this.lastBeat = time
    if (drop) this.lastDrop = time
    if (syllable) { this.lastSyllable = time; if (midi) this.lastPitch = midi }
    if (vocal < 0.05) this.lastPitch = 0
    const slow = 1 - Math.exp(-dt / 0.65)
    this.slowBass += (bass - this.slowBass) * slow
    this.slowEnergy += (energy - this.slowEnergy) * slow
    this.fluxAverage += (flux - this.fluxAverage) * slow
    this.voiceAverage += (vocal - this.voiceAverage) * (1 - Math.exp(-dt / 0.13))
    this.lastVocalRms = voiceRms
    this.lastBass = bass
    this.initialized = true
    return { vocal, music, pitch: midi, confidence, syllable, beat, hitStrength, drop,
      bass: clamp(bass / Math.max(0.01, energy)), brightness: clamp(highPower / Math.max(1e-9, totalPower)) }
  }

  // A short, downsampled YIN-like detector, restricted to the singing range.
  private estimatePitch(sampleRate: number) {
    const stride = Math.max(1, Math.round(sampleRate / 12000))
    const rate = sampleRate / stride
    const count = Math.min(this.samples.length, Math.floor(this.wave.length / stride))
    const start = this.wave.length - count * stride
    let low = 0, high = 0
    for (let i = 0; i < count; i++) {
      let avg = 0
      for (let j = 0; j < stride; j++) avg += this.wave[start + i * stride + j]
      avg /= stride
      low += (avg - low) * Math.min(1, 2 * Math.PI * 90 / rate)
      high += (avg - low - high) * Math.min(1, 2 * Math.PI * 3000 / rate)
      this.samples[i] = high
    }
    const minLag = Math.max(2, Math.floor(rate / 1000))
    const maxLag = Math.min(this.cmnd.length - 2, Math.ceil(rate / 85))
    const window = Math.min(384, count - maxLag - 1)
    if (window < 128) return { midi: 0, confidence: 0 }
    const offset = count - window - maxLag
    let sum = 0
    this.cmnd[0] = 1
    for (let lag = 1; lag <= maxLag; lag++) {
      let d = 0
      for (let i = 0; i < window; i++) {
        const delta = this.samples[offset + i] - this.samples[offset + i + lag]
        d += delta * delta
      }
      sum += d
      this.cmnd[lag] = sum > 1e-12 ? d * lag / sum : 1
    }
    let best = minLag
    for (let lag = minLag; lag <= maxLag; lag++) {
      if (this.cmnd[lag] < this.cmnd[best]) best = lag
      if (this.cmnd[lag] < 0.16) {
        while (lag < maxLag && this.cmnd[lag + 1] < this.cmnd[lag]) lag++
        best = lag
        break
      }
    }
    const score = this.cmnd[best]
    if (score > 0.3) return { midi: 0, confidence: 0 }
    let refined = best
    if (best > minLag && best < maxLag) {
      const a = this.cmnd[best - 1], b = score, c = this.cmnd[best + 1]
      const denom = 2 * (a + c - 2 * b)
      if (Math.abs(denom) > 1e-8) refined += clamp((a - c) / denom, -0.5, 0.5)
    }
    return { midi: 69 + 12 * Math.log2(rate / refined / 440), confidence: clamp(1 - score * 2) }
  }
}
