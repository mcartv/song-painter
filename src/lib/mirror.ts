import type { Growth, PaintMark } from './autoPainter'
import { drawFormPass } from './composition'
import { drawArtworkBackground, drawPaintSegment, paintJournal } from './autoPainter'

export type MirrorMode =
  | 'echo'
  | 'none'
  | 'vertical'
  | 'horizontal'
  | 'quad'
  | 'radial6'
  | 'radial8'

function withPass(
  ctx: CanvasRenderingContext2D,
  setup: (() => void) | null,
  draw: () => void,
) {
  if (!setup) {
    draw()
    return
  }

  ctx.save()
  setup()
  draw()
  ctx.restore()
}

function forEachMirrorPass(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  mirror: MirrorMode,
  draw: () => void,
) {
  switch (mirror) {
    case 'echo':
    case 'vertical':
      withPass(ctx, null, draw)
      withPass(
        ctx,
        () => {
          ctx.translate(width, 0)
          ctx.scale(-1, 1)
        },
        draw,
      )
      break

    case 'horizontal':
      withPass(ctx, null, draw)
      withPass(
        ctx,
        () => {
          ctx.translate(0, height)
          ctx.scale(1, -1)
        },
        draw,
      )
      break

    case 'quad':
      withPass(ctx, null, draw)
      withPass(
        ctx,
        () => {
          ctx.translate(width, 0)
          ctx.scale(-1, 1)
        },
        draw,
      )
      withPass(
        ctx,
        () => {
          ctx.translate(0, height)
          ctx.scale(1, -1)
        },
        draw,
      )
      withPass(
        ctx,
        () => {
          ctx.translate(width, height)
          ctx.scale(-1, -1)
        },
        draw,
      )
      break

    case 'radial6':
    case 'radial8': {
      const count = mirror === 'radial6' ? 6 : 8
      const cx = width * 0.5
      const cy = height * 0.5
      const step = (Math.PI * 2) / count

      for (let i = 0; i < count; i++) {
        withPass(
          ctx,
          () => {
            ctx.translate(cx, cy)
            ctx.rotate(i * step)
            if (i % 2 === 1) {
              ctx.scale(-1, 1)
            }
            ctx.translate(-cx, -cy)
          },
          draw,
        )
      }
      break
    }

    default:
      draw()
  }
}

export function drawMirroredSegment(
  ctx: CanvasRenderingContext2D,
  mark: PaintMark,
  index: number,
  width: number,
  height: number,
  mirror: MirrorMode,
) {
  if (mirror === 'echo') {
    drawPaintSegment(ctx, mark, index, width, height)
    const phase = mark.seed * 1.79
    ctx.save()
    ctx.translate(width * (0.93 + 0.05 * Math.sin(phase)), height * (0.06 + 0.05 * Math.cos(phase)))
    ctx.scale(-0.88, 0.88)
    ctx.globalAlpha = 0.51
    drawPaintSegment(ctx, mark, index, width, height)
    ctx.restore()
    return
  }
  forEachMirrorPass(ctx, width, height, mirror, () => {
    drawPaintSegment(ctx, mark, index, width, height)
  })
}

export function drawMirroredGrowth(
  ctx: CanvasRenderingContext2D, growth: Growth, width: number, height: number, mirror: MirrorMode,
) {
  if (growth.form.style === 'organic' || growth.form.style === 'gesture') return
  forEachMirrorPass(ctx, width, height, mirror, () => {
    drawFormPass(ctx, width, height, growth.form, growth.pass)
  })
}

export function renderMirroredArtwork(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  marks: PaintMark[],
  mirror: MirrorMode,
) {
  drawArtworkBackground(ctx, width, height)

  for (const item of paintJournal(marks)) {
    if ('form' in item) drawMirroredGrowth(ctx, item, width, height, mirror)
    else drawMirroredSegment(ctx, item.mark, item.index, width, height, mirror)
  }
}
