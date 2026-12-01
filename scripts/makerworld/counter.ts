import { buildCounter, defaultCounterConfig } from '../../src/core/geometry/counter'
import { forExport } from '../../src/core/geometry/exportQuality'
import type { CounterConfig, CounterPart } from '../../src/core/geometry/types'
import type { Case } from './shared'

type Piece = 'stand' | `dial_${1 | 2 | 3 | 4}`

const PARTS: Record<Piece, { part: CounterPart; dial?: number }> = {
  stand: { part: 'stand' },
  dial_1: { part: 'dial', dial: 0 },
  dial_2: { part: 'dial', dial: 1 },
  dial_3: { part: 'dial', dial: 2 },
  dial_4: { part: 'dial', dial: 3 },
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
  ...custom('default', {}, {}, ['stand', 'dial_1', 'dial_2'], ['stand', 'dial_1']),
  ...custom(
    'one-of-16',
    { dials: 1, faces: 16, first: 1 },
    { dials: 1, numbers_per_dial: 16, first_number: 1 },
    ['stand', 'dial_1'],
    ['dial_1'],
  ),
  ...custom('three', { dials: 3, stand: 2 }, { dials: 3, stand_after: 2 }, ['stand', 'dial_2'], ['dial_2']),
  ...custom(
    'four-of-six',
    { dials: 4, stand: 2, faces: 6, first: 1 },
    { dials: 4, numbers_per_dial: 6, first_number: 1 },
    ['stand', 'dial_4'],
    ['dial_4'],
  ),
  ...custom(
    'twenty-down',
    { faces: 20, first: 1, countDown: true },
    { numbers_per_dial: 20, first_number: 1, count_down: true },
    ['stand', 'dial_1'],
    ['dial_1'],
  ),
  ...custom('raised', { digits: 'raised', relief: 0.7 }, { digits: 'raised', digit_depth: 0.7 }, ['stand', 'dial_1'], ['dial_1']),
  ...custom('engraved', { digits: 'engraved' }, { digits: 'engraved' }, ['stand', 'dial_2']),
  ...custom('pointer', { mark: 'pointer' }, { top_row_mark: 'pointer' }, ['stand'], ['stand']),
  ...custom('no-mark', { mark: 'none' }, { top_row_mark: 'none' }, ['stand']),
  ...custom('large', { size: 50 }, { size: 50 }, ['stand', 'dial_2'], ['dial_2']),
  ...custom('small', { size: 27 }, { size: 27 }, ['stand', 'dial_1']),
  ...custom(
    'magnets',
    { detent: 0.3, magnets: { diameter: 6, thickness: 3, clearance: 0.2, depthClearance: 0.1 } },
    { click: 0.3, magnet_diameter: 6, magnet_thickness: 3 },
    ['stand', 'dial_1'],
  ),
]
