import { beginGesture, drawGesture, gesturePlan, intentFor } from './gesture'
import type { Gesture } from './gesture'
import { SongMood } from './songMood'
import { drawOrganicStrip, nextNib } from './organicStroke'
import type { Nib } from './organicStroke'
import { CompositionPlan, drawFormPass } from './composition'
import type { BrushPass, Composition, Form } from './composition'
import type { MusicFrame } from './liveMusic'

export type AutoBrush =
  | 'surprise'
  | 'block'
  | 'paint'
  | 'hair'
  | 'glow'

type StrokeBrush = Exclude<AutoBrush, 'surprise'>

export interface PaintPoint {
  x: number
  y: number
  pressure: number
  color?: string
  pitchNorm?: number
  order?: number
  form?: Form
  gesture?: Gesture
  nib?: Nib
  pigment?: string
}

export interface PaintMark {
  id: number
  style?: Composition
  pigment?: string
  brush: StrokeBrush
  points: PaintPoint[]
  size: number
  color: string
  opacity: number
  seed: number
}

export interface PaintDirector {
  motif: number
  mood: SongMood
  growing: Form[]
  plan: CompositionPlan
  beats: number
  phraseDurationMs: number
  smoothedPitch: number
  marks: PaintMark[]
  active: PaintMark | null
  elapsed: number
  lastHit: number
  hitInterval: number
  lastJump: number
  backingMs: number
  voiceTime: number
  quietTime: number
  x: number
  y: number
  heading: number
  nextId: number
  inkCount: number
  sequence: number
  seed: number
  occupancy: Uint16Array
  notePitch: number
  lastTurn: number
  lastAccent: number
  phraseCount: number
}

export interface Growth {
  form: Form
  pass: BrushPass
}

export interface StrokeUpdate {
  growth: Growth[]
  segments: Array<{ mark: PaintMark; index: number }>
  started: boolean
  finished: boolean
}

const clamp = (x: number, min: number, max: number) =>
  Math.max(min, Math.min(max, x))

const seeded = (x: number) => {
  const n = Math.sin(x * 127.1 + 78.233) * 43758.5453
  return n - Math.floor(n)
}

const rgbCache = new Map<string, [number, number, number]>()

function parseHexRgb(hex: string): [number, number, number] {
  const cached = rgbCache.get(hex)
  if (cached) return cached

  let clean = hex.trim()
  if (clean.startsWith('#')) {
    clean = clean.slice(1)
  }

  let r = 255
  let g = 255
  let b = 255

  if (clean.length === 3) {
    r = parseInt(clean[0] + clean[0], 16) || 0
    g = parseInt(clean[1] + clean[1], 16) || 0
    b = parseInt(clean[2] + clean[2], 16) || 0
  } else if (clean.length >= 6) {
    r = parseInt(clean.slice(0, 2), 16) || 0
    g = parseInt(clean.slice(2, 4), 16) || 0
    b = parseInt(clean.slice(4, 6), 16) || 0
  }

  const rgb: [number, number, number] = [r, g, b]
  rgbCache.set(hex, rgb)
  return rgb
}

export function lerpPaletteColor(colors: string[], t: number, mood?: SongMood): string {
  if (colors.length === 0) return '#ffffff'
  if (colors.length === 1) return mood ? mood.tint(parseHexRgb(colors[0])) : colors[0]

  const clamped = clamp(t, 0, 1)
  const scaled = clamped * (colors.length - 1)
  const index = Math.min(colors.length - 2, Math.floor(scaled))
  const frac = scaled - index

  const [r1, g1, b1] = parseHexRgb(colors[index])
  const [r2, g2, b2] = parseHexRgb(colors[index + 1])

  const r = Math.round(r1 + (r2 - r1) * frac)
  const g = Math.round(g1 + (g2 - g1) * frac)
  const b = Math.round(b1 + (b2 - b1) * frac)

  if (mood) return mood.tint([r, g, b])
  return `rgb(${r}, ${g}, ${b})`
}

