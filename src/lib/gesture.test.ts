import { expect, it } from 'vitest'
import { advanceVocalPainter, createPaintDirector } from './autoPainter'
import { beginGesture, gesturePlan } from './gesture'
import { drawMirroredGrowth } from './mirror'

it('changes the silhouette even with identical pitch, seed and palette', () => {
  const start = (bright: boolean) => {
    const d = createPaintDirector(14, 'gesture')
    const frame = { music: 0.35, pitch: 60, confidence: 1, beat: false, drop: false,
      syllable: false, vocal: 0, bass: 0.4, brightness: bright ? 0.24 : 0.001 }
    for (let i = 0; i < 80; i++) {
      advanceVocalPainter(d, 60, 0, 'paint', ['#ffffff'], 65, 70, 60, frame, 0, true)
    }
    expect(d.marks).toHaveLength(0)
    const sing = () => advanceVocalPainter(d, 60, 0.7, 'paint', ['#ffffff'], 65, 70, 60,
      { ...frame, vocal: 0.7 }, 0.2, true)
    const first = sing()
    expect(first.growth.length).toBeGreaterThan(0)
    for (const g of first.growth) drawMirroredGrowth({} as CanvasRenderingContext2D, g, 800, 400, 'echo')
    const initial = d.heading
    for (let i = 0; i < 8; i++) sing()
    expect(d.heading).toBe(initial)
    return d.y - d.marks[0].points[0].y
  }
  expect(start(false)).toBeGreaterThan(0)
  expect(start(true)).toBeLessThan(0)
})

it('uses reproducible starts, varied directions and fine finishing strokes', () => {
  const intents = ['sorrow', 'memory', 'hope', 'force', 'restless', 'joy'] as const
  const headings = new Set<number>()
  for (const intent of intents) {
    const a = beginGesture(81, 5, 0.5, intent)
    expect(a).toEqual(beginGesture(81, 5, 0.5, intent))
    headings.add(a.heading)
    const ending = gesturePlan(intent, 'ending', 15, 0.99, 18)
    expect(ending.width).toBeLessThan(gesturePlan(intent, 'refrain', 15, 0.6, 18).width)
  }
  expect(headings.size).toBe(6)
})
