import type { BuildConfig } from '@/core/geometry/types'

export interface MeshData {
  positions: Float32Array
  indices: Uint32Array
  /** Pieces printed separately in another filament, shown in place. */
  inserts?: MeshData
  /** Pieces in a third filament, shown in place. */
  third?: MeshData
}

/** One config in, one preview out; there is nothing else to ask the worker for. */
export interface WorkerRequest {
  id: number
  config: BuildConfig
}

export interface WorkerFailure {
  /** The worker's own files did not load, the generator refused the design, or the build broke. */
  cause: 'load' | 'refusal' | 'crash'
  name: string
  message: string
  stack?: string
  /** The worker files' source-map IDs by registration stack, as PostHog's build plugin leaves them on the worker's own global. */
  chunkIds?: Record<string, string>
}

export type WorkerReply =
  | { id: number; kind: 'mesh'; mesh: MeshData; grams: number }
  | { id: number; kind: 'error'; failure: WorkerFailure }
