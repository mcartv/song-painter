import type { MusicFrame } from './liveMusic'

const unit = (x: number) => Math.max(0, Math.min(1, x))

// A visual interpretation of the mix. The label uses hysteresis, while
// brush parameters interpolate continuously across all four corners.
export class SongMood {
  energy = 0.3
  light = 0.45
  private pulse = 0
  private surge = 0
  private intense = false
  private bright = false
  private heard = false

  get label() {
    if (!this.heard) return 'Listening'
    return this.intense ? (this.bright ? 'Euphoric' : 'Tense')
      : (this.bright ? 'Serene' : 'Melancholic')
  }

  listen(f: MusicFrame, ms: number) {
    const decay = Math.exp(-ms / 1600)
    // Impulses are counted once, independent of display frame rate.
    this.pulse = this.pulse * decay + (f.beat ? 0.27 : 0)
    this.surge = f.drop ? 1 : this.surge * Math.exp(-ms / 950)
    if (Math.max(f.music, f.vocal) < 0.025) return
    this.heard = true
    const energy = unit(0.45 * f.music + 0.55 * unit(this.pulse) + 0.32 * this.surge)
    const register = f.pitch > 0 ? unit((f.pitch - 47) / 28) : 0.5
    const light = unit(0.15 + 0.6 * unit(Math.sqrt(f.brightness) * 3) +
      0.35 * (0.5 + (register - 0.5) * f.confidence) - 0.24 * f.bass)
    this.energy += (energy - this.energy) * (1 - Math.exp(-ms / (f.drop ? 350 : 1250)))
    this.light += (light - this.light) * (1 - Math.exp(-ms / 1800))
    this.intense = this.energy > (this.intense ? 0.46 : 0.54)
    this.bright = this.light > (this.bright ? 0.45 : 0.55)
  }

  // Indigo to sea glass in quiet sections, crimson to gold at high energy.
  tint(rgb: number[]) {
    const dark = [68, 84, 201], pale = [116, 239, 210]
    const red = [235, 42, 68], gold = [255, 197, 60]
    const channels = dark.map((v, i) => {
      const quiet = v + (pale[i] - v) * this.light
      const loud = red[i] + (gold[i] - red[i]) * this.light
      return Math.round(rgb[i] * 0.33 + (quiet + (loud - quiet) * this.energy) * 0.67)
    })
    return 'rgb(' + channels.join(', ') + ')'
  }
}
