import type { PaintMark, PaintPoint } from './autoPainter'

// One cross-section at each actual pen sample. Both edges share the same
// endpoints with the next strip, including when the singer changes direction.
export interface Nib {
  angle: number
  radius: number
}

export function nextNib(previous: Nib | undefined, heading: number, pressure: number,
  dt: number, age: number, width: number, beat: boolean): Nib {
  const angle = previous?.angle ?? heading
  const turn = Math.atan2(Math.sin(heading - angle), Math.cos(heading - angle))
  const attack = 1 - Math.exp(-age / 230)
  const target = width * pressure * attack * (beat ? 1.65 : 1)
  const radius = previous?.radius ?? 0
  return {
    angle: angle + turn * (1 - Math.exp(-dt / 120)),
    radius: radius + (target - radius) * (1 - Math.exp(-dt / 100)),
  }
}

export function drawOrganicStrip(ctx: CanvasRenderingContext2D, mark: PaintMark,
  from: PaintPoint, to: PaintPoint, w: number, h: number) {
  if (!from.nib || !to.nib || !mark.pigment) return
  const unit = Math.min(w, h)
  function edge(point: PaintPoint) {
    const { angle, radius } = point.nib!
    const x = Math.cos(angle) * w, y = Math.sin(angle) * h
    const scale = radius * unit / Math.max(1, Math.hypot(x, y))
    return { x: point.x * w, y: point.y * h, dx: -y * scale, dy: x * scale }
  }
  const a = edge(from), b = edge(to)
  const alpha = mark.opacity * (mark.brush === 'hair' ? 0.56 : 1)
  const pigment = to.pigment ?? mark.pigment
  const color = to.color ?? mark.color
  ctx.save()
  function strip(lo: number, hi: number, pigment: string, strength: number) {
    ctx.fillStyle = pigment
    ctx.globalAlpha = strength * alpha
    ctx.beginPath()
    ctx.moveTo(a.x + lo*a.dx, a.y + lo*a.dy)
    ctx.lineTo(b.x + lo*b.dx, b.y + lo*b.dy)
    ctx.lineTo(b.x + hi*b.dx, b.y + hi*b.dy)
    ctx.lineTo(a.x + hi*a.dx, a.y + hi*a.dy)
    ctx.closePath()
    ctx.fill()
  }
  strip(-1.16, 1.16, color, 0.24)
  strip(-0.85, 0.78, pigment, 0.65)
  strip(-0.72, -0.14, '#101225', 0.55)
  strip(0.08, 0.62, color, 0.74)
  ctx.lineWidth = Math.max(0.55, unit * 0.00125)
  ctx.strokeStyle = pigment
  ctx.globalAlpha = alpha * 0.85
  ctx.beginPath()
  for (const offset of [-1.08, -0.92, -0.46, 0.34, 0.73, 1]) {
    ctx.moveTo(a.x + a.dx * offset, a.y + a.dy * offset)
    ctx.lineTo(b.x + b.dx * offset, b.y + b.dy * offset)
  }
  ctx.stroke()
  ctx.restore()
}
