import { buildCounter, defaultCounterConfig } from '../../src/core/geometry/counter'
import { forExport } from '../../src/core/geometry/exportQuality'
import type { CounterConfig, CounterPart } from '../../src/core/geometry/types'
import type { Case } from './shared'

type Piece = 'drum_1' | 'drum_2' | 'pointer' | 'tiles'

const PARTS: Record<Piece, { part: CounterPart; drum?: number }> = {
  drum_1: { part: 'drum', drum: 0 },
  drum_2: { part: 'drum', drum: 1 },
  pointer: { part: 'pointer' },
  tiles: { part: 'tiles' },
}

/** Each piece's body, and its second colour where it has one, each compared on its own as the script exports them. */
function custom(name: string, changes: Partial<CounterConfig>, defines: Case['defines'], pieces: Piece[], colours: Piece[] = []): Case[] {
  const config = { ...defaultCounterConfig(), ...changes }
  const build = (wasm: Parameters<Case['build']>[0], piece: Piece) => buildCounter(wasm, forExport({ ...config, ...PARTS[piece] }))
  return [
    ...pieces.map((piece) => ({
      name: `${name}-${piece}`,
      build: (wasm: Parameters<Case['build']>[0]) => build(wasm, piece).mesh,
      defines: { ...defines, part: piece, filament: 'body' },
    })),
    ...colours.map((piece) => ({
      name: `${name}-${piece}-colour`,
      build: (wasm: Parameters<Case['build']>[0]) => {
        const { inserts } = build(wasm, piece)
        if (!inserts) throw new Error(`${name} ${piece} has no second colour`)
        return inserts
      },
      defines: { ...defines, part: piece, filament: 'colour' },
    })),
  ]
}

export const cases: Case[] = [
  ...custom('default', {}, {}, ['drum_1', 'drum_2', 'pointer'], ['drum_1', 'pointer']),
  ...custom('tiles', { digits: 'tiles' }, { digits: 'tiles' }, ['drum_1', 'pointer', 'tiles'], ['tiles']),
  ...custom(
    'tiles-tight-bar',
    { digits: 'tiles', insertClearance: 0, mark: 'bar' },
    { digits: 'tiles', tile_clearance: 0, mark: 'bar' },
    ['tiles'],
    ['tiles'],
  ),
  ...custom('engraved', { digits: 'engraved' }, { digits: 'engraved' }, ['drum_2', 'pointer']),
  ...custom(
    'raised',
    { digits: 'raised', relief: 0.7 },
    { digits: 'raised', digit_depth: 0.7 },
    ['drum_1', 'pointer'],
    ['drum_1', 'pointer'],
  ),
  ...custom(
    'twenty-down',
    { faces: 20, first: 1, countDown: true },
    { numbers_per_drum: 20, first_number: 1, count_down: true },
    ['drum_1', 'pointer'],
    ['drum_1'],
  ),
  ...custom('six', { faces: 6, first: 1 }, { numbers_per_drum: 6, first_number: 1 }, ['drum_2', 'pointer'], ['drum_2']),
  ...custom('eight', { faces: 8 }, { numbers_per_drum: 8 }, ['drum_1', 'pointer']),
  ...custom('bar', { mark: 'bar' }, { mark: 'bar' }, ['pointer'], ['pointer']),
  ...custom('no-mark', { mark: 'none' }, { mark: 'none' }, ['pointer']),
  ...custom('large', { size: 50, drumWidth: 16 }, { size: 50, drum_width: 16 }, ['drum_2'], ['drum_2']),
  ...custom(
    'magnets',
    { clearance: 0.3, click: 0.6, magnets: { diameter: 6, thickness: 3, clearance: 0.2, depthClearance: 0.1 } },
    { clearance: 0.3, click: 0.6, magnet_diameter: 6, magnet_thickness: 3 },
    ['drum_1', 'pointer'],
  ),
]
