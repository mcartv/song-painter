import { describe, it, expect } from 'vitest'
import { LiveMusicAnalyzer } from './liveMusic'
import { advanceVocalPainter, createPaintDirector } from './autoPainter'

const rate = 48000
const size = 4096
function source() {
  let hz = 0, amp = 0, bass = 0
  const analyzer = {
    fftSize: size, frequencyBinCount: size / 2,
    context: { sampleRate: rate } as BaseAudioContext,
    getFloatTimeDomainData(out: Float32Array) {
      for (let i = 0; i < out.length; i++) out[i] = amp * Math.sin(2 * Math.PI * hz * i / rate)
    },
    getFloatFrequencyData(out: Float32Array) {
      out.fill(-120)
      if (amp && hz) out[Math.round(hz / rate * size)] = 20 * Math.log10(amp / 2)
      if (bass) out[Math.round(65 / rate * size)] = 20 * Math.log10(bass / 2)
    },
  }
  return { live: new LiveMusicAnalyzer(analyzer), set(f: number, a: number, b = 0) { hz = f; amp = a; bass = b } }
}

describe('LiveMusicAnalyzer', () => {
  it('detects pitch, silence, change of note and same-note sustain', () => {
    const { live, set } = source()
    expect(live.read(0).vocal).toBeLessThan(0.05)
    set(440, 0.4)
    const attack = live.read(0.1)
    expect(attack.pitch).toBeCloseTo(69, 0)
    expect(attack.confidence).toBeGreaterThan(0.8)
    expect(attack.syllable).toBe(true)
    for (let i = 1; i < 12; i++) expect(live.read(0.1 + i / 30).syllable).toBe(false)
    set(523.25, 0.4)
    const change = live.read(0.5)
    expect(change.pitch).toBeCloseTo(72, 0)
    expect(change.syllable).toBe(true)
  })
  it('detects a bass transient and avoids false repeated beats on sustained bass', () => {
    const { live, set } = source()
    for (let i = 0; i < 30; i++) live.read(i / 30)
    set(0, 0, 0.7)
    const attack = live.read(1)
    expect(attack.beat).toBe(true)
    expect(attack.drop).toBe(true)
    expect(attack.vocal).toBeLessThan(0.05)
    for (let i = 1; i < 30; i++) expect(live.read(1 + i / 30).beat).toBe(false)
  })
  it('reports synthetic feature-extraction throughput', () => {
    const { live, set } = source()
    set(440, 0.4)
    const t = performance.now()
    for (let i = 0; i < 300; i++) live.read(i / 30)
    console.info('10 seconds synthetic audio / 300 frames:', (performance.now() - t).toFixed(1), 'ms CPU wall time')
  })
})

