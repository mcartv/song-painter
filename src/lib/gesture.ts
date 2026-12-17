import type { PaintMark } from './autoPainter'
import type { Passage } from './composition'
import type { SongMood } from './songMood'

function noise(seed: number) {
  const n = Math.sin(seed * 37.713) * 43758.5453
  return n - Math.floor(n)
}

const techniques = {
  sorrow:   { travel: 1.05, turn: 0.19, width: 0.56, ink: '#769bd8' },
  memory:   { travel: 1.28, turn: 0.24, width: 0.86, ink: '#efb077' },
  hope:     { travel: 1.45, turn: 0.33, width: 0.72, ink: '#a6fbe7' },
  restless: { travel: 0.84, turn: 1.38, width: 0.28, ink: '#db93ba' },
  force:    { travel: 2.05, turn: 0.26, width: 1.64, ink: '#ff4835' },
  joy:      { travel: 1.6, turn: 0.68, width: 1.12, ink: '#ffcf50' },
}
type Intent = keyof typeof techniques

export function intentFor(mood?: SongMood): Intent {
  if (!mood) return 'memory'
  if (mood.energy > 0.52) {
    if (mood.light > 0.52) return 'joy'
    return mood.energy > 0.69 ? 'force' : 'restless'
  }
  return mood.light < 0.37 ? 'sorrow' : mood.light < 0.54 ? 'memory' : 'hope'
}

// Build a family of related paths from an off-centre focus. No path is
// drawn here. The singer still determines each segment and its duration.
export function beginGesture(seed: number, phrase: number, pitch: number, intent: Intent) {
  const k = seed + phrase * 31
  const u = noise(k + 1) - 0.5, v = noise(k + 2) - 0.5
  const x = 0.28 + noise(seed + 91) * 0.23
  const y = 0.47 + noise(seed + 17) * 0.16 - (pitch - 0.5) * 0.24
  const tilt = (noise(seed + 5) - 0.5) * 0.52
  switch (intent) {
    case 'sorrow': return { x: x + u * 0.25, y: y - 0.26 + v * 0.21, heading: 1.57 + tilt + u * 0.4 }
    case 'memory': return { x: 0.36 + u * 0.46, y: y + v * 0.14, heading: tilt + v * 0.3 }
    case 'hope': return { x: x + u * 0.26, y: y + 0.19 + v * 0.15, heading: -1.15 + u + tilt }
    case 'restless': return { x: x + u * 0.36, y: y + v * 0.54, heading: u * 6.28 }
    case 'force': return { x: 0.28 + u * 0.32, y: 0.72 - u * 0.28 + v * 0.23, heading: -1.13 + tilt + v * 0.55 }
    case 'joy': {
      const angle = phrase * 2.4 + tilt
      return { x: x + 0.09 * Math.cos(angle), y: y + 0.12 * Math.sin(angle), heading: angle }
    }
  }
}

export function gesturePlan(intent: Intent, passage: Passage, seed: number, progress: number, phrase: number) {
  const technique = techniques[intent]
  const detail = passage === 'ending'
  // Reserve heavy paint for a few voices as the canvas fills.
  const accent = passage === 'refrain' || passage === 'rise'
  const strong = !detail && noise(seed) < (accent ? 0.64 : 0.23) / Math.sqrt(1 + phrase / 24)
  const density = 1 / Math.sqrt(1 + phrase / 18)
  const scale = detail ? 0.16 : passage === 'opening' ? 0.42 : strong ? 1.3 : Math.max(0.21, 0.57 * density)
  return { ...technique, intent, width: technique.width * scale,
    opacity: detail ? 0.97 : strong ? 0.86 : (0.32 + progress * 0.18) * density, detail, passage }
}

export type Gesture = ReturnType<typeof gesturePlan>

// Sweep a broken flat brush between adjacent samples. Individual bristles
// keep their offsets for the entire phrase, including replay at export size.
export function drawGesture(ctx: CanvasRenderingContext2D, mark: PaintMark, index: number,
  w: number, h: number) {
  const a = mark.points[index - 1], b = mark.points[index]
  const g = b.gesture
  if (!g) return
  const seed = mark.seed
  const unit = Math.min(w, h)
  const x = a.x * w, y = a.y * h, X = b.x * w, Y = b.y * h
  const angle = b.nib?.angle ?? 0
  const length = Math.max(1, Math.hypot(Math.cos(angle) * w, Math.sin(angle) * h))
  const nx = -Math.sin(angle) * h / length, ny = Math.cos(angle) * w / length
  const size = mark.brush === 'hair' ? 0.27 : mark.brush === 'block' ? 1.45 : 1
  const radius = Math.max(0.55, (b.nib?.radius ?? 0.01) * unit * size)
  const ink = !b.pigment ? mark.pigment ?? mark.color : g.detail ? '#fff3cb' : g.ink
  const paint = b.color ?? mark.color
  const alpha = ctx.globalAlpha * g.opacity
  ctx.save()
  ctx.lineCap = mark.brush === 'block' ? 'square' : 'round'
  function line(offset: number, width: number, color: string, opacity: number) {
    ctx.globalAlpha = alpha * opacity
    ctx.strokeStyle = color
    ctx.lineWidth = Math.max(0.45, width * radius)
    ctx.beginPath()
    ctx.moveTo(x + nx * offset * radius, y + ny * offset * radius)
    ctx.lineTo(X + nx * offset * radius, Y + ny * offset * radius)
    ctx.stroke()
  }
  if (mark.brush === 'glow' || g.intent === 'memory') line(0, 3.6, paint, 0.12)
  if (g.intent !== 'restless' || noise(seed + index) > 0.3) {
    line(0, 1.15, paint, 0.72)
    line(-0.19, 0.56, ink, 0.88)
  }
  for (let i = 0; i < 12; i++) {
    const k = seed + i * 13
    const grain = noise(k + index * 0.7)
    if (grain < (g.intent === 'restless' ? 0.69 : 0.16)) continue
    const offset = (noise(k) - 0.5) * 2.5
    line(offset, 0.03 + noise(k + 3) * 0.16, i % 4 === 0 ? '#fff1ce' :
      i % 3 === 0 ? '#171125' : i % 2 ? ink : paint, 0.32 + grain * 0.65)
  }
  if (g.intent === 'sorrow') line(1.4, 0.09, ink, 0.46)
  if (g.intent === 'force' || g.intent === 'joy') {
    const k = seed + index * 73
    if (noise(k) > 0.65) {
      ctx.fillStyle = ink
      ctx.globalAlpha = alpha
      ctx.beginPath()
      ctx.arc(X + (noise(k+1)-0.5)*radius*5, Y + (noise(k+2)-0.5)*radius*5,
        Math.max(0.45, radius * noise(k+3) * 0.17), 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.restore()
}
