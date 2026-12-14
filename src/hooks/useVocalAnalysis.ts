import { useCallback, useEffect, useRef, useState } from 'react'

export interface VocalAnalysis {
  levels: Float32Array
  framesPerSecond: number
  pitches?: Float32Array
  musicLevels?: Float32Array
}

export type AnalysisStatus = 'idle' | 'loading' | 'processing' | 'ready' | 'error'

export interface AnalysisState {
  status: AnalysisStatus
  progress: number
  data: VocalAnalysis | null
  error: string | null
}

type WorkerMessage =
  | { type: 'progress'; progress: number }
  | {
      type: 'complete'
      levels: Float32Array
      framesPerSecond: number
      pitches?: Float32Array
      musicLevels?: Float32Array
    }
  | { type: 'error'; message: string }

const EMPTY: AnalysisState = {
  status: 'idle',
  progress: 0,
  data: null,
  error: null,
}

const MAX_FILE_BYTES = 100 * 1024 * 1024

export function useVocalAnalysis(file: File | null) {
  const [state, setState] = useState<AnalysisState>(EMPTY)
  const [cancelledFile, setCancelledFile] = useState<File | null>(null)
  const workerRef = useRef<Worker | null>(null)

  const cancel = useCallback(() => {
    workerRef.current?.terminate()
    workerRef.current = null
    setCancelledFile(file)
    setState(EMPTY)
  }, [file])

  useEffect(() => {
    if (!file || file === cancelledFile) {
      setState(EMPTY)
      return
    }

    let stopped = false
    let worker: Worker | null = null
    let context: AudioContext | null = null
    setState({ status: 'loading', progress: 0, data: null, error: null })

    const run = async () => {
      try {
        if (file.size > MAX_FILE_BYTES) {
          throw new Error(
            'Audio is over 100 MB. Use a smaller compressed audio file to avoid browser memory exhaustion.',
          )
        }

        context = new AudioContext()
        const raw = await file.arrayBuffer()
        if (stopped) return

        const decoded = await context.decodeAudioData(raw)
        if (stopped) return

        if (decoded.length === 0) {
          throw new Error('The audio file is empty.')
        }

        const sampleRate = decoded.sampleRate
        const left = decoded.getChannelData(0).slice()
        const right = (
          decoded.numberOfChannels > 1
            ? decoded.getChannelData(1)
            : decoded.getChannelData(0)
        ).slice()

        worker = new Worker(
          new URL('../workers/vocalSeparation.worker.ts', import.meta.url),
          { type: 'module' },
        )
        workerRef.current = worker

        const stopWorker = () => {
          worker?.terminate()
          if (workerRef.current === worker) {
            workerRef.current = null
          }
        }

        worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
          if (stopped) return
          const message = event.data

          if (message.type === 'error') {
            stopWorker()
            setState((previous) => ({
              ...previous,
              status: 'error',
              error: message.message,
            }))
            return
          }

          if (message.type === 'progress') {
            const clamped = Math.min(99, Math.max(0, Math.round(message.progress)))
            setState((previous) => ({
              ...previous,
              status: 'processing',
              progress: clamped,
            }))
            return
          }

          stopWorker()
          setState({
            status: 'ready',
            progress: 100,
            data: {
              levels: message.levels,
              framesPerSecond: message.framesPerSecond,
              pitches: message.pitches,
              musicLevels: message.musicLevels,
            },
            error: null,
          })
        }

        worker.onerror = (event: ErrorEvent) => {
          if (stopped) return
          stopWorker()
          setState((previous) => ({
            ...previous,
            status: 'error',
            error: event.message || 'Background vocal processing failed.',
          }))
        }

        setState({ status: 'processing', progress: 0, data: null, error: null })
        worker.postMessage(
          { type: 'start', left, right, sampleRate },
          [left.buffer as ArrayBuffer, right.buffer as ArrayBuffer],
        )
      } catch (error) {
        if (stopped) return
        worker?.terminate()
        if (workerRef.current === worker) {
          workerRef.current = null
        }
        setState({
          status: 'error',
          progress: 0,
          data: null,
          error: error instanceof Error ? error.message : 'Unable to analyze audio.',
        })
      } finally {
        if (context && context.state !== 'closed') {
          void context.close().catch(() => {})
        }
      }
    }

    void run()

    return () => {
      stopped = true
      worker?.terminate()
      if (workerRef.current === worker) {
        workerRef.current = null
      }
      if (context && context.state !== 'closed') {
        void context.close().catch(() => {})
      }
    }
  }, [file, cancelledFile])

  return { ...state, cancel }
}