describe('event-driven geometry', () => {
  const palette = ['#aabbcc', '#ffbbaa']
  it('keeps a sustained note straight and turns on the next syllable', () => {
    const d = createPaintDirector(123)
    for (let i = 0; i < 12; i++) advanceVocalPainter(d, 34, 0.7, 'paint', palette, 65, 70, 64)
    const m = d.marks[0]
    const a = m.points[0], b = m.points[1]
    for (const p of m.points) expect(Math.abs((p.x-a.x)*(b.y-a.y)-(p.y-a.y)*(b.x-a.x))).toBeLessThan(1e-8)
    const old = d.heading
    advanceVocalPainter(d, 34, 0.7, 'paint', palette, 65, 70, 69,
      { vocal:0.7,music:0.7,pitch:69,confidence:1,syllable:true,beat:false,drop:false,bass:0.1,brightness:0.1 })
    expect(Math.abs(d.heading-old)).toBeGreaterThan(0.4)
    expect(d.marks.length).toBe(1)
  })
  it('adds independent rhythmic accents without ending a held vocal', () => {
    const d = createPaintDirector()
    for (let i = 0; i < 8; i++) advanceVocalPainter(d, 34, 0.8, 'paint', palette, 65, 70, 64)
    const m = d.active
    const update = advanceVocalPainter(d, 34, 0.8, 'paint', palette, 65, 70, 64,
      { vocal:0.8,music:1,pitch:64,confidence:1,syllable:false,beat:true,drop:true,bass:0.8,brightness:0.1 })
    expect(d.active).toBe(m)
    expect(update.segments.length).toBe(7)
    expect(d.marks.length).toBe(4)
  })
  it('distributes phrase origins and keeps the canvas bounds', () => {
    const d = createPaintDirector(123)
    for (let phrase = 0; phrase < 30; phrase++) {
      for (let i = 0; i < 8; i++) advanceVocalPainter(d,34,0.8,'paint',palette,65,70,45+phrase%30)
      for (let i = 0; i < 5; i++) advanceVocalPainter(d,34,0,'paint',palette,65,70)
    }
    expect(d.marks.length).toBe(30)
    const cells = new Set(d.marks.map(m => Math.floor(m.points[0].x*6)+6*Math.floor(m.points[0].y*6)))
    expect(cells.size).toBeGreaterThan(10)
    for (const m of d.marks) for (const p of m.points) {
      expect(p.x).toBeGreaterThanOrEqual(0.06)
      expect(p.x).toBeLessThanOrEqual(0.94)
      expect(p.y).toBeGreaterThanOrEqual(0.06)
      expect(p.y).toBeLessThanOrEqual(0.94)
    }
  })
})

describe('syncopated brush movement', () => {
  it('tracks seven kicks including a rapid triplet over a sustained voice', () => {
    const { live, set } = source()
    const d = createPaintDirector(14, 'gesture')
    const hits = [12, 24, 36, 40, 44, 56, 60]
    const detected: number[] = []
    for (let i = 0; i < 72; i++) {
      set(440, 0.35, hits.includes(i) ? 0.7 : 0)
      const f = live.read(i / 30)
      const old = d.active
      const heading = d.heading
      const update = advanceVocalPainter(d, 1000 / 30, f.vocal, 'paint', ['#ff8833'], 65, 70,
        f.pitch, f, 0.2, true, true)
      if (f.beat) {
        detected.push(i)
        expect(d.heading).not.toBe(heading)
        expect(update.segments).toHaveLength(1)
        if ([36, 40, 44].includes(i)) expect(d.active).toBe(old)
      }
    }
    expect(detected).toEqual(hits)
  })

  function run(seed: number, drop: boolean) {
    const d = createPaintDirector(seed, 'gesture')
    const step = (beat: boolean) => advanceVocalPainter(d, 34, 0.7, 'paint', ['#ffaa11'],
      65, 70, 63, { music: 0.8, vocal: 0.7, beat, drop: beat && drop, pitch: 63,
        confidence: 1, syllable: false, bass: 0.4, brightness: 0.2 }, 0, false, true)
    for (let i = 0; i < 14; i++) step(false)
    const old = d.active!
    const before = d.heading
    const hit = step(true)
    const after = d.heading
    for (let i = 0; i < 6; i++) step(false)
    return { d, old, before, hit, after }
  }

  it('holds the new direction and varies the turn reproducibly', () => {
    const { d, old, before, after } = run(123, false)
    expect(d.active).toBe(old)
    expect(after).not.toBe(before)
    expect(d.heading).toBe(after)
    expect(run(123, false).after).toBe(after)
    const other = run(456, false)
    expect(other.after - other.before).not.toBe(after - before)
  })

  it('lifts on a drop without connecting the old tip to the new origin', () => {
    const { d, old, hit } = run(123, true)
    expect(hit.finished && hit.started).toBe(true)
    expect(hit.segments).toEqual([{ mark: d.active, index: 1 }])
    const from = old.points.at(-1)!
    const to = d.active!.points[0]
    expect(Math.hypot(to.x - from.x, to.y - from.y)).toBeGreaterThanOrEqual(0.24)
  })
})
