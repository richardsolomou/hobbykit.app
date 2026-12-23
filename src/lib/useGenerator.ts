import { posthog } from 'posthog-js'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { PartConfig } from '@/core/geometry/types'
import { failureError, LOAD_FAILED, Refusal, workerLoadError } from '@/worker/failure'
import type { MeshData, WorkerReply, WorkerRequest } from '@/worker/protocol'

/**
 * Owns the geometry worker. Previews supersede one another: dragging a dimension
 * only ever renders the newest config, and every reply is a finished preview, so
 * nothing here reports a pending state.
 */
/** A preview slower than this is reported, once per part a visit, so slow geometry shows up without a report per drag step. */
const SLOW_PREVIEW_MS = 2000

export function useGenerator(config: PartConfig) {
  const worker = useRef<Worker>(null)
  const nextId = useRef(0)
  const building = useRef(false)
  const queued = useRef<PartConfig>(undefined)
  const sent = useRef<PartConfig>(undefined)
  const sentAt = useRef(0)
  const reportedSlow = useRef(new Set<string>())
  const reportedFailures = useRef(new Set<string>())
  const warm = useRef(false)

  const [preview, setPreview] = useState<MeshData>()
  /** The config the preview was built from, which lags the one on screen until its build lands. */
  const [built, setBuilt] = useState<PartConfig>()
  const [grams, setGrams] = useState<number>()
  const [error, setError] = useState<Error>()
  /** How long the newest reply took to build, in milliseconds. */
  const [buildMs, setBuildMs] = useState<number>()

  /** Sends one config and remembers it is the one whose reply matters. */
  const send = useCallback((next: PartConfig) => {
    const id = ++nextId.current
    sent.current = next
    sentAt.current = performance.now()
    building.current = true
    worker.current?.postMessage({ id, config: next } satisfies WorkerRequest)
  }, [])

  /** Called on every reply: start the newest config that arrived while busy. */
  const drain = useCallback(() => {
    building.current = false
    const next = queued.current
    queued.current = undefined
    if (next) send(next)
  }, [send])

  useEffect(() => {
    const instance = new Worker(new URL('../worker/geometry.worker.ts', import.meta.url), { type: 'module' })
    worker.current = instance
    /** Shows a failure and reports it, unless it is a refusal, once per part and message a visit: a broken build fails on every drag step. */
    const fail = (failure: Error) => {
      setError(failure)
      const part = sent.current?.kind ?? 'base'
      const key = `${part} ${failure.message}`
      if (failure instanceof Refusal || reportedFailures.current.has(key)) return
      reportedFailures.current.add(key)
      posthog.captureException(failure, { build: 'preview', part })
    }
    instance.onerror = (event) => {
      event.preventDefault()
      fail(workerLoadError(event))
    }
    instance.onmessage = (event: MessageEvent<WorkerReply>) => {
      const reply = event.data
      if (reply.id !== nextId.current) return // a newer config is already in flight
      const ms = Math.round(performance.now() - sentAt.current)
      const part = sent.current?.kind ?? 'base'
      setBuildMs(ms)
      if (ms > SLOW_PREVIEW_MS && !reportedSlow.current.has(part)) {
        reportedSlow.current.add(part)
        posthog.capture('preview_slow', { build_ms: ms })
      }
      const first = !warm.current
      warm.current ||= reply.kind === 'mesh' || reply.failure.cause !== 'load'
      if (reply.kind === 'error') {
        fail(failureError(reply))
      } else {
        // The first build also waits for the WASM module and the font, so it is told apart.
        posthog.metrics?.histogram('preview.duration', ms, { unit: 'ms', attributes: { part, first } })
        setPreview(reply.mesh)
        setBuilt(sent.current)
        setGrams(reply.grams)
        setError(undefined)
      }
      drain()
    }
    return () => instance.terminate()
  }, [drain])

  // No debounce: a build starts the moment the worker is free, and while it is busy only the newest config is held.
  useEffect(() => {
    if (building.current) queued.current = config
    else send(config)
  }, [config, send])

  return {
    preview,
    built,
    grams,
    error: error?.message,
    /** Why the design was turned down, and only that: crashes and failed loads go to error tracking instead. */
    refusal: error instanceof Refusal ? error.message : undefined,
    loadFailed: error?.message === LOAD_FAILED,
    buildMs,
  }
}
