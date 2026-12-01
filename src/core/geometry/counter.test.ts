import type { Mesh } from 'manifold-3d'
import { beforeAll, describe, expect, it } from 'vitest'
import { bounds, duplicateVertices, openEdges, vertices } from './geometry.test.utils'
import { withOwner } from './build'
import { loadManifold } from './manifold'
import type { CounterConfig, CounterPart } from './types'
import {
  buildCounter,
  COUNTER_RANGES,
  counterLayout,
  counterName,
  counterParts,
  counterRange,
  counterStandPlaces,
  defaultCounterConfig,
  MAX_COUNTER_SIZE,
  MIN_COUNTER_SIZE,
} from './counter'

let wasm: Awaited<ReturnType<typeof loadManifold>>

beforeAll(async () => {
  wasm = await loadManifold()
})

const counter = (changes: Partial<CounterConfig> = {}): CounterConfig => ({ ...defaultCounterConfig(), ...changes })
const build = (config: CounterConfig) => buildCounter(wasm, config)
const part = (name: CounterPart, changes: Partial<CounterConfig> = {}, dial?: number) => build(counter({ ...changes, part: name, dial }))
const lowest = (key: keyof typeof COUNTER_RANGES) => COUNTER_RANGES[key][0]
const highest = (key: keyof typeof COUNTER_RANGES) => COUNTER_RANGES[key][1]
/** Reference volumes of the default parts, colour included. */
const REFERENCE_VOLUMES: [CounterPart, number][] = [
  ['stand', 10827.9],
  ['dial', 9105.82],
]

function withSolids<T>(meshes: Mesh[], measure: (...solids: InstanceType<typeof wasm.Manifold>[]) => T): T {
  const solids = meshes.map((mesh) => new wasm.Manifold(mesh))
  try {
    return measure(...solids)
  } finally {
    for (const solid of solids) solid.delete()
  }
}
const volumeOf = (mesh: Mesh | undefined) => (mesh ? withSolids([mesh], (solid) => solid.volume()) : 0)
const bodiesIn = (mesh: Mesh) =>
  withSolids([mesh], (solid) => {
    const bodies = solid.decompose()
    for (const body of bodies) body.delete()
    return bodies.length
  })
const overlap = (a: Mesh, b: Mesh) =>
  withSolids([a, b], (first, second) => {
    const shared = first.intersect(second)
    const volume = shared.volume()
    shared.delete()
    return volume
  })

/**
 * Downward faces steeper than 45°, other than on the plate, the ceilings over a dial's digits, whose inlay fills them
 * as it prints or which bridge no more than a digit's stroke, out past `digits` from the axis, and flat `ceilings`
 * that bridge.
 */
function unsupported(mesh: Mesh, { digits, ceilings }: { digits?: number; ceilings: number[] }) {
  const points = vertices(mesh)
  let count = 0
  for (let index = 0; index < mesh.triVerts.length; index += 3) {
    const [a, b, c] = [0, 1, 2].map((corner) => points[mesh.triVerts[index + corner]])
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
    const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const length = Math.hypot(...normal)
    if (length < 1e-9 || Math.max(a[2], b[2], c[2]) < 1e-6) continue
    if (normal[2] / length >= -Math.SQRT1_2 - 1e-3) continue
    if (digits !== undefined && [a, b, c].every(([x, y]) => Math.hypot(x, y) > digits)) continue
    if (ceilings.some((height) => [a, b, c].every(([, , z]) => Math.abs(z - height) < 1e-4))) continue
    count++
  }
  return count
}