export function createPaintDirector(seed = 1, style: Composition = 'organic'): PaintDirector {
  return {
    motif: 0, mood: new SongMood(), growing: [], plan: new CompositionPlan(seed, style), beats: 0,
    marks: [], active: null, elapsed: 0, lastHit: -Infinity, hitInterval: 0, lastJump: -Infinity, backingMs: 0, voiceTime: 0, quietTime: 0,
    phraseDurationMs: 0, smoothedPitch: 0.5, x: 0.5, y: 0.5,
    heading: 0, nextId: 1, inkCount: 0, sequence: 0, seed, occupancy: new Uint16Array(144),
    notePitch: 0, lastTurn: -Infinity, lastAccent: -Infinity, phraseCount: 0,
  }
}

function pickBrush(selected: AutoBrush, seed: number): StrokeBrush {
  if (selected !== 'surprise') return selected
  const choices: StrokeBrush[] = ['paint', 'paint', 'hair', 'hair', 'glow', 'block']
  return choices[Math.floor(seeded(seed) * choices.length)]
}

const cell = (x: number, y: number) =>
  Math.min(11, Math.max(0, Math.floor(y * 12))) * 12 +
  Math.min(11, Math.max(0, Math.floor(x * 12)))

function occupy(d: PaintDirector, x: number, y: number) {
  // Reserve both sides so bilateral reflections don't repeatedly crowd one area.
  for (const px of [x, 1 - x]) {
    const i = cell(px, y)
    if (d.occupancy[i] < 65535) d.occupancy[i]++
  }
}

// A beat changes the ongoing path. Seed choices by attack number, not
// animation frame, so the same events give the same turns on replay.
function beatMove(d: PaintDirector, f: MusicFrame) {
  const gap = d.elapsed - d.lastHit
  const changed = d.hitInterval > 0 && Math.abs(gap - d.hitInterval) > Math.max(70, d.hitInterval * 0.33)
  d.hitInterval = gap < 1600 ? gap : 0
  d.lastHit = d.elapsed
  const key = d.seed + d.beats * 97
  const power = clamp(f.hitStrength ?? f.bass, 0, 1)
  const angle = 0.38 + 0.82 * seeded(key + 1) + 0.58 * power + (changed ? 0.41 : 0)
  const turn = (seeded(key + 2) < 0.5 ? -1 : 1) * angle
  const jump = d.active && d.phraseDurationMs >= (changed || f.drop ? 280 : 2000) && d.elapsed - d.lastJump >= 1050 &&
    (f.drop || seeded(key + 3) < (changed ? 0.58 : 0.06 + power * 0.1))
  if (!jump) return { turn }

  // Prefer open space, staying away from the previous tip. Lift the pen
  // before starting the new mark so the relocation leaves no connecting line.
  let best = Infinity
  let origin
  for (let i = 0; i < 16; i++) {
    const x = 0.14 + seeded(key + 10 + i * 2) * 0.72
    const y = 0.14 + seeded(key + 11 + i * 2) * 0.72
    if (Math.hypot(x - d.x, y - d.y) < 0.24) continue
    const score = d.occupancy[cell(x, y)]
    if (score < best) {
      best = score
      origin = { x, y, heading: Math.atan2(0.5 - y, 0.5 - x) + (seeded(key + 4) - 0.5) * 1.9 }
    }
  }
  return { turn, origin }
}

function addAccent(d: PaintDirector, f: MusicFrame, colors: string[], intensity: number, result: StrokeUpdate, mood?: SongMood) {
  const id = d.nextId++
  const seed = d.seed + id * 17.37
  const angle = d.heading + (f.drop ? 0.7 : Math.PI / 2)
  const anchor = d.plan.anchor(d.smoothedPitch, d.beats, d.occupancy)
  const nearPen = d.active || (d.plan.style === 'gesture' && d.phraseCount > 0)
  const cx = nearPen ? d.x : anchor.x
  const cy = nearPen ? d.y : anchor.y
  const spread = f.drop ? (mood ? 0.03 : 0.065) : 0.005 + f.bass * 0.013
  const radius = (d.plan.style === 'gesture' ? 0.34 : 1) * spread * (0.6 + intensity / 220)
  const count = f.drop ? 3 : 1
  for (let i = 0; i < count; i++) {
    const a = angle + (i - (count - 1) / 2) * 0.48
    const dx = Math.cos(a) * radius, dy = Math.sin(a) * radius
    const color = lerpPaletteColor(colors, f.brightness > 0.2 ? 0.9 : 0.16 + f.bass * 0.35, mood)
    const mark: PaintMark = {
      id: i === 0 ? id : d.nextId++, brush: f.drop ? 'block' : 'paint',
      size: f.drop ? 0.023 : 0.007, opacity: f.drop ? 0.56 : 0.32, color, seed: seed + i,
      points: [
        { x: clamp(cx - dx, 0.06, 0.94), y: clamp(cy - dy, 0.06, 0.94), pressure: 0.25 },
        { x: clamp(cx + dx * 0.35, 0.06, 0.94), y: clamp(cy + dy * 0.35, 0.06, 0.94), pressure: 0.9, order: ++d.sequence },
        { x: clamp(cx + dx, 0.06, 0.94), y: clamp(cy + dy, 0.06, 0.94), pressure: 0.12, order: ++d.sequence },
      ],
    }
    d.marks.push(mark)
    occupy(d, cx, cy)
    result.segments.push({mark, index: 1}, {mark, index: 2})
  }
}

