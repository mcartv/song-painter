import { expect, it, vi } from 'vitest'
import { advanceVocalPainter, createPaintDirector } from './autoPainter'
import { drawMirroredGrowth } from './mirror'
import { drawOrganicStrip } from './organicStroke'

function singer() {
  const director = createPaintDirector(37848342, 'organic')
  const step = (vocal = 0.8, pitch = 63) =>
    advanceVocalPainter(director, 60, vocal, 'paint', ['#bd9cff', '#ff92b0'], 65, 70, pitch,
      { vocal, music: vocal, pitch, confidence: 1, syllable: false, beat: false,
        drop: false, bass: 0.25, brightness: 0.22 })
  return { director, step }
}

it('starts at zero width, swells on the sustain and follows a pitch turn', () => {
  const { director, step } = singer()
  const { mark } = step().segments[0]
  const initial = director.heading
  for (let i = 0; i < 8; i++) step()
  expect(mark.points[0].nib?.radius).toBe(0)
  expect(mark.points[8].nib!.radius).toBeGreaterThan(mark.points[1].nib!.radius)
  expect(mark.points.every(p => p.nib?.angle === initial)).toBe(true)
  step(0.8, 70)
  expect(Math.sin(mark.points.at(-1)!.nib!.angle)).toBeLessThan(Math.sin(initial))
})

it('deposits every pigment layer between the current pair of pen samples', () => {
  const { step } = singer()
  const { mark } = step().segments[0]
  const vertex = vi.fn()
  const fill = vi.fn()
  const ctx = { beginPath: vi.fn(), moveTo: vertex, lineTo: vertex, closePath: vi.fn(),
    stroke: vi.fn(), fill, save: vi.fn(), restore: vi.fn() } as unknown as CanvasRenderingContext2D
  const nib = { angle: 0, radius: 0.04 }
  const point = { x: 0.25, y: 0.5, nib, pressure: 0.8 }
  drawOrganicStrip(ctx, mark, point, { ...point, x: 0.26 }, 1000, 500)
  expect(fill).toHaveBeenCalled()
  expect(new Set(vertex.mock.calls.map(([x]) => x))).toEqual(new Set([250, 260]))
})

it('does not draw a separate shape while the vocal pen is still', () => {
  const { step } = singer()
  const opening = step()
  expect(opening.growth.length).toBeGreaterThan(0)
  for (let i = 0; i < 8; i++) {
    const update = step(0, 0)
    expect(update.segments).toHaveLength(0)
    for (const growth of update.growth) {
      // A timed pass kept for switching styles must never touch the canvas.
      drawMirroredGrowth({} as CanvasRenderingContext2D, growth, 400, 200, 'vertical')
    }
  }
})
