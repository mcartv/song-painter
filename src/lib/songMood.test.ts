import { expect, it } from 'vitest'
import { SongMood } from './songMood'
import { advanceVocalPainter, createPaintDirector } from './autoPainter'

const frame = { music: 0.5, vocal: 0.55, pitch: 52, confidence: 1, beat: false,
  drop: false, syllable: false, bass: 0.6, brightness: 0.001 }

it.each([
  [false, false, 'Melancholic'], [false, true, 'Serene'],
  [true, false, 'Tense'], [true, true, 'Euphoric'],
] as const)('maps rhythm %s and brightness %s to %s', (fast, bright, label) => {
  const mood = new SongMood()
  for (let i = 0; i < 240; i++) {
    mood.listen({ ...frame, beat: fast && i % 12 === 0, music: fast ? 0.9 : 0.4,
      brightness: bright ? 0.2 : 0.001 }, 1000 / 30)
  }
  expect(mood.label).toBe(label)
  mood.listen({ ...frame, brightness: bright ? 0 : 1, beat: true }, 34)
  expect(mood.label).toBe(label)
})

it('keeps silence blank and changes future marks without recoloring past samples', () => {
  const d = createPaintDirector(7)
  const step = (enabled: boolean, level = 0.55) =>
    advanceVocalPainter(d, 60, level, 'paint', ['#ffffff'], 65, 70, 52,
      { ...frame, music: level, vocal: level }, 0, enabled)
  step(true, 0)
  expect(d.mood.label).toBe('Listening')
  expect(d.marks).toHaveLength(0)
  step(false)
  const mark = d.marks[0]
  const before = mark.points.map(p => p.color)
  step(true)
  expect(mark.points.slice(0, 2).map(p => p.color)).toEqual(before)
  expect(mark.points.at(-1)?.color).not.toBe('#ffffff')
  step(false)
  expect(mark.points.at(-1)?.color).toBe('#ffffff')
})
