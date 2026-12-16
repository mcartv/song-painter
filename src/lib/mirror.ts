import type { PaintMark } from './autoPainter'
import { drawArtworkBackground, drawPaintSegment } from './autoPainter'

export type MirrorMode =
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
  forEachMirrorPass(ctx, width, height, mirror, () => {
    drawPaintSegment(ctx, mark, index, width, height)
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

  const segments = marks.flatMap(mark => mark.points.slice(1).map((point, i) => ({
    mark, index: i + 1, order: point.order ?? 0,
  })))
  segments.sort((a, b) => a.order - b.order)
  for (const { mark, index } of segments) {
    drawMirroredSegment(ctx, mark, index, width, height, mirror)
  }
}
