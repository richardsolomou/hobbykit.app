import { afterEach, expect, it, vi } from 'vitest'
import { describeFailure, failureError, LOAD_FAILED, Refusal, workerLoadError } from './failure'

afterEach(() => vi.unstubAllGlobals())

/** What the page sees of an error thrown in the worker, after the clone a message makes. */
const received = (error: unknown, loaded = true) =>
  failureError(structuredClone({ id: 1, kind: 'error' as const, failure: describeFailure(error, loaded) }))

it('keeps a refused design apart from a fault', () => {
  const error = received(new Error('Walls leave no room inside — thin the wall'))
  expect(error).toBeInstanceOf(Refusal)
  expect(error.message).toBe('Walls leave no room inside — thin the wall')
})

it.each([new WebAssembly.RuntimeError('memory access out of bounds'), new TypeError('x is undefined')])(
  'reports a crash with its own class and stack: %s',
  (thrown) => {
    const error = received(thrown)
    expect(error).not.toBeInstanceOf(Refusal)
    expect([error.name, error.message, error.stack]).toEqual([thrown.name, thrown.message, thrown.stack])
  },
)

it('reports a thrown value that is no error as a crash', () => {
  expect(received('aborted')).not.toBeInstanceOf(Refusal)
})

it('tells the person to reload when the worker files did not load, and keeps the reason', () => {
  const error = received(new Error('The label font answered 404'), false)
  expect(error.message).toBe(LOAD_FAILED)
  expect((error.cause as Error).message).toBe('The label font answered 404')
})

it('gives a worker script that did not load a reason, though the browser gives none', () => {
  const error = workerLoadError({} as ErrorEvent)
  expect([error.message, (error.cause as Error).message]).toEqual([LOAD_FAILED, 'The geometry worker script did not load'])
})

it("adds the worker's source-map IDs to the page's, where the SDK looks them up", () => {
  vi.stubGlobal('_posthogChunkIds', { 'worker stack': 'worker-id' })
  const reply = { id: 1, kind: 'error' as const, failure: describeFailure(new TypeError('x is undefined'), true) }
  vi.stubGlobal('_posthogChunkIds', { 'page stack': 'page-id' })
  failureError(structuredClone(reply))
  expect(Reflect.get(globalThis, '_posthogChunkIds')).toEqual({ 'page stack': 'page-id', 'worker stack': 'worker-id' })
})
