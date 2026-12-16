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
}

export interface PaintMark {
  id: number
  brush: StrokeBrush
  points: PaintPoint[]
  size: number
  color: string
  opacity: number
  seed: number
}

export interface PaintDirector {
  lastPitch?: number
  pitchTurn?: number
  phraseDurationMs: number
  smoothedPitch: number
  marks: PaintMark[]
  active: PaintMark | null
  elapsed: number
  voiceTime: number
  quietTime: number
  x: number
  y: number
  heading: number
  nextId: number
  sequence: number
  seed: number
  occupancy: Uint16Array
  notePitch: number
  lastTurn: number
  lastAccent: number
  phraseCount: number
}

export interface StrokeUpdate {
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

export function lerpPaletteColor(colors: string[], t: number): string {
  if (colors.length === 0) return '#ffffff'
  if (colors.length === 1) return colors[0]

  const clamped = clamp(t, 0, 1)
  const scaled = clamped * (colors.length - 1)
  const index = Math.min(colors.length - 2, Math.floor(scaled))
  const frac = scaled - index

  const [r1, g1, b1] = parseHexRgb(colors[index])
  const [r2, g2, b2] = parseHexRgb(colors[index + 1])

  const r = Math.round(r1 + (r2 - r1) * frac)
  const g = Math.round(g1 + (g2 - g1) * frac)
  const b = Math.round(b1 + (b2 - b1) * frac)

  return `rgb(${r}, ${g}, ${b})`
}

export function createPaintDirector(seed = 1): PaintDirector {
  return {
    marks: [], active: null, elapsed: 0, voiceTime: 0, quietTime: 0,
    phraseDurationMs: 0, smoothedPitch: 0.5, x: 0.5, y: 0.5,
    heading: 0, nextId: 1, sequence: 0, seed, occupancy: new Uint16Array(144),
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

function chooseAnchor(d: PaintDirector) {
  // Pitch sets the preferred height; occupancy and seeded candidates prevent
  // repeated central starts. Keep a margin for export and brush widths.
  let best = Infinity, bx = 0.5, by = 0.5
  const targetY = 0.82 - d.smoothedPitch * 0.64
  for (let i = 0; i < 20; i++) {
    const k = d.seed + d.phraseCount * 109 + i * 17
    const x = 0.12 + seeded(k) * 0.76
    const y = clamp(targetY + (seeded(k + 9) - 0.5) * 0.55, 0.12, 0.88)
    const score = Math.log1p(d.occupancy[cell(x, y)]) * 0.7 +
      Math.abs(y - targetY) * 2 + seeded(k + 5) * 0.13
    if (score < best) { best = score; bx = x; by = y }
  }
  d.x = bx; d.y = by
  const direction = seeded(d.seed + d.phraseCount * 11) * Math.PI * 2
  // Near the border, start inward rather than clamp a stroke to the edge.
  const inward = Math.atan2(0.5 - by, 0.5 - bx)
  d.heading = Math.hypot(bx - 0.5, by - 0.5) > 0.27
    ? inward + (seeded(d.seed + d.phraseCount * 21) - 0.5) * 1.4
    : direction
}

function addAccent(d: PaintDirector, f: MusicFrame, colors: string[], intensity: number, result: StrokeUpdate) {
  const id = d.nextId++
  const seed = d.seed + id * 17.37
  const angle = d.heading + Math.PI / 2
  const cx = d.active ? d.x : 0.18 + seeded(seed) * 0.64
  const cy = d.active ? d.y : 0.18 + seeded(seed + 2) * 0.64
  const radius = (f.drop ? 0.14 : 0.035 + f.bass * 0.045) * (0.6 + intensity / 220)
  const count = f.drop ? 3 : 1
  for (let i = 0; i < count; i++) {
    const a = angle + (i - (count - 1) / 2) * 0.48
    const dx = Math.cos(a) * radius, dy = Math.sin(a) * radius
    const color = lerpPaletteColor(colors, f.brightness > 0.2 ? 0.9 : 0.16 + f.bass * 0.35)
    const mark: PaintMark = {
      id: i === 0 ? id : d.nextId++, brush: f.drop ? 'block' : 'hair',
      size: f.drop ? 0.013 : 0.005, opacity: f.drop ? 0.55 : 0.48, color, seed: seed + i,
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
  features?: MusicFrame,
): StrokeUpdate {
  const d = director
  const result: StrokeUpdate = { segments: [], started: false, finished: false }
  if (!colors.length || !Number.isFinite(dtMs) || dtMs <= 0) return result
  const dt = clamp(dtMs, 0, 100)
  d.elapsed += dt
  if (pitchMidi > 0 && Number.isFinite(pitchMidi)) {
    const norm = clamp((pitchMidi - 45) / 36, 0, 1)
    d.smoothedPitch += (norm - d.smoothedPitch) * (1 - Math.exp(-dt / 65))
  }
  const threshold = 0.085 + (100 - clamp(sensitivity, 0, 100)) * 0.0025
  const activeVoice = Number.isFinite(vocalLevel) && vocalLevel >= threshold * (d.active ? 0.65 : 1)
  if (!activeVoice) {
    d.voiceTime = 0; d.quietTime += dt
    if (d.active && d.quietTime >= 100) {
      d.active = null; d.phraseDurationMs = 0; d.notePitch = 0; result.finished = true
    }
  } else {
    d.voiceTime += dt; d.quietTime = 0
    if (!d.active && d.voiceTime >= 55) {
      d.phraseCount++
      chooseAnchor(d)
      const id = d.nextId++, seed = d.seed + id * 17.37
      const color = lerpPaletteColor(colors, d.smoothedPitch)
      d.active = { id, brush: pickBrush(brush, seed), points: [{x:d.x,y:d.y,pressure:0.24,color}],
        size: 0.003 + (clamp(intensity, 0, 100) / 100) ** 1.3 * 0.025,
        color, opacity: 0.7 + seeded(seed) * 0.2, seed }
      d.marks.push(d.active)
      d.phraseDurationMs = 0; d.notePitch = pitchMidi; d.lastTurn = d.elapsed
      result.started = true
    }
    const mark = d.active
    if (mark) {
      d.phraseDurationMs += dt
      const interval = pitchMidi > 0 && d.notePitch > 0 ? pitchMidi - d.notePitch : 0
      // Only rotate on a note/syllable event, not continuous drift or vibrato.
      if (d.elapsed - d.lastTurn > 95 && (features?.syllable || Math.abs(interval) > 1.8)) {
        const direction = interval !== 0 && Math.abs(interval) > 0.8
          ? (interval > 0 ? -1 : 1) * (Math.cos(d.heading) >= 0 ? 1 : -1)
          : (seeded(mark.seed + d.sequence) > 0.5 ? 1 : -1)
        d.heading += direction * clamp(0.45 + Math.abs(interval) * 0.12, 0.45, 1.45)
        if (pitchMidi > 0) d.notePitch = pitchMidi
        d.lastTurn = d.elapsed
      } else if (!d.notePitch && pitchMidi > 0) d.notePitch = pitchMidi
      const strength = clamp(vocalLevel, 0, 1)
      const distance = (0.075 + strength * 0.095) * dt / 1000
      let nx = d.x + Math.cos(d.heading) * distance
      let ny = d.y + Math.sin(d.heading) * distance
      // A long sustain is straight until it hits the safe canvas boundary;
      // reflect rather than pinning the brush to the edge.
      if (nx < 0.06 || nx > 0.94) { d.heading = Math.PI - d.heading; nx = d.x + Math.cos(d.heading) * distance }
      if (ny < 0.06 || ny > 0.94) { d.heading = -d.heading; ny = d.y + Math.sin(d.heading) * distance }
      d.x = clamp(nx, 0.06, 0.94); d.y = clamp(ny, 0.06, 0.94)
      const last = mark.points[mark.points.length - 1]
      const pressure = last.pressure + (0.15 + strength * 0.8 - last.pressure) * Math.min(1, dt / 85)
      const p = { x:d.x, y:d.y, pressure, color:lerpPaletteColor(colors,d.smoothedPitch), pitchNorm:d.smoothedPitch, order:++d.sequence }
      if (Math.hypot(p.x-last.x,p.y-last.y)>0.0003) {
        mark.points.push(p); occupy(d,p.x,p.y)
        result.segments.push({mark,index:mark.points.length-1})
      }
    }
  }
  if (features?.beat && d.elapsed - d.lastAccent > 150) {
    addAccent(d, features, colors, intensity, result)
    d.lastAccent = d.elapsed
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
    width * 0.45,
    height * 0.42,
    0,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.8,
  )

  gradient.addColorStop(0, '#24202c')
  gradient.addColorStop(0.55, '#17141e')
  gradient.addColorStop(1, '#0e0c13')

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

export function renderAutoArtwork(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  marks: PaintMark[],
) {
  drawArtworkBackground(ctx, width, height)

  for (const mark of marks) {
    for (let i = 1; i < mark.points.length; i++) {
      drawPaintSegment(ctx, mark, i, width, height)
    }
  }
}

