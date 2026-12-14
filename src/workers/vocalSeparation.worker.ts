import { analyzeTrackDsp } from '../lib/vocalDsp'

type StartMessage = {
  type: 'start'
  left: Float32Array
  right: Float32Array
  sampleRate: number
}

type WorkerResponse =
  | {
      type: 'progress'
      progress: number
    }
  | {
      type: 'complete'
      levels: Float32Array
      framesPerSecond: number
      pitches: Float32Array
      musicLevels: Float32Array
    }
  | {
      type: 'error'
      message: string
    }

function report(message: WorkerResponse) {
  self.postMessage(message)
}

self.onmessage = (event: MessageEvent<StartMessage>) => {
  if (event.data.type !== 'start') return

  const { left, right, sampleRate } = event.data

  try {
    report({ type: 'progress', progress: 0 })

    const result = analyzeTrackDsp(left, right, sampleRate, (progress) => {
      report({ type: 'progress', progress })
    })

    self.postMessage(
      {
        type: 'complete',
        levels: result.levels,
        framesPerSecond: result.framesPerSecond,
        pitches: result.pitches,
        musicLevels: result.musicLevels,
      },
      {
        transfer: [
          result.levels.buffer as ArrayBuffer,
          result.pitches.buffer as ArrayBuffer,
          result.musicLevels.buffer as ArrayBuffer,
        ],
      },
    )
  } catch (error) {
    report({
      type: 'error',
      message:
        error instanceof Error
          ? error.message
          : 'Vocal analysis failed.',
    })
  }
}

export {}
