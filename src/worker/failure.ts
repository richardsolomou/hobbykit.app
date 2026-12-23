import type { WorkerFailure, WorkerReply } from './protocol'

export const LOAD_FAILED = 'The model builder failed to load. Reload the page to try again.'

/** A design the generator turned down with a reason the person can act on, which is not a fault to report. */
export class Refusal extends Error {}

/** Where PostHog's build plugin registers source-map IDs, and where its SDK looks them up; each thread has its own. */
const chunkIdHost = globalThis as { _posthogChunkIds?: Record<string, string> }

/**
 * What a worker error was, sent as strings because cloning an error drops its class. `loaded` is false while the WASM
 * module and font are still arriving. The generators refuse a design with a plain `Error`; the engine, WASM and
 * JavaScript itself throw classes of their own, so any other class is a crash.
 */
export function describeFailure(error: unknown, loaded: boolean): WorkerFailure {
  const { name, message, stack } = error instanceof Error ? error : new Error(String(error))
  const refused = error instanceof Error && error.constructor === Error
  return { cause: !loaded ? 'load' : refused ? 'refusal' : 'crash', name, message, stack, chunkIds: chunkIdHost._posthogChunkIds }
}

/** Rebuilds the error with the worker's own stack, so error tracking points at the geometry code and not at this file. */
export function failureError({ failure }: Extract<WorkerReply, { kind: 'error' }>): Error {
  if (failure.cause === 'refusal') return new Refusal(failure.message)
  // The SDK reads only the page's IDs, so without the worker's its frames would stay minified.
  if (failure.chunkIds) chunkIdHost._posthogChunkIds = { ...chunkIdHost._posthogChunkIds, ...failure.chunkIds }
  const error = Object.assign(new Error(failure.message), { name: failure.name, stack: failure.stack })
  return failure.cause === 'load' ? new Error(LOAD_FAILED, { cause: error }) : error
}

/** A worker whose script never ran sends no reply, only this event, usually without a message. */
export const workerLoadError = (event: ErrorEvent) =>
  new Error(LOAD_FAILED, { cause: new Error(event.message || 'The geometry worker script did not load') })
