import type { MusicFrame } from './liveMusic'

export type Composition = 'gesture' | 'organic' | 'geometric' | 'expressive'
export type Passage = 'opening' | 'verse' | 'rise' | 'refrain' | 'bridge' | 'ending'
export interface BrushPass {
  from: number
  to: number
  order: number
}

export interface Form {
  duration: number
  passes: BrushPass[]
  style: Composition
  root: number
  x: number
  y: number
  bend: number
  width: number
  color: string
  edge: string
  seed: number
  opacity: number
}

export function noise(k: number) {
  const n = Math.sin(k * 127.1 + 78.233) * 43758.5453
  return n - Math.floor(n)
}

const limit = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
const tau = Math.PI * 2

// A branching score shared by the foreground pen and its broad pigment layers.
// Positions are normalized so export and the live preview use identical geometry.
export class CompositionPlan {
  style: Composition
  seed: number
  passage: Passage = 'opening'
  fast = 0
  slow = 0
  count = 0
  lastForm = -Infinity
  private lastPeak = -Infinity
  private lastSection = 0
  private motifs = new Map<number, number>()
  private arms: number[]

  constructor(seed: number, style: Composition) {
    this.seed = seed % 100003
    this.style = style
    this.arms = Array.from({length: 7}, (_, i) =>
      -1.28 + i * 0.425 + (noise(this.seed + i) - 0.5) * 0.31)
  }

  listen(dt: number, time: number, energy: number, progress: number, drop: boolean) {
    this.fast += (energy - this.fast) * (1 - Math.exp(-dt / 750))
    this.slow += (energy - this.slow) * (1 - Math.exp(-dt / 8500))
    if (drop) this.lastPeak = time
    if (progress > 0.93) this.passage = 'ending'
    else if (time < 4500 && !drop) this.passage = 'opening'
    else if (drop || time - this.lastSection > 3200) {
      const next = drop || time - this.lastPeak < 4200 || this.fast > Math.max(0.58, this.slow * 1.28)
        ? 'refrain' : this.fast > this.slow + 0.07 ? 'rise'
        : this.fast < this.slow * 0.72 && time > 12000 ? 'bridge' : 'verse'
      if (this.passage !== next) this.lastSection = time
      this.passage = next
    }
  }

  anchor(pitch: number, phrase: number, occupancy: Uint16Array) {
    let best = Infinity
    let choice = {x: 0.5, y: 0.5, heading: 0}
    for (let j = 0; j < 22; j++) {
      const k = this.seed + phrase * 113 + j * 23
      const side = noise(k) < 0.5 ? -1 : 1
      const angle = this.arms[Math.floor(noise(k + 1) * this.arms.length)]
      const radius = 0.035 + noise(k + 2) * (phrase < 3 ? 0.18 : 0.36)
      const x = 0.5 + side * radius * Math.cos(angle)
      const y = 0.5 + radius * Math.sin(angle) * 1.06
      const cell = Math.floor(y * 12) * 12 + Math.floor(x * 12)
      const score = Math.log1p(occupancy[cell]) * 0.55 + Math.abs(y - (0.84 - pitch * 0.68)) +
        noise(k + 3) * 0.08
      if (score < best) {
        best = score
        const heading = Math.atan2(Math.sin(angle), side * Math.cos(angle))
        choice = {x, y, heading: heading + (radius > 0.27 ? Math.PI : 0)}
      }
    }
    return choice
  }

