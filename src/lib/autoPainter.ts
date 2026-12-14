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

export function createPaintDirector(): PaintDirector {
  return {
    marks: [],
    active: null,
    elapsed: 0,
    voiceTime: 0,
    quietTime: 0,
    phraseDurationMs: 0,
    smoothedPitch: 0.5,
    x: 0.5,
    y: 0.5,
    heading: 0,
    nextId: 1,
  }
}

function pickBrush(selected: AutoBrush): StrokeBrush {
  if (selected !== 'surprise') return selected

  const choices: StrokeBrush[] = [
    'paint',
    'paint',
    'hair',
    'hair',
    'glow',
    'block',
  ]

  return choices[Math.floor(Math.random() * choices.length)]
}

export function advanceVocalPainter(
  director: PaintDirector,
  dtMs: number,
  vocalLevel: number,
  brush: AutoBrush,
  colors: string[],
  intensity: number,
  sensitivity: number,
  pitchMidi = 0,
): StrokeUpdate {
  const result: StrokeUpdate = {
    segments: [],
    started: false,
    finished: false,
  }

  if (!colors.length || director.marks.length >= 2000) {
    return result
  }

  const dt = clamp(dtMs, 0, 80)
  director.elapsed += dt

  if (Number.isFinite(pitchMidi) && pitchMidi > 0) {
    const pitchNorm = clamp((pitchMidi - 45) / 36, 0, 1)
    const alpha = 1 - Math.exp(-dt / 95)
    director.smoothedPitch += (pitchNorm - director.smoothedPitch) * alpha
  } else {
    const decay = 1 - Math.exp(-dt / 600)
    director.smoothedPitch += (0.5 - director.smoothedPitch) * decay
  }

  const startThreshold =
    0.11 + (100 - clamp(sensitivity, 0, 100)) * 0.0034

  const releaseThreshold = Math.max(0.025, startThreshold * 0.68)

  const activeStroke = director.active !== null
  const activeThreshold = activeStroke ? releaseThreshold : startThreshold

  const activeVoice =
    Number.isFinite(vocalLevel) && vocalLevel >= activeThreshold

  if (!activeVoice) {
    director.voiceTime = 0
    director.quietTime += dt

    if (director.active && director.quietTime >= 110) {
      director.active = null
      director.phraseDurationMs = 0
      result.finished = true
    }

    return result
  }

  director.quietTime = 0
  director.voiceTime += dt

  if (!director.active && director.voiceTime < 70) {
    return result
  }

  if (!director.active) {
    const id = director.nextId++
    director.phraseDurationMs = 0

    // Golden-angle orbital placement biased vertically by vocal pitch:
    // high notes anchor higher on canvas; low notes anchor lower.
    const orbit = id * 2.399963229728653
    const ring = 0.06 + 0.16 * Math.sqrt((id % 17) / 17)
    const jitterX = (seeded(id * 8.17) - 0.5) * 0.05
    const jitterY = (seeded(id * 5.23) - 0.5) * 0.05

    const pitchAnchorY = 0.72 - director.smoothedPitch * 0.44

    director.x = clamp(
      0.5 + Math.cos(orbit) * ring + jitterX,
      0.14,
      0.86,
    )

    director.y = clamp(
      pitchAnchorY + Math.sin(orbit) * ring * 0.55 + jitterY,
      0.14,
      0.86,
    )

    const lateral = id % 2 === 0 ? 0 : Math.PI
    director.heading =
      lateral +
      (0.5 - director.smoothedPitch) * 0.45 +
      (seeded(id * 3.11) - 0.5) * 0.55

    const selectedBrush = pickBrush(brush)
    const pointColor = lerpPaletteColor(colors, director.smoothedPitch)

    const mark: PaintMark = {
      id,
      brush: selectedBrush,
      points: [
        {
          x: director.x,
          y: director.y,
          pressure: 0.14,
          color: pointColor,
          pitchNorm: director.smoothedPitch,
        },
      ],
      size:
        0.002 + Math.pow(clamp(intensity, 0, 100) / 100, 1.4) * 0.03,
      color: pointColor,
      opacity: 0.74 + seeded(id * 9.3) * 0.14,
      seed: id * 17.37,
    }

    director.marks.push(mark)
    director.active = mark
    result.started = true
  }

  const mark = director.active
  if (!mark) return result

  director.phraseDurationMs += dt

  const strength = clamp(
    (vocalLevel - releaseThreshold) / Math.max(0.01, 1 - releaseThreshold),
    0,
    1,
  )

  // Sustained notes unlock wider, sweeping abstract arcs.
  const sustainRatio = clamp((director.phraseDurationMs - 300) / 3700, 0, 1)
  const speed = 0.032 + strength * 0.072 + sustainRatio * 0.038
  const distance = (speed * dt) / 1000

  const origin = mark.points[0]
  const last = mark.points[mark.points.length - 1]
  const pointCount = mark.points.length

  const drift =
    Math.sin(director.elapsed * 0.0011 + mark.seed) * 0.35 +
    Math.sin(director.elapsed * 0.00047 + mark.seed * 0.7) * 0.18

  const phraseAge = Math.min(1, pointCount / 90)
  director.heading +=
    Math.sin(director.elapsed * 0.002 + mark.seed * 0.1) * dt * 0.00055 +
    drift * dt * 0.00023 * (0.45 + phraseAge)

  // Long sustained phrases expand outward rather than collapsing into tight loops.
  const pullRadius = 0.11 + strength * 0.07 + sustainRatio * 0.17
  const distanceFromOrigin = Math.hypot(
    director.x - origin.x,
    director.y - origin.y,
  )

  if (distanceFromOrigin > pullRadius) {
    const returnAngle = Math.atan2(
      origin.y - director.y,
      origin.x - director.x,
    )

    const difference = Math.atan2(
      Math.sin(returnAngle - director.heading),
      Math.cos(returnAngle - director.heading),
    )

    director.heading +=
      clamp(difference, -1.2, 1.2) * Math.min(0.025, dt / 1600)
  }

  // Steer vertical trajectory gently toward current pitch height.
  const pitchTargetY = clamp(0.78 - director.smoothedPitch * 0.56, 0.14, 0.86)
  const verticalBias = clamp((pitchTargetY - director.y) * 2.2, -0.5, 0.5)
  const dirX = Math.cos(director.heading)
  const dirY = Math.sin(director.heading) + verticalBias * 0.18
  director.heading = Math.atan2(dirY, dirX)

  // Note-driven curvature on rising/falling melodies.
  if (Number.isFinite(pitchMidi) && pitchMidi > 0) {
    const previousPitch = director.lastPitch || 0
    if (previousPitch > 0) {
      const interval = pitchMidi - previousPitch
      if (Math.abs(interval) < 7) {
        director.pitchTurn =
          (director.pitchTurn ?? 0) * 0.78 +
          clamp(interval * 0.008, -0.024, 0.024)
      }
    }
    director.lastPitch = pitchMidi
  } else {
    director.lastPitch = 0
  }

  director.pitchTurn = (director.pitchTurn ?? 0) * Math.exp(-dt / 240)
  director.heading +=
    clamp(director.pitchTurn, -0.028, 0.028) * Math.min(1, dt / 20)

  let nextX = director.x + Math.cos(director.heading) * distance
  let nextY = director.y + Math.sin(director.heading) * distance

  if (nextX < 0.08 || nextX > 0.92 || nextY < 0.08 || nextY > 0.92) {
    const centerAngle = Math.atan2(0.5 - director.y, 0.5 - director.x)
    director.heading += clamp(
      Math.atan2(
        Math.sin(centerAngle - director.heading),
        Math.cos(centerAngle - director.heading),
      ),
      -0.065,
      0.065,
    )
    nextX = director.x + Math.cos(director.heading) * distance
    nextY = director.y + Math.sin(director.heading) * distance
  }

  director.x = clamp(nextX, 0.08, 0.92)
  director.y = clamp(nextY, 0.08, 0.92)

  // Calligraphic pressure: quick swell on attack, rich body during sustained notes.
  const growth = Math.min(1, pointCount / 10)
  const sustainBoost = 1 + sustainRatio * 0.32
  const taperOut =
    pointCount > 140
      ? Math.max(0.58, 1 - (pointCount - 140) / 420)
      : 1

  const targetPressure =
    (0.14 +
      Math.pow(strength, 1.25) *
        (0.2 + (clamp(intensity, 0, 100) / 100) * 0.85)) *
    growth *
    sustainBoost *
    taperOut

  const pressure =
    last.pressure + (targetPressure - last.pressure) * Math.min(1, dt / 75)

  const point: PaintPoint = {
    x: director.x,
    y: director.y,
    pressure: clamp(pressure, 0.06, 1.15),
    color: lerpPaletteColor(colors, director.smoothedPitch),
    pitchNorm: director.smoothedPitch,
  }

  if (Math.hypot(point.x - last.x, point.y - last.y) < 0.00004) {
    return result
  }

  mark.points.push(point)

  result.segments.push({
    mark,
    index: mark.points.length - 1,
  })

  if (mark.points.length >= 2400) {
    const continuation: PaintMark = {
      ...mark,
      id: director.nextId++,
      points: [{ ...point, pressure: point.pressure * 0.92 }],
    }

    director.marks.push(continuation)
    director.active = continuation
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

  let x1 = fx
  let y1 = fy
  let cx = (fx + tx) * 0.5
  let cy = (fy + ty) * 0.5
  let x2 = (fx + tx) * 0.5
  let y2 = (fy + ty) * 0.5

  if (index >= 2) {
    const prev = mark.points[index - 2]
    const px = prev.x * width
    const py = prev.y * height
    x1 = (px + fx) * 0.5
    y1 = (py + fy) * 0.5
    cx = fx
    cy = fy
    x2 = (fx + tx) * 0.5
    y2 = (fy + ty) * 0.5
  }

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
    ctx.quadraticCurveTo(cx + ox, cy + oy, x2 + ox, y2 + oy)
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
      for (let i = 0; i < 5; i++) {
        const offset =
          (seeded(mark.seed + index * 3.7 + i * 11.2) - 0.5) * size * 1.45
        traceCurve(offset)
      }
      ctx.stroke()

      ctx.globalAlpha = mark.opacity * 0.34
      ctx.lineWidth = Math.max(0.35, size * 0.045)
      ctx.beginPath()
      for (let i = 5; i < 10; i++) {
        const offset =
          (seeded(mark.seed + index * 3.7 + i * 11.2) - 0.5) * size * 1.45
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
          (seeded(mark.seed + i + index * 0.33) - 0.5) * size * 0.07
        traceCurve(offset)
      }
      ctx.stroke()

      ctx.globalAlpha = mark.opacity * 0.56
      ctx.lineWidth = Math.max(0.45, size * 0.018)
      ctx.beginPath()
      for (let i = 4; i < 8; i++) {
        const offset =
          (i - 3.5) * size * 0.19 +
          (seeded(mark.seed + i + index * 0.33) - 0.5) * size * 0.07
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
