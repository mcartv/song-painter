import { describe, expect, it } from 'vitest'
import { CompositionPlan } from './composition'
import { createPaintDirector, advanceVocalPainter } from './autoPainter'

const colors = ['#bd9cff', '#ff92b0', '#76d9d0']
const frame = { vocal: 0.8, music: 0.72, pitch: 63, confidence: 1,
  syllable: true, beat: true, drop: false, bass: 0.25, brightness: 0.22 }

describe('composition', () => {
  it('recalls the palette and geometry for identical input and changes with the seed', () => {
    const first = (seed: number) => new CompositionPlan(seed, 'organic').form(100, 0.5, frame, colors, 65)
    expect(first(3)).toEqual(first(3))
    expect(first(3)).not.toEqual(first(8))
  })

  it('spaces major forms, makes room for a drop, and tapers the ending', () => {
    const plan = new CompositionPlan(14, 'expressive')
    const paint = (t: number, drop = false) => plan.form(t, 0.4, {...frame, drop}, colors, 65)
    expect(paint(0)?.style).toBe('expressive')
    expect(paint(300)).toBeUndefined()
    expect(paint(1000, true)).toBeDefined()
    paint(3500)
    paint(6500)
    plan.listen(34, 10000, 0.7, 0.96, false)
    expect(plan.passage).toBe('ending')
    expect(paint(11000)).toBeUndefined()
  })

  it('retains the geometry on the journal and groups weak beats', () => {
    const d = createPaintDirector(7, 'geometric')
    for (let i = 0; i < 120; i++) {
      advanceVocalPainter(d, 34, 0, 'paint', colors, 65, 70, 0,
        {...frame, vocal: 0, pitch: 0, beat: i % 10 === 0})
    }
    expect(d.marks).toHaveLength(4)
    expect(d.marks[0].points[1].form?.style).toBe('geometric')
    expect(d.marks.every(m => m.points.length === 3)).toBe(true)
  })

  it('keeps silence blank and limits density during a three-minute passage', () => {
    const d = createPaintDirector(12)
    advanceVocalPainter(d, 34, 0, 'paint', colors, 65, 70, 0,
      {...frame, music: 0, vocal: 0, beat: false})
    expect(d.marks).toHaveLength(0)
    for (let i = 0; i < 5400; i++) {
      advanceVocalPainter(d, 1000/30, frame.vocal, 'paint', colors, 65, 70, 63,
        {...frame, beat: i % 15 === 0, syllable: i % 10 === 0}, i/5400)
    }
    expect(d.plan.count).toBeGreaterThan(10)
    expect(d.plan.count).toBeLessThan(45)
    expect(d.plan.passage).toBe('ending')
  })
})

describe('progressive painting', () => {
  it('starts with a short stroke and keeps painting through a vocal gap', () => {
    const d = createPaintDirector(42, 'expressive')
    const opening = advanceVocalPainter(d, 60, 0.8, 'paint', colors, 65, 70, 63, frame)
    const {form, pass} = opening.growth[0]
    expect(pass.from).toBe(0)
    expect(pass.to).toBeLessThan(0.1)
    expect(form.passes).toHaveLength(1)
    advanceVocalPainter(d, 0, 0, 'paint', colors, 65, 70)
    expect(form.passes).toHaveLength(1)
    for (let i = 0; i < 100; i++) advanceVocalPainter(d, 34, 0, 'paint', colors, 65, 70)
    expect(d.growing).toHaveLength(0)
    expect(form.passes.at(-1)?.to).toBe(1)
    form.passes.forEach((p, i) => {
      expect(p.from).toBe(i ? form.passes[i-1].to : 0)
      expect(p.to).toBeGreaterThan(p.from)
    })
  })

  it('lets a drop overlap a growing facet without completing either instantly', () => {
    const d = createPaintDirector(42, 'geometric')
    advanceVocalPainter(d, 60, 0.8, 'paint', colors, 65, 70, 63, frame)
    for (let i = 0; i < 9; i++) advanceVocalPainter(d, 100, 0, 'paint', colors, 65, 70)
    const update = advanceVocalPainter(d, 34, 0, 'paint', colors, 65, 70, 0, {...frame, drop:true})
    expect(update.growth).toHaveLength(2)
    expect(update.growth.every(g => g.pass.to < 1)).toBe(true)
    expect(update.growth[0].pass.from).toBe(0)
    expect(update.growth[1].pass.from).toBeGreaterThan(0)
  })
})