const CONFIGS: [string, Partial<CounterConfig>][] = [
  ['the default', {}],
  ['the smallest', { size: MIN_COUNTER_SIZE }],
  ['the largest', { size: MAX_COUNTER_SIZE }],
  ['engraved digits', { digits: 'engraved' }],
  ['raised digits', { digits: 'raised', relief: 0.7 }],
  ['the deepest inlay', { relief: highest('relief'), inlay: highest('inlay') }],
  ['the stand after two of three dials', { dials: 3, stand: 2 }],
  ['one dial from 1 to 16 on a stand', { dials: 1, faces: 16, first: 1 }],
  ['four dials of six at the smallest size', { dials: 4, stand: 2, faces: 6, first: 1, size: MIN_COUNTER_SIZE }],
  ['twenty numbers counting down', { faces: 20, first: 1, countDown: true }],
  ['the lowest click', { detent: lowest('detent') }],
  ['the highest click at the smallest size', { detent: highest('detent'), size: MIN_COUNTER_SIZE }],
  ['6×3 magnets', { magnets: { diameter: 6, thickness: 3, clearance: 0.2, depthClearance: 0.1 } }],
  ['a pointer', { mark: 'pointer' }],
  ['a third-colour stand without a mark', { standFilament: 3, mark: 'none' }],
]

/** Whether a horizontal slice through the part at `z` is solid at its middle, or anywhere past `radius` from it. */
function solidAt(mesh: Mesh, z: number, radius?: number) {
  return withOwner((own) => {
    const solid = own(new wasm.Manifold(mesh))
    const { min, max } = solid.boundingBox()
    const centre: [number, number] = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2]
    const area =
      radius === undefined
        ? own(wasm.CrossSection.circle(0.05, 16))
        : own(own(wasm.CrossSection.square([1000, 1000], true)).subtract(own(wasm.CrossSection.circle(radius, 96))))
    return own(own(solid.slice(z)).intersect(own(area.translate(centre)))).area() > 1e-6
  })
}

/** How much of a dial stacked on a copy of itself, turned `turn` degrees about its axis, reaches into that copy. */
function stackedOnItself(mesh: Mesh, turn: number, size = 34.95) {
  return withOwner((own) => {
    const dial = own(new wasm.Manifold(mesh))
    const { min, max } = dial.boundingBox()
    const centre: [number, number, number] = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, 0]
    /** The end the next dial seats on: where the dial's own outline stops, below its boss and bumps. */
    const end = 9.5 * (size / 34.95)
    const next = own(
      own(
        own(own(dial.translate(centre.map((value) => -value) as [number, number, number])).rotate([0, 0, turn])).translate(centre),
      ).translate([0, 0, end]),
    )
    return own(dial.intersect(next)).volume()
  })
}