export function advanceVocalPainter(
  director: PaintDirector, dtMs: number, vocalLevel: number, brush: AutoBrush,
  colors: string[], intensity: number, sensitivity: number, pitchMidi = 0,
  features?: MusicFrame, progress = 0, followMood = false, ensemble = false, rhythm = ensemble,
): StrokeUpdate {
  const d = director
  const result: StrokeUpdate = { growth: [], segments: [], started: false, finished: false }
  if (!colors.length || !Number.isFinite(dtMs) || dtMs <= 0) return result
  const dt = clamp(dtMs, 0, 100)
  const mood = followMood && features ? d.mood : undefined
  if (features) d.mood.listen(features, dt)
  d.elapsed += dt
  d.plan.listen(dt, d.elapsed, features?.music ?? vocalLevel, progress, !!features?.drop)
  const hit = rhythm && features?.beat
  const gestural = d.plan.style === 'gesture'
  const threshold = 0.085 + (100 - clamp(sensitivity, 0, 100)) * 0.0025
  // Pitch confidence can vanish in dense mixes. Keep following the audible
  // backing in ensemble mode, without treating drum hits as sung notes.
  const backing = ensemble && features && vocalLevel < threshold * (d.active ? 0.65 : 1)
    && features.music >= Math.max(0.07, threshold * (d.backingMs ? 0.65 : 1))
  d.backingMs = backing ? d.backingMs + dt : 0
  if (backing && features) {
    vocalLevel = Math.max(threshold, features.music * 0.78)
    pitchMidi = 0
    // Only use beat-derived syllables without dedicated rhythm routing.
    features = { ...features, syllable: !rhythm && d.backingMs >= 150 && features.beat }
    // Lift between hits, never through the middle of a rapid drum fill.
    if (d.active && d.backingMs >= 220 && !hit && d.elapsed - d.lastHit > 185 &&
      d.phraseDurationMs >= 2800) {
      d.active = null
      d.voiceTime = 0
      d.phraseDurationMs = 0
      d.notePitch = 0
      result.finished = true
    }
  }
  if (pitchMidi > 0 && Number.isFinite(pitchMidi)) {
    const norm = clamp((pitchMidi - 45) / 36, 0, 1)
    d.smoothedPitch += (norm - d.smoothedPitch) * (1 - Math.exp(-dt / 65))
  }
  const activeVoice = Number.isFinite(vocalLevel) && vocalLevel >= threshold * (d.active ? 0.65 : 1)
  if (!activeVoice) {
    d.voiceTime = 0; d.quietTime += dt
    if (d.active && d.quietTime >= 155) {
      d.active = null; d.phraseDurationMs = 0; d.notePitch = 0; result.finished = true
    }
  } else {
    d.voiceTime += dt; d.quietTime = 0
    const move = hit && features ? beatMove(d, features) : undefined
    if (move?.origin) {
      d.lastJump = d.elapsed
      d.active = null
      result.finished = true
    }
    if (!d.active && (d.voiceTime >= 55 || hit)) {
      d.phraseCount++
      // Sample musical landmarks at the first four phrase attacks. Use
      // quantized features so the focal layout also reflects the recording.
      if (features && d.phraseCount <= 4) {
        const key = Math.round(d.smoothedPitch * 12) + 16 * Math.round(features.bass * 6) +
          128 * Math.round(Math.sqrt(features.brightness) * 8)
        d.motif = (d.motif * 31 + key) >>> 0
      }
      Object.assign(d, move?.origin ?? (gestural
        ? beginGesture(d.seed ^ d.motif, d.phraseCount, d.smoothedPitch, intentFor(mood))
        : d.plan.anchor(d.smoothedPitch, d.phraseCount, d.occupancy)))
      const id = d.nextId++, seed = d.seed + id * 17.37
      const color = lerpPaletteColor(colors, d.smoothedPitch, mood)
      const base = colors[Math.floor(seeded(seed + 41) * colors.length)]
      const pigment = base
      d.active = { id, style: d.plan.style, pigment, brush: pickBrush(brush, seed),
        points: [{ x:d.x, y:d.y, pressure:0.24, color, nib: { angle: d.heading, radius: 0 } }],
        size: (0.002 + (clamp(intensity, 0, 100) / 100) ** 1.3 * 0.016) *
          (0.22 + seeded(seed + 2) ** 2 * 0.92),
        color, opacity: (0.31 + seeded(seed) * 0.28) / Math.sqrt(1 + d.phraseCount / 40), seed }
      d.marks.push(d.active)
      d.phraseDurationMs = 0; d.notePitch = pitchMidi; d.lastTurn = d.elapsed
      result.started = true
    }
    const mark = d.active
    if (mark) {
      d.phraseDurationMs += dt
      const last = mark.points[mark.points.length - 1]
      const intent = intentFor(mood)
      const gesture = !last.gesture || features?.syllable || features?.drop ||
        last.gesture.intent !== intent || last.gesture.passage !== d.plan.passage
        ? gesturePlan(intent, d.plan.passage, mark.seed, progress, d.phraseCount) : last.gesture
      const interval = pitchMidi > 0 && d.notePitch > 0 ? pitchMidi - d.notePitch : 0
      // Apply just one turn when a syllable and a beat coincide.
      if (move && !result.started) {
        d.heading += move.turn
        if (pitchMidi > 0) d.notePitch = pitchMidi
        d.lastTurn = d.elapsed
      } else if (d.elapsed - d.lastTurn > 95 && (features?.syllable || Math.abs(interval) > 1.8)) {
        const direction = interval !== 0 && Math.abs(interval) > 0.8
          ? (interval > 0 ? -1 : 1) * (Math.cos(d.heading) >= 0 ? 1 : -1)
          : (seeded(mark.seed + d.inkCount) > 0.5 ? 1 : -1)
        const turn = 0.45 + Math.abs(interval) * 0.12
        d.heading += direction * clamp(turn * (gestural ? gesture.turn : mood ? 0.55 + mood.energy : 1), gestural ? 0.12 : 0.24, 1.45)
        if (pitchMidi > 0) d.notePitch = pitchMidi
        d.lastTurn = d.elapsed
      } else if (!d.notePitch && pitchMidi > 0) d.notePitch = pitchMidi
      const strength = clamp(vocalLevel, 0, 1)
      const stride = gestural ? gesture.travel : mood ? 0.85 + 0.85 * mood.energy : 1
      const boost = 1 + 0.95 * Math.max(0, 1 - (d.elapsed - d.lastHit) / 145)
      const distance = boost * stride * (0.048 + strength * 0.074) * dt / 1000
      let nx = d.x + Math.cos(d.heading) * distance
      let ny = d.y + Math.sin(d.heading) * distance
      // A long sustain is straight until it hits the safe canvas boundary;
      // reflect rather than pinning the brush to the edge.
      if (nx < 0.06 || nx > 0.94) { d.heading = Math.PI - d.heading; nx = d.x + Math.cos(d.heading) * distance }
      if (ny < 0.06 || ny > 0.94) { d.heading = -d.heading; ny = d.y + Math.sin(d.heading) * distance }
      d.x = clamp(nx, 0.06, 0.94); d.y = clamp(ny, 0.06, 0.94)
      const pressure = last.pressure + (0.15 + strength * 0.8 - last.pressure) * Math.min(1, dt / 85)
      const tint = clamp(0.6 * d.smoothedPitch + 0.4 * seeded(mark.seed + 11), 0, 1)
      const width = (0.014 + 0.066 * intensity / 100) * (0.65 + seeded(mark.seed + 3))
      const weight = gestural ? gesture.width * 0.48 : mood ? 0.36 + mood.energy * (1.25 - 0.55 * mood.light) : 1
      const nib = nextNib(last.nib, d.heading, pressure, dt, d.phraseDurationMs, width * weight, !!features?.beat)
      const pigment = mood && mark.pigment ? mood.tint(parseHexRgb(mark.pigment)) : undefined
      const p = { x: d.x, y: d.y, pressure, nib, gesture, pigment, color:lerpPaletteColor(colors, tint, mood), pitchNorm:d.smoothedPitch, order:++d.sequence }
      if (Math.hypot(p.x-last.x,p.y-last.y)>0.0003) {
        mark.points.push(p); occupy(d,p.x,p.y)
        result.segments.push({mark,index:mark.points.length-1})
      }
    }
  }
  if (features?.beat) d.beats++
  // Small pulses are grouped. Strong downbeats have their own space.
  if (!(gestural && (backing || hit)) && features?.beat && (features.drop || d.beats % 3 === 1 || features.bass > 0.7) &&
      d.elapsed - d.lastAccent > (features.drop ? 150 : 420)) {
    addAccent(d, features, colors, intensity, result, mood)
    d.lastAccent = d.elapsed
  }
  const first = result.segments[0]
  if (features && first && (result.started || features.syllable || features.drop ||
      features.beat || d.elapsed - d.plan.lastForm > 6000)) {
    const form = d.plan.form(d.elapsed, d.smoothedPitch, features, colors, intensity)
    if (form) {
      first.mark.points[first.index].form = form
      d.growing.push(form)
    }
  }
  d.inkCount += result.segments.length
  // Keep the other two styles replayable when switching mid-song.
  // Organic uses only pen samples and never paints these timed forms.
  for (let i = d.growing.length - 1; i >= 0; i--) {
    const form = d.growing[i]
    const from = form.passes.at(-1)?.to ?? 0
    const speed = 0.82 + 0.36 * clamp(features?.music ?? vocalLevel, 0, 1)
    const to = Math.min(1, from + dt * speed / form.duration)
    const pass = {from, to, order: ++d.sequence}
    form.passes.push(pass)
    result.growth.push({ form, pass })
    if (to === 1) d.growing.splice(i, 1)
  }
  return result
}