  // Repeated pitch/energy combinations recall an earlier branch. Long tracks
  // gradually space out major gestures, leaving room for quiet passages.
  form(time: number, pitch: number, f: MusicFrame, colors: string[], intensity: number): Form | undefined {
    const gap = Math.min(9500, 1100 + this.count * 195)
    if (time - this.lastForm < (f.drop ? 900 : gap)) return
    if (this.passage === 'ending' && this.count > 3) return
    const key = Math.round(pitch * 8) * 3 + Math.round(f.music * 2)
    const n = this.count++
    const seed = this.seed + n * 37
    const arm = this.motifs.get(key) ?? (n * 3 + Math.floor(this.seed % 7)) % 7
    this.motifs.set(key, arm)
    const angle = (this.style === 'geometric' ? Math.round(this.arms[arm] * 2) / 2 : this.arms[arm]) + (noise(seed + 2) - 0.5) * 0.29 + (0.5 - pitch) * 0.32
    const main = f.drop || n < 3 || this.passage === 'refrain'
    const power = limit(0.55 * f.music + 0.3 * f.vocal + 0.15 * f.bass, 0, 1)
    const span = limit(0.22 + 0.13 * power + (main ? 0.095 : 0) + noise(seed + 4) * 0.055, 0.18, 0.46)
    const root = 0.5 + (noise(seed + 5) - 0.5) * 0.22
    const ix = (arm + Math.round(pitch * 4) + Math.floor(n / 4)) % colors.length
    this.lastForm = time
    return {
      // Milliseconds of playback. Let a drop move faster, but keep it visible.
      duration: f.drop ? 680 : 1250 + span * 1800 - power * 520,
      passes: [],
      style: this.style, root, seed,
      x: 0.5 + Math.cos(angle) * span * (n % 2 ? -1 : 1),
      y: limit(0.5 + Math.sin(angle) * span, 0.055, 0.945),
      bend: (noise(seed + 6) - 0.5) * 0.46 + (this.passage === 'bridge' ? -0.08 : 0.025),
      width: (main ? 0.09 : 0.045) * (0.65 + power) * (0.4 + intensity / 100),
      color: colors[ix], edge: colors[(ix + 1) % colors.length],
      opacity: (main ? 0.83 : 0.56) / Math.sqrt(1 + n / 25),
    }
  }
}