describe('buildCounter', () => {
  it('makes a stand and a dial for each count', () => {
    expect(counterParts(counter()).map(({ name }) => name)).toEqual(['stand', 'dial-1', 'dial-2'])
  })

  describe.each(CONFIGS)('with %s', (_config, changes) => {
    const config = counter(changes)
    const scale = config.size / 34.95
    const digitFloor =
      scale * (16.6 + 1.06 * (config.faces - 10)) - (config.digits === 'inlaid' ? config.relief + config.inlay : config.relief) - 0.1
    /** The socket's floor and the roof of the pocket above it, the only flat ceilings a piece bridges. */
    const socketFloor = scale * 1.6 + 0.3
    const ceilings = [socketFloor, socketFloor + config.magnets.thickness + config.magnets.depthClearance]
    const parts = counterParts(config)

    describe.each(parts.map(({ part: name, dial, name: label }) => [label, name, dial] as const))('the %s', (_label, name, dial) => {
      const built = () => part(name, changes, dial)

      it('prints as one solid body', () => {
        expect(bodiesIn(built().mesh)).toBe(1)
      })

      it('stands on the plate', () => {
        expect(bounds(built().mesh).min[2]).toBeCloseTo(0, 6)
      })

      it('prints without supports', () => {
        expect(unsupported(built().mesh, name === 'dial' ? { digits: digitFloor, ceilings } : { ceilings })).toBe(0)
      })

      it('leaves no two vertices at one position', () => {
        expect(duplicateVertices(built().mesh)).toBe(0)
      })

      it('exports watertight once welded', () => {
        expect(openEdges(built().mesh)).toBe(0)
      })

      it('keeps its second colour out of its body', () => {
        const { mesh, inserts } = built()

        expect(inserts ? overlap(mesh, inserts) : 0).toBeLessThan(1e-3)
      })
    })

    it('clicks every piece into its neighbours without one reaching into another', () => {
      const total = parts.reduce((sum, { part: name, dial }) => sum + volumeOf(part(name, changes, dial).mesh), 0)
      const { mesh, third } = build(config)

      expect(Math.abs(total - volumeOf(mesh) - volumeOf(third))).toBeLessThan(1e-2)
    })

    it.each([
      ['assembled', false],
      ['exploded', true],
    ])('frames the %s counter around all its parts', (_name, exploded) => {
      const { mesh, inserts, third } = build({ ...config, exploded })
      const { width, length, height, minZ } = counterLayout({ ...config, exploded })
      const outside = [mesh, inserts, third]
        .flatMap((solid) => (solid ? vertices(solid) : []))
        .filter(
          ([x, y, z]) => Math.abs(x) > width / 2 + 1e-4 || Math.abs(y) > length / 2 + 1e-4 || z < minZ - 1e-4 || z > minZ + height + 1e-4,
        )

      expect(outside).toEqual([])
    })

    it('separates every part when exploded', () => {
      const { mesh, third } = build({ ...config, exploded: true })

      expect(bodiesIn(mesh) + (third ? bodiesIn(third) : 0)).toBe(parts.length)
    })
  })

  it('seats one dial on the next at every number, and lifts it to turn between them', () => {
    const { mesh } = part('dial')

    expect([stackedOnItself(mesh, 0) < 1e-3, stackedOnItself(mesh, 36) < 1e-3, stackedOnItself(mesh, 18) > 0.1]).toEqual([true, true, true])
  })

  it('holds each number centred at the lowest click on the largest dials', () => {
    const { mesh } = part('dial', { size: MAX_COUNTER_SIZE, detent: lowest('detent') })

    expect([stackedOnItself(mesh, 0, MAX_COUNTER_SIZE) < 1e-3, stackedOnItself(mesh, 2, MAX_COUNTER_SIZE) > 1e-3]).toEqual([true, true])
  })

  it.each([6, 8, 10])('keeps a dial of %s numbers clear of the table all the way round', (faces) => {
    const changes = { faces, first: 1 }
    /** The axis is the middle of the last piece's boss, which reaches furthest along it. */
    const axisHeight = withOwner((own) => {
      const assembled = own(new wasm.Manifold(build(counter(changes)).mesh))
      const { max } = assembled.boundingBox()
      const { min: low, max: high } = own(assembled.trimByPlane([1, 0, 0], max[0] - 0.01)).boundingBox()
      return (low[2] + high[2]) / 2
    })
    const dial = vertices(part('dial', changes).mesh)
    const { min, max } = bounds(part('dial', changes).mesh)
    const sweep = Math.max(...dial.map(([x, y]) => Math.hypot(x - (min[0] + max[0]) / 2, y - (min[1] + max[1]) / 2)))

    expect(axisHeight).toBeGreaterThan(sweep)
  })

  it('refuses dimples that would cut into the digits', () => {
    const changes: Partial<CounterConfig> = {
      size: MIN_COUNTER_SIZE,
      faces: 6,
      first: 88,
      detent: highest('detent'),
      relief: highest('relief'),
      inlay: highest('inlay'),
      magnets: { diameter: 7, thickness: 2, clearance: 0.2, depthClearance: 0.1 },
    }

    expect(() => part('dial', changes)).toThrow('too wide')
  })

  it.each([2, 3])('holds %smm magnets flush with the boss and the socket floor', (thickness) => {
    const magnets = { ...counter().magnets, thickness }
    const { mesh } = part('dial', { size: 50, magnets })
    const scale = 50 / 34.95
    const bossTop = bounds(mesh).max[2]
    const socketFloor = 1.6 * scale + 0.3
    const pocket = thickness + magnets.depthClearance

    expect([
      solidAt(mesh, bossTop - pocket + 0.02),
      solidAt(mesh, bossTop - pocket - 0.02),
      solidAt(mesh, socketFloor + pocket - 0.02),
      solidAt(mesh, socketFloor + pocket + 0.02),
    ]).toEqual([false, true, false, true])
  })

  it('stands each bump as tall as the click, as a real distance at any size', () => {
    const { mesh } = part('dial', { size: 50, detent: 0.6 })
    const end = 9.5 * (50 / 34.95)
    /** Past the boss's foot, so only the bumps reach above the end. */
    const beyondBoss = 6 * (50 / 34.95)

    expect([solidAt(mesh, end + 0.58, beyondBoss), solidAt(mesh, end + 0.62, beyondBoss)]).toEqual([true, false])
  })

  it('rests the dials either side of the stand with their first number under the mark', () => {
    /** The digits on the top face of the dial left of the stand, or right of it. */
    const topDigits = (changes: Partial<CounterConfig>, side: 'left' | 'right') => {
      const config = counter({ stand: 1, ...changes })
      const { inserts } = build(config)
      const { width, height } = counterLayout(config)
      const scale = config.size / 34.95
      const left = side === 'left' ? -width / 2 : -width / 2 + 2 * (9.5 + 0.1) * scale
      return withOwner((own) => {
        // Above the dial's corners and either side of the middle, clear of the neighbouring faces' digits.
        const box = own(
          own(wasm.Manifold.cube([9.5 * scale, 4 * scale, 3 * scale], false)).translate([left, -2 * scale, height - 3 * scale]),
        )
        return own(own(new wasm.Manifold(inserts!)).intersect(box)).volume()
      })
    }
    const zero = topDigits({}, 'left')

    // Counting down leaves only the first number where it was, and a different first number shows a different digit.
    expect([topDigits({}, 'right'), topDigits({ countDown: true }, 'left'), topDigits({ countDown: true }, 'right')]).toEqual([
      expect.closeTo(zero, 3),
      expect.closeTo(zero, 3),
      expect.closeTo(zero, 3),
    ])
    expect(Math.abs(topDigits({ first: 1 }, 'left') - zero)).toBeGreaterThan(0.5)
  })

  it('reports the assembled width and height exactly', () => {
    const { mesh, inserts } = build(counter())
    const points = [...vertices(mesh), ...vertices(inserts!)]
    const span = (axis: number) => Math.max(...points.map((p) => p[axis])) - Math.min(...points.map((p) => p[axis]))
    const { width, height } = counterLayout(counter())

    expect([span(0), span(2)].map((value) => value.toFixed(3))).toEqual([width, height].map((value) => value.toFixed(3)))
  })

  it.each([
    ['too thick', { diameter: 5, thickness: 6 }],
    ['too wide', { diameter: 22, thickness: 2 }],
  ])('refuses magnets %s for the dials', (problem, size) => {
    expect(() => part('dial', { magnets: { ...counter().magnets, ...size } })).toThrow(problem)
  })

  it.each([34.95, 28, 50])('makes each dial %smm across its flats', (size) => {
    const { min, max } = bounds(part('dial', { size }).mesh)

    expect(max[0] - min[0]).toBeCloseTo(size, 3)
  })

  it("stands the stand past the dials' corners", () => {
    const across = (name: CounterPart) => {
      const { min, max } = bounds(part(name).mesh)
      return max[1] - min[1]
    }

    expect(across('stand')).toBeGreaterThan(across('dial'))
  })

  it.each([
    [1, [0, 1]],
    [2, [1]],
    [3, [1, 2]],
    [4, [2]],
  ])('lets the stand stand only in the middle of %s dials', (dials, places) => {
    expect(counterStandPlaces({ dials })).toEqual(places)
  })

  it('refuses a stand off the middle, where the counter would tip over', () => {
    expect(() => build(counter({ dials: 4, stand: 0 }))).toThrow('tips over')
  })

  it('prints the stand in the third filament when asked', () => {
    expect(counterParts(counter({ standFilament: 3 })).find(({ part: name }) => name === 'stand')?.filament).toBe(3)
  })
  it.each(REFERENCE_VOLUMES)('builds the %s within 1%% of its reference volume', (name, volume) => {
    const { mesh, inserts } = part(name)
    expect(Math.abs(volumeOf(mesh) + volumeOf(inserts) - volume) / volume).toBeLessThan(0.01)
  })

  it('prints the top-row mark and the digits in the second colour', () => {
    expect(
      counterParts(counter())
        .filter(({ part: name, dial }) => part(name, {}, dial).inserts)
        .map(({ name }) => name),
    ).toEqual(['stand', 'dial-1', 'dial-2'])
  })

  it('prints engraved digits and the mark in one filament', () => {
    expect(counterParts(counter()).filter(({ part: name, dial }) => part(name, { digits: 'engraved' }, dial).inserts)).toEqual([])
  })

  it('raises the digits in the second filament without cutting the dial', () => {
    const { mesh, inserts } = part('dial', { digits: 'raised' })

    expect([volumeOf(mesh) > volumeOf(part('dial', { digits: 'engraved' }).mesh), inserts !== undefined]).toEqual([true, true])
  })

  it('carries every number on its own face', () => {
    // 1 to 9 are one digit each and 10 to 16 two.
    expect(bodiesIn(part('dial', { dials: 1, faces: 16, first: 1 }).inserts!)).toBe(9 + 2 * 7)
  })

  it('puts the same numbers the other way round when counting down', () => {
    const up = part('dial', { faces: 12, first: 1 }).inserts!
    const down = part('dial', { faces: 12, first: 1, countDown: true }).inserts!

    expect([volumeOf(down), overlap(up, down) < volumeOf(up) - 1]).toEqual([expect.closeTo(volumeOf(up), 1), true])
  })

  it('makes a dial bigger for more numbers', () => {
    const across = (faces: number) => {
      const { min, max } = bounds(part('dial', { faces, first: 1 }).mesh)
      return max[1] - min[1]
    }

    expect(across(16)).toBeGreaterThan(across(10))
  })

  it('marks the top row with a pointer in less second colour than the bar', () => {
    expect(volumeOf(part('stand', { mark: 'pointer' }).inserts)).toBeLessThan(volumeOf(part('stand').inserts))
  })

  it('leaves the stand in one colour with no mark', () => {
    expect(part('stand', { mark: 'none' }).inserts).toBeUndefined()
  })

  it('stands the assembly on the stand at the table', () => {
    expect(bounds(build(counter()).mesh).min[2]).toBeCloseTo(0, 6)
  })

  it('refuses a dial the counter does not have', () => {
    expect(() => part('dial', {}, 2)).toThrow('no dial 3')
  })

  it.each([
    [{}, 'counter-34.95mm'],
    [{ size: 42 }, 'counter-42mm'],
    [{ dials: 1, faces: 16, first: 1 }, 'counter-1-16-34.95mm'],
    [{ dials: 3 }, 'counter-000-999-34.95mm'],
    [{ dials: 2, faces: 6, first: 1 }, 'counter-2x1-6-34.95mm'],
  ] as const)('names %o %s', (changes, name) => {
    expect(counterName(counter(changes))).toBe(name)
  })

  it.each([
    [{}, '00–99'],
    [{ dials: 1, faces: 16, first: 1 }, '1–16'],
    [{ dials: 4, faces: 6, first: 1 }, '4×1–6'],
  ] as const)('reads %o as %s', (changes, range) => {
    expect(counterRange(counter(changes))).toBe(range)
  })
})
