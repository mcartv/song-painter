import { describe, expect, it, vi } from 'vitest'
import { advanceVocalPainter, createPaintDirector } from './autoPainter'
import { renderMirroredArtwork } from './mirror'
import type { MirrorMode } from './mirror'

const PALETTE = ['#bd9cff', '#ff92b0', '#76d9d0']

function createMockCtx() {
  const gradient = { addColorStop: vi.fn() }
  return {
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    rotate: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    fillRect: vi.fn(),
    createRadialGradient: vi.fn(() => gradient),
    strokeStyle: '',
    fillStyle: '',
    lineCap: 'round',
    lineJoin: 'round',
    lineWidth: 1,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
  } as unknown as CanvasRenderingContext2D
}

describe('advanceVocalPainter', () => {
  it('grows stroke span with sustained vocal duration', () => {
    const director = createPaintDirector()

    // Ramp past 70 ms voice onset gate and sustain for 2 seconds.
    for (let step = 0; step < 120; step++) {
      advanceVocalPainter(director, 20, 0.75, 'paint', PALETTE, 70, 75, 64)
    }

    expect(director.marks.length).toBe(1)
    const stroke = director.marks[0]
    expect(stroke.points.length).toBeGreaterThan(40)

    const earlyPoints = stroke.points.slice(0, 10)
    const latePoints = stroke.points

    const maxDist = (pts: typeof stroke.points) => {
      const origin = pts[0]
      return Math.max(
        ...pts.map((p) => Math.hypot(p.x - origin.x, p.y - origin.y)),
      )
    }

    expect(maxDist(latePoints)).toBeGreaterThan(maxDist(earlyPoints))
  })

  it('produces distinct vertical bias and palette color for high vs low pitch', () => {
    const lowDirector = createPaintDirector()
    const highDirector = createPaintDirector()

    for (let step = 0; step < 30; step++) {
      advanceVocalPainter(lowDirector, 20, 0.75, 'glow', PALETTE, 70, 75, 48)
      advanceVocalPainter(highDirector, 20, 0.75, 'glow', PALETTE, 70, 75, 78)
    }

    const lowPoints = lowDirector.marks[0].points
    const highPoints = highDirector.marks[0].points

    const avgY = (pts: typeof lowPoints) =>
      pts.reduce((sum, p) => sum + p.y, 0) / pts.length

    // Higher pitch sits higher on the canvas (smaller y).
    expect(avgY(highPoints)).toBeLessThan(avgY(lowPoints))
    expect(highPoints[highPoints.length - 1].color).not.toBe(
      lowPoints[lowPoints.length - 1].color,
    )
  })
})

describe('renderMirroredArtwork', () => {
  it('renders cleanly across all 7 mirror modes without aspect distortion', () => {
    const director = createPaintDirector()
    for (let step = 0; step < 25; step++) {
      advanceVocalPainter(director, 20, 0.75, 'paint', PALETTE, 70, 75, 66)
    }

    const expectedPasses: Record<MirrorMode, number> = {
      none: 0,
      echo: 1,
      vertical: 1,
      horizontal: 1,
      quad: 3,
      radial6: 6,
      radial8: 8,
    }

    for (const [mode, expectedTransforms] of Object.entries(expectedPasses)) {
      const ctx = createMockCtx()
      renderMirroredArtwork(
        ctx,
        800,
        600,
        director.marks,
        mode as MirrorMode,
      )

      const translateMock = ctx.translate as unknown as ReturnType<typeof vi.fn>
      const scaleMock = ctx.scale as unknown as ReturnType<typeof vi.fn>

      if (mode === 'radial6' || mode === 'radial8') {
        expect(translateMock.mock.calls.length).toBe(expectedTransforms * 2 * (director.marks[0].points.length - 1))
      } else {
        expect(translateMock.mock.calls.length).toBe(expectedTransforms * (director.marks[0].points.length - 1))
      }

      // Verify no aspect-distorting 0.5 scaling is ever used.
      for (const [sx, sy] of scaleMock.mock.calls) {
        expect(Math.abs(sx)).toBe(mode === 'echo' ? 0.88 : 1)
        expect(Math.abs(sy)).toBe(Math.abs(sx))
      }
    }
  })
})


describe('Vocals + rhythm in dense mixes', () => {
  function player(ensemble = true) {
    const d = createPaintDirector(1234, 'gesture')
    const step = (music: number, vocal = 0, beat = false) => advanceVocalPainter(
      d, 1000 / 30, vocal, 'paint', PALETTE, 65, 70, vocal ? 63 : 0,
      { music, vocal, pitch: vocal ? 63 : 0, confidence: vocal ? 1 : 0,
        beat, drop: false, syllable: false, bass: 0.5, brightness: 0.04 },
      0.2, true, ensemble)
    return { d, step }
  }

  it('paints sustained beat-driven phrases through a minute without detectable pitch', () => {
    const { d, step } = player()
    for (let i = 0; i < 1860; i++) step(0.65, 0, i % 11 === 0)
    expect(d.phraseCount).toBeGreaterThan(10)
    expect(d.marks.every(mark => mark.pigment)).toBe(true)
    expect(d.marks[0].points.length).toBeGreaterThan(60)
    expect(d.marks[0].points[1].nib?.angle).not.toBe(d.marks[0].points[20].nib?.angle)
    expect(d.inkCount).toBeGreaterThan(1750)
  })

  it('preserves a held note across short pitch gaps and stops in silence', () => {
    const { d, step } = player()
    for (let i = 0; i < 20; i++) step(0.7, 0.6)
    const heading = d.heading
    step(0.7, 0, true)
    step(0.7, 0.6)
    expect(d.heading).toBe(heading)
    expect(d.marks).toHaveLength(1)
    for (let i = 0; i < 10; i++) expect(step(0).segments).toHaveLength(0)
    expect(d.active).toBeNull()
    expect(d.backingMs).toBe(0)
  })

  it('keeps vocals-only silent over instrumental audio', () => {
    const { d, step } = player(false)
    for (let i = 0; i < 90; i++) step(0.8)
    expect(d.marks).toHaveLength(0)
  })
})