// Each pass deposits only new pigment. Use a fixed path and interpolate its
// endpoints so previously painted bristles stay put as the tip advances.
export function drawFormPass(
  ctx: CanvasRenderingContext2D, w: number, h: number, form: Form, pass: BrushPass,
) {
  // Organic pigment is deposited directly by drawPaintSegment.
  if (form.style === 'organic' || form.style === 'gesture') return
  const {from, to} = pass
  if (to <= from) return
  const {style, seed, color, edge, opacity} = form
  const unit = Math.min(w, h)
  const dx = (form.x - 0.5) * w, dy = (form.y - form.root) * h
  const len = Math.max(1, Math.hypot(dx, dy))
  const nx = -dy / len, ny = dx / len
  const geometric = style === 'geometric'
  const dry = style === 'expressive'
  const steps = dry ? 42 : 26
  const width = unit * form.width * (dry ? 1.7 : 1)
  const bend = unit * form.bend
  const rootX = w * 0.5, rootY = h * form.root
  if (geometric) {
    // Interlocking translucent facets share a spine. Circular inlays mark
    // selected vertices and break up the angular silhouette.
    ctx.save()
    const x = rootX + dx, y = rootY + dy
    const offset = bend + (seed % 2 ? 1 : -1) * width * 1.6
    const jointX = rootX + dx * 0.58 + nx * offset
    const jointY = rootY + dy * 0.58 + ny * offset
    // Clip on whole device pixels. Adjacent antialiased diagonal clips would
    // leave fine seams in translucent facets, especially at high zoom.
    const matrix = ctx.getTransform()
    const horizontal = Math.abs(matrix.a * dx + matrix.c * dy) >= Math.abs(matrix.b * dx + matrix.d * dy)
    const project = (px: number, py: number) => horizontal
      ? matrix.a * px + matrix.c * py + matrix.e
      : matrix.b * px + matrix.d * py + matrix.f
    const radius = width * 0.46 * Math.hypot(matrix.a, matrix.b)
    const extent = [project(rootX, rootY), project(x, y), project(x - nx * width, y - ny * width),
      project(jointX, jointY) - radius, project(jointX, jointY) + radius]
    const lo = Math.floor(Math.min(...extent)) - 2
    const hi = Math.ceil(Math.max(...extent)) + 2
    const cut = (t: number) => Math.round(lo + (hi - lo) * (extent[1] >= extent[0] ? t : 1 - t))
    const start = cut(from), end = cut(to)
    ctx.resetTransform()
    ctx.beginPath()
    if (horizontal) ctx.rect(start, 0, end - start, ctx.canvas.height)
    else ctx.rect(0, start, ctx.canvas.width, end - start)
    ctx.clip()
    ctx.setTransform(matrix)
    const paths = [
      [rootX, rootY, jointX, jointY, x, y],
      [rootX, rootY, jointX, jointY, x - nx * width, y - ny * width],
      [x, y, jointX, jointY, rootX + dx * 0.32, rootY + dy * 0.32],
    ]
    paths.forEach(([ax, ay, bx, by, cx, cy], i) => {
      ctx.beginPath()
      ctx.moveTo(ax, ay)
      ctx.lineTo(bx, by)
      ctx.lineTo(cx, cy)
      ctx.closePath()
      ctx.fillStyle = [color, '#080d19', edge][i]
      ctx.globalAlpha = opacity * [0.92, 0.75, 0.4][i]
      ctx.fill()
      ctx.strokeStyle = i === 0 ? '#fff3d9' : color
      ctx.lineWidth = unit * 0.0012
      ctx.stroke()
    })
    if (noise(seed + 2) > 0.61) {
      ctx.beginPath()
      ctx.arc(jointX, jointY, width * 0.46, 0, tau)
      ctx.fillStyle = edge
      ctx.globalAlpha = opacity * 0.8
      ctx.fill()
      ctx.strokeStyle = '#f7dfbf'
      ctx.stroke()
    }
    ctx.restore()
    return
  }
  const trace = (offset: number, reverse: boolean, move: boolean, grain = 0, delay = 0) => {
    const start = limit((from - delay) / (1 - delay), 0, 1) * steps
    const end = limit((to - delay) / (1 - delay), 0, 1) * steps
    if (end <= start) return
    const vertex = (i: number, first: boolean) => {
      const t = i / steps
      const swell = Math.sin(Math.PI * t) ** (dry ? 0.42 : 1)
      const curve = bend * swell * (1.45 - 2.25 * t)
      const taper = swell * (1 - 0.65 * t)
      const k = reverse ? steps - i : i
      const j = Math.floor(k)
      const sample = (n: number) => noise(seed + n * 11 + grain)
      const jitter = dry ? (sample(j) + (sample(j+1) - sample(j)) * (k-j) - 0.5) * 0.47 : 0
      const dist = curve + (offset + jitter) * width * taper
      const x = rootX + dx * t + nx * dist, y = rootY + dy * t + ny * dist
      if (first && move) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    vertex(reverse ? end : start, true)
    if (reverse) {
      for (let i = Math.ceil(end) - 1; i > start; i--) vertex(i, false)
    } else {
      for (let i = Math.floor(start) + 1; i < end; i++) vertex(i, false)
    }
    vertex(reverse ? start : end, false)
  }
  ctx.save()
  const wash = ctx.createRadialGradient(rootX, rootY, 0, rootX, rootY, len)
  wash.addColorStop(0, '#111326')
  wash.addColorStop(0.42, color)
  wash.addColorStop(1, edge)
  for (const [lo, hi, alpha] of [[-1.35,1.1,0.11],[-0.7,0.72,0.72],[-0.55,0.09,0.62],[0.08,0.22,0.32]]) {
    ctx.beginPath()
    const delay = hi === 1.1 ? 0 : hi === 0.72 ? 0.025 : 0.065
    trace(lo, false, true, 0, delay)
    trace(hi, true, false, 0, delay)
    ctx.closePath()
    ctx.fillStyle = hi === 0.09 ? '#101220' : wash
    ctx.globalAlpha = opacity * alpha
    ctx.fill()
  }
  for (let i = 0; i < (dry ? 15 : 12); i++) {
    ctx.beginPath()
    trace((noise(seed + i * 3) - 0.5) * 2.1, false, true, i, 0.12 * noise(seed + i + 13))
    ctx.strokeStyle = i % 3 ? edge : '#fff3d9'
    ctx.lineWidth = unit * (dry ? 0.0038 : 0.00095)
    ctx.globalAlpha = opacity * (i === 0 ? 0.88 : dry ? 0.2 : 0.32)
    ctx.stroke()
  }
  if (dry) {
    ctx.fillStyle = edge
    for (let i = 0; i < 34; i++) {
      const t = noise(seed + i * 7)
      if (t < from || t >= to) continue
      const dist = width * (noise(seed + i * 9) - 0.5) * 2
      ctx.beginPath()
      ctx.arc(rootX + dx * t + nx * dist, rootY + dy * t + ny * dist,
        unit * (0.0006 + noise(seed + i) ** 4 * 0.005), 0, tau)
      ctx.fill()
    }
  }
  ctx.restore()
}
