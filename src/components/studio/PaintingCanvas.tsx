import { useCallback, useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { Download, RefreshCcw, Sparkles } from 'lucide-react'

import { LiveMusicAnalyzer } from '../../lib/liveMusic'
import type { Composition } from '../../lib/composition'
import type { AutoBrush } from '../../lib/autoPainter'
import { advanceVocalPainter, createPaintDirector } from '../../lib/autoPainter'
import { exportArtwork } from '../../lib/exportArtwork'
import { drawMirroredGrowth, drawMirroredSegment, renderMirroredArtwork } from '../../lib/mirror'
import type { MirrorMode } from '../../lib/mirror'
import { palettes } from '../../lib/palettes'

interface PaintingCanvasProps {
  canvasRef: RefObject<HTMLCanvasElement | null>
  audioRef: RefObject<HTMLAudioElement | null>
  exportRef: RefObject<((width: number, height: number) => void) | null>
  onExportClick: () => void
  song: string | null
  playing: boolean
  analyserRef: RefObject<AnalyserNode | null>
  sourceFile: File | null
  palette: number
  intensity: number
}

export default function PaintingCanvas({
  canvasRef,
  audioRef,
  exportRef,
  onExportClick,
  song,
  playing,
  analyserRef,
  sourceFile,
  palette,
  intensity,
}: PaintingCanvasProps) {
  const [style, setStyle] = useState<Composition>('gesture')
  const [brush, setBrush] = useState<AutoBrush>('paint')
  const [mirror, setMirror] = useState<MirrorMode>('echo')
  const [sourceMode, setSourceMode] = useState<'vocal' | 'music' | 'ensemble'>('ensemble')
  const [sensitivity, setSensitivity] = useState(70)
  const [strokeCount, setStrokeCount] = useState(0)
  const [followMood, setFollowMood] = useState(true)
  const [moodLabel, setMoodLabel] = useState('Listening')
  const [painting, setPainting] = useState(false)

  const seed = sourceFile ? Array.from(sourceFile.name + sourceFile.size).reduce(
    (hash, ch) => Math.imul(hash ^ ch.charCodeAt(0), 16777619) >>> 0, 2166136261,
  ) : 1
  const directorRef = useRef(createPaintDirector(seed, style))
  const contextRef = useRef<CanvasRenderingContext2D | null>(null)
  const analysisRef = useRef<LiveMusicAnalyzer | null>(null)
  const lastAudioTimeRef = useRef<number | null>(null)
  const lastPaintingRef = useRef(false)
  const sizeRef = useRef({ width: 0, height: 0, dpr: 1 })
  const configRef = useRef({ brush, sensitivity, palette, intensity, mirror, sourceMode, style, followMood })
  configRef.current = { brush, sensitivity, palette, intensity, mirror, sourceMode, style, followMood }

  const redrawLayer = useCallback(() => {
    const ctx = contextRef.current
    const { width, height } = sizeRef.current
    if (ctx && width > 0 && height > 0) {
      renderMirroredArtwork(ctx, width, height, directorRef.current.marks, configRef.current.mirror)
    }
  }, [])

  const resetArtwork = useCallback(() => {
    directorRef.current = createPaintDirector(seed, configRef.current.style)
    analysisRef.current = null
    lastAudioTimeRef.current = null
    lastPaintingRef.current = false
    setMoodLabel('Listening')
    setStrokeCount(0)
    setPainting(false)
    redrawLayer()
  }, [seed, redrawLayer])

  useEffect(() => { resetArtwork() }, [sourceFile, sourceMode, resetArtwork])
  useEffect(() => {
    const director = directorRef.current
    director.plan.style = style
    for (const mark of director.marks) {
      if (mark.pigment) mark.style = style
      for (const point of mark.points) {
        if (point.form) point.form.style = style
      }
    }
    redrawLayer()
  }, [style, mirror, redrawLayer])
  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return
    audio.addEventListener('seeking', resetArtwork)
    return () => audio.removeEventListener('seeking', resetArtwork)
  }, [audioRef, resetArtwork])

  // Render directly into the retained canvas; no full-size copy on every frame.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) return
    contextRef.current = ctx
    const resize = () => {
      const { width, height } = canvas.getBoundingClientRect()
      if (width <= 0 || height <= 0) return
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      sizeRef.current = { width, height, dpr }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      redrawLayer()
    }
    resize()
    let timer = 0
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer)
      timer = window.setTimeout(resize, 120)
    })
    observer.observe(canvas)
    return () => {
      window.clearTimeout(timer)
      observer.disconnect()
      contextRef.current = null
    }
  }, [canvasRef, redrawLayer])

  useEffect(() => {
    if (!playing) {
      lastAudioTimeRef.current = null
      lastPaintingRef.current = false
      setPainting(false)
      return
    }
    let animation = 0
    let lastUi = 0
    const render = () => {
      const audio = audioRef.current
      const analyser = analyserRef.current
      const ctx = contextRef.current
      const config = configRef.current
      const { width, height } = sizeRef.current
      if (audio && analyser && ctx && !audio.paused && !audio.seeking && width > 0 && height > 0) {
        const t = audio.currentTime
        const previous = lastAudioTimeRef.current
        const delta = previous === null ? 0.034 : t - previous
        // Sample at about 30 Hz, independently of display refresh rate.
        if (delta >= 0.031 || delta < 0) {
          if (delta > 0.25 || delta < 0) {
            analysisRef.current = null
            // Lift the pen after a dropped/background frame, don't invent missed music.
            directorRef.current.active = null
            directorRef.current.backingMs = 0
            directorRef.current.voiceTime = 0
            directorRef.current.phraseDurationMs = 0
            directorRef.current.notePitch = 0
          }
          const analysis = analysisRef.current ?? (analysisRef.current = new LiveMusicAnalyzer(analyser))
          const features = analysis.read(t)
          const level = config.sourceMode === 'music' ? features.music : features.vocal
          const pitch = config.sourceMode === 'music' ? 0 : features.pitch
          const event = config.sourceMode === 'vocal' ? { ...features, beat: false, drop: false } :
            config.sourceMode === 'music' ? { ...features, syllable: features.beat } : features
          const update = advanceVocalPainter(directorRef.current,
            delta > 0.25 || delta < 0 ? 34 : delta * 1000, level, config.brush,
            palettes[config.palette].colors, config.intensity, config.sensitivity, pitch, event,
            Number.isFinite(audio.duration) && audio.duration > 0 ? t / audio.duration : 0, config.followMood,
            config.sourceMode === 'ensemble', config.sourceMode !== 'vocal')
          for (const segment of update.segments) {
            drawMirroredSegment(ctx, segment.mark, segment.index, width, height, config.mirror)
          }
          for (const growth of update.growth) {
            drawMirroredGrowth(ctx, growth, width, height, config.mirror)
          }
          const active = directorRef.current.active !== null ||
            (config.style !== 'organic' && config.style !== 'gesture' && update.growth.length > 0)
          if (active !== lastPaintingRef.current) {
            setPainting(active)
            lastPaintingRef.current = active
          }
          if (update.started || update.segments.length > 1 || t - lastUi > 0.25) {
            setMoodLabel(directorRef.current.mood.label)
            setStrokeCount(directorRef.current.marks.length)
            lastUi = t
          }
          lastAudioTimeRef.current = t
        }
      }
      animation = requestAnimationFrame(render)
    }
    animation = requestAnimationFrame(render)
    return () => cancelAnimationFrame(animation)
  }, [playing, audioRef, analyserRef])

  exportRef.current = (width, height) => {
    exportArtwork(
      directorRef.current.marks,
      width,
      height,
      configRef.current.mirror,
    )
  }

  const controlStyle = {
    border: '1px solid rgba(180,166,201,0.28)',
    borderRadius: 10,
    background: '#211c2b',
    color: '#f1e9fa',
    padding: '9px 12px',
    fontSize: 12,
  }

  return (
    <section className="canvas-panel">
      <div className="canvas-top">
        <span>
          <span className="tiny-square" />
          VOCAL PAINT STUDIO
        </span>

        <span className="canvas-state">
          <span className="state-circle" />
          {painting
            ? 'PAINTING LIVE'
            : playing
              ? 'LISTENING TO MUSIC'
              : sourceFile
                ? 'READY TO PAINT'
                : 'AWAITING SONG'}
        </span>
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 10,
          padding: '12px 16px',
          borderBottom: '1px solid rgba(180,166,201,0.15)',
        }}
      >
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
          <input type="checkbox" checked={followMood} aria-label="Follow song mood"
            title="Adapt upcoming strokes to the sound of the song"
            onChange={event => setFollowMood(event.target.checked)} />
          Follow mood
        </label>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
          Composition
          <select
            aria-label="Composition"
            title="Repaint the current canvas in another style"
            value={style}
            onChange={event => setStyle(event.target.value as Composition)}
            style={controlStyle}
          >
            <option value="gesture">Gesture</option>
            <option value="organic">Organic</option>
            <option value="geometric">Geometric</option>
            <option value="expressive">Expressive</option>
          </select>
        </label>
        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 12,
          }}
        >
          Brush style
          <select
            aria-label="Vocal brush style"
            value={brush}
            onChange={(event) => setBrush(event.target.value as AutoBrush)}
            style={controlStyle}
          >
            <option value="surprise">Surprise Mix</option>
            <option value="block">Solid Block</option>
            <option value="paint">Paintbrush</option>
            <option value="hair">Hair Pen</option>
            <option value="glow">Soft Glow</option>
          </select>
        </label>

        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 12,
          }}
        >
          Source
          <select
            aria-label="Painting source"
            value={sourceMode}
            onChange={(event) =>
              setSourceMode(event.target.value as 'vocal' | 'music' | 'ensemble')
            }
            style={controlStyle}
          >
            <option value="ensemble">Vocals + rhythm</option>
            <option value="vocal">Vocals</option>
            <option value="music">Music / accompaniment</option>
          </select>
        </label>

        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 12,
          }}
        >
          Mirror
          <select
            aria-label="Canvas mirror mode"
            value={mirror}
            onChange={(event) => setMirror(event.target.value as MirrorMode)}
            style={controlStyle}
          >
            <option value="none">None</option>
            <option value="echo">Echo</option>
            <option value="vertical">Side by side</option>
            <option value="horizontal">Top / bottom</option>
            <option value="quad">Four quadrants</option>
            <option value="radial6">Radial 6×</option>
            <option value="radial8">Radial 8×</option>
          </select>
        </label>

        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 12,
          }}
        >
          Sensitivity
          <input
            aria-label="Vocal sensitivity"
            type="range"
            min={10}
            max={100}
            value={sensitivity}
            onChange={(event) => setSensitivity(Number(event.target.value))}
            style={{
              width: 90,
              accentColor: '#b58bdf',
            }}
          />
        </label>

        <button
          type="button"
          onClick={resetArtwork}
          style={{
            ...controlStyle,
            cursor: 'pointer',
            display: 'inline-flex',
            gap: 7,
            alignItems: 'center',
          }}
        >
          <RefreshCcw size={15} />
          New canvas
        </button>

        <button
          type="button"
          onClick={onExportClick}
          disabled={!song || strokeCount === 0}
          style={{
            ...controlStyle,
            cursor: 'pointer',
            display: 'inline-flex',
            gap: 7,
            alignItems: 'center',
          }}
        >
          <Download size={15} />
          Export PNG
        </button>
      </div>

      <div className="canvas-wrap">
        <canvas
          ref={canvasRef}
          aria-label="Vocal-driven continuous abstract artwork"
          style={{ pointerEvents: 'none' }}
        />

        {!sourceFile && (
          <div
            className="canvas-overlay"
            style={{ pointerEvents: 'none' }}
          >
            <span className="canvas-ornament">✦</span>
            <span>
              {'YOUR SONG BECOMES ART HERE'}
            </span>
          </div>
        )}
      </div>

      <div className="canvas-footer">
        <span>
          <Sparkles size={14} />
          {!sourceFile ? 'Upload one song to begin.'
            : playing ? (painting ? 'Painting the current phrase.' : 'Listening for the next phrase.')
            : strokeCount ? 'Switch composition to compare styles or press Play to continue.'
            : 'Press Play and let the music paint.'}
        </span>
        <span>{followMood && sourceFile ? moodLabel + ' · ' : ''}{strokeCount} STROKES</span>
      </div>
    </section>
  )
}