export function drawArtworkBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
) {
  ctx.save()

  const gradient = ctx.createRadialGradient(
    width * 0.5,
    height * 0.5,
    0,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.8,
  )

  gradient.addColorStop(0, '#30263d')
  gradient.addColorStop(0.55, '#121423')
  gradient.addColorStop(1, '#070910')

  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, width, height)

  ctx.restore()
}

export function drawPaintSegment(
  ctx: CanvasRenderingContext2D,
  mark: PaintMark,
  index: number,
  width: number,
  height: number,
) {
  if (index < 1 || index >= mark.points.length) return

  const from = mark.points[index - 1]
  const to = mark.points[index]

  if (mark.style === 'gesture' && to.gesture) {
    drawGesture(ctx, mark, index, width, height)
    return
  }
  if (mark.style === 'organic') drawOrganicStrip(ctx, mark, from, to, width, height)

  const fx = from.x * width
  const fy = from.y * height
  const tx = to.x * width
  const ty = to.y * height

  const x1 = fx, y1 = fy, x2 = tx, y2 = ty

  const dx = x2 - x1
  const dy = y2 - y1
  const length = Math.hypot(dx, dy)

  if (length < 0.001) return

  const nx = -dy / length
  const ny = dx / length

  const unit = Math.min(width, height)
  const pressure = (from.pressure + to.pressure) * 0.5
  const size = mark.size * unit * pressure
  const segmentColor = to.color ?? mark.color

  const traceCurve = (offset: number) => {
    const ox = nx * offset
    const oy = ny * offset
    ctx.moveTo(x1 + ox, y1 + oy)
    ctx.lineTo(x2 + ox, y2 + oy)
  }

  const strokeCurve = (offset: number, thickness: number, alpha: number) => {
    ctx.globalAlpha = alpha
    ctx.lineWidth = Math.max(0.3, thickness)
    ctx.beginPath()
    traceCurve(offset)
    ctx.stroke()
  }

  ctx.save()
  ctx.strokeStyle = segmentColor
  ctx.fillStyle = segmentColor
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  switch (mark.brush) {
    case 'block': {
      const left = size * 0.75
      const right = size * 0.68
      ctx.globalAlpha = mark.opacity * 0.72
      ctx.beginPath()
      ctx.moveTo(x1 + nx * left, y1 + ny * left)
      ctx.lineTo(x2 + nx * left, y2 + ny * left)
      ctx.lineTo(x2 - nx * right, y2 - ny * right)
      ctx.lineTo(x1 - nx * right, y1 - ny * right)
      ctx.closePath()
      ctx.fill()

      strokeCurve(0, size * 0.26, mark.opacity * 0.18)
      break
    }

    case 'paint': {
      const colorNoise = 0.92 + seeded(mark.seed + index) * 0.14

      // Soft underpaint + pigment body.
      strokeCurve(0, Math.max(0.8, size * 2.8), mark.opacity * 0.13)
      strokeCurve(0, Math.max(0.6, size * 2.05), mark.opacity * 0.26 * colorNoise)

      // Batched bristle passes for crisp texture without per-strand overhead.
      ctx.globalAlpha = mark.opacity * 0.2
      ctx.lineWidth = Math.max(0.45, size * 0.08)
      ctx.beginPath()
      for (let i = 0; i < 3; i++) {
        const offset =
          (seeded(mark.seed + i * 11.2) - 0.5) * size * 1.45
        traceCurve(offset)
      }
      ctx.stroke()

      ctx.globalAlpha = mark.opacity * 0.34
      ctx.lineWidth = Math.max(0.35, size * 0.045)
      ctx.beginPath()
      for (let i = 3; i < 6; i++) {
        const offset =
          (seeded(mark.seed + i * 11.2) - 0.5) * size * 1.45
        traceCurve(offset)
      }
      ctx.stroke()

      // Center filament.
      strokeCurve(0, size * 0.12, mark.opacity * 0.55)
      break
    }

    case 'hair': {
      ctx.globalAlpha = mark.opacity * 0.32
      ctx.lineWidth = Math.max(0.45, size * 0.022)
      ctx.beginPath()
      for (let i = 0; i < 4; i++) {
        const offset =
          (i - 3.5) * size * 0.19 +
          (seeded(mark.seed + i) - 0.5) * size * 0.07
        traceCurve(offset)
      }
      ctx.stroke()

      ctx.globalAlpha = mark.opacity * 0.56
      ctx.lineWidth = Math.max(0.45, size * 0.018)
      ctx.beginPath()
      for (let i = 4; i < 8; i++) {
        const offset =
          (i - 3.5) * size * 0.19 +
          (seeded(mark.seed + i) - 0.5) * size * 0.07
        traceCurve(offset)
      }
      ctx.stroke()
      break
    }

    case 'glow': {
      // Zero-shadowBlur additive glow layers for fast Canvas 2D compositing.
      ctx.globalCompositeOperation = 'lighter'
      strokeCurve(0, size * 3.1, mark.opacity * 0.11)
      strokeCurve(0, size * 1.55, mark.opacity * 0.25)
      strokeCurve(0, size * 0.52, mark.opacity * 0.85)
      break
    }
  }

  ctx.restore()
}

// Reconstruct exactly the interleaving of ink, beats and partial ribbons.
export function paintJournal(marks: PaintMark[]) {
  const journal: Array<({mark: PaintMark, index: number} | Growth) & {order: number}> = []
  for (const mark of marks) {
    for (let index = 1; index < mark.points.length; index++) {
      const point = mark.points[index]
      journal.push({ mark, index, order: point.order ?? 0 })
      if (point.form) {
        for (const pass of point.form.passes) journal.push({form: point.form, pass, order: pass.order})
      }
    }
  }
  return journal.sort((a, b) => a.order - b.order)
}

export function renderAutoArtwork(
  ctx: CanvasRenderingContext2D, width: number, height: number, marks: PaintMark[],
) {
  drawArtworkBackground(ctx, width, height)
  for (const item of paintJournal(marks)) {
    if ('form' in item) drawFormPass(ctx, width, height, item.form, item.pass)
    else drawPaintSegment(ctx, item.mark, item.index, width, height)
  }
}
