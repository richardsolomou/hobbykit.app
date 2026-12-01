import type { Manifold, Mesh } from 'manifold-3d'
import { beforeAll, describe, expect, it } from 'vitest'
import { withOwner } from './build'
import {
  buildCounter,
  COUNTER_POCKET,
  COUNTER_RANGES,
  COUNTER_TILE_BASE,
  counterLayout,
  counterName,
  counterParts,
  counterRange,
  counterTileLayout,
  defaultCounterConfig,
  MAX_COUNTER_SIZE,
  maximumCounterMagnetThickness,
  minimumCounterDrumWidth,
  minimumCounterSize,
} from './counter'
import { bounds, duplicateVertices, openEdges, vertices } from './geometry.test.utils'
import { loadManifold } from './manifold'
import type { CounterConfig, CounterPart, CounterTile } from './types'

let wasm: Awaited<ReturnType<typeof loadManifold>>

beforeAll(async () => {
  wasm = await loadManifold()
})

const counter = (changes: Partial<CounterConfig> = {}): CounterConfig => ({ ...defaultCounterConfig(), ...changes })
const build = (config: CounterConfig) => buildCounter(wasm, config)
type Piece = { part: CounterPart; drum?: number; name: string }
const piece = (config: CounterConfig, { part, drum }: Piece) => build({ ...config, part, drum })
const MAGNETS = defaultCounterConfig().magnets
/** Reference volumes of the default parts, colour included. */
const REFERENCE_VOLUMES: [string, number][] = [
  ['drum-1', 11707],
  ['drum-2', 11707],
  ['pointer', 6729.18],
]

const pocketRadius = (config: CounterConfig) => (config.magnets.diameter + config.magnets.clearance) / 2
const pocketDepth = (config: CounterConfig) => config.magnets.thickness + config.magnets.depthClearance
/** A drum's apothem, from its size and faces, as the generator works it out. */
const apothemOf = (config: CounterConfig) => config.size / 2 + (10.6 * (config.faces / 10 - 1) * config.size) / 34.95
const depthOf = (config: CounterConfig) =>
  config.digits === 'tiles'
    ? COUNTER_POCKET
    : config.digits === 'inlaid'
      ? config.relief + config.inlay
      : config.digits === 'engraved'
        ? config.relief
        : 0
const raisedOf = (config: CounterConfig) => (config.digits === 'raised' ? config.relief : 0)

const CONFIGS: [string, CounterConfig][] = [
  ['the default counter', counter()],
  ['press-in tiles', counter({ digits: 'tiles' })],
  ['press-in tiles with no clearance', counter({ digits: 'tiles', insertClearance: 0 })],
  ['engraved digits', counter({ digits: 'engraved' })],
  ['raised digits', counter({ digits: 'raised', relief: 0.7 })],
  ['the deepest inlay', counter({ relief: COUNTER_RANGES.relief[1], inlay: COUNTER_RANGES.inlay[1] })],
  ['the smallest drums', counter({ size: Math.ceil(minimumCounterSize(counter()) * 20) / 20 })],
  ['the largest drums', counter({ size: MAX_COUNTER_SIZE })],
  ['the narrowest drums', counter({ drumWidth: minimumCounterDrumWidth(counter()) })],
  ['six numbers from 1', counter({ faces: 6, first: 1 })],
  ['sixteen numbers from 1 on tiles', counter({ faces: 16, first: 1, digits: 'tiles' })],
  ['twenty numbers counting down', counter({ faces: 20, first: 1, countDown: true })],
  ['eight numbers, a side flat to the front', counter({ faces: 8 })],
  ['the lightest click', counter({ click: COUNTER_RANGES.click[0] })],
  ['the loosest fit and firmest click', counter({ clearance: COUNTER_RANGES.clearance[1], click: COUNTER_RANGES.click[1] })],
  ['6×3 magnets', counter({ magnets: { ...MAGNETS, diameter: 6, thickness: 3 } })],
  ['a bar on a third-colour pointer', counter({ mark: 'bar', pointerFilament: 3 })],
  ['no mark, engraved', counter({ mark: 'none', digits: 'engraved' })],
  ['an exploded view', counter({ exploded: true })],
  ['an exploded view on tiles', counter({ exploded: true, digits: 'tiles' })],
]

/**
 * Downward faces steeper than 45° from vertical, other than the face on the plate and the ceilings of recesses, which
 * bridge no more than a pocket's depth or a magnet's width.
 */
function unsupportedFaces(mesh: Mesh, recessed: (point: number[]) => boolean) {
  const points = vertices(mesh)
  let count = 0
  for (let index = 0; index < mesh.triVerts.length; index += 3) {
    const [a, b, c] = [0, 1, 2].map((vertex) => points[mesh.triVerts[index + vertex]])
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
    const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const length = Math.hypot(...normal)
    if (length === 0) continue
    if (Math.max(a[2], b[2], c[2]) < 1e-6) continue
    if (normal[2] / length >= -Math.SQRT1_2 - 1e-3) continue
    if ([a, b, c].every(recessed)) continue
    count++
  }
  return count
}

/**
 * What may overhang as a part prints: a drum's numbers, in or on the outer layer of its faces, which stand upright; the
 * pointer's mark in its top, which prints facing -X; and the roof of a magnet pocket that opens onto the plate.
 */
function recessedIn(config: CounterConfig, name: CounterPart, mesh: Mesh) {
  if (name === 'tiles') return () => false
  const apothem = apothemOf(config)
  const depth = depthOf(config)
  const { min, max } = bounds(mesh)
  const centre = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2]
  const roof = (point: number[], axis: number[]) =>
    Math.abs(point[2] - pocketDepth(config)) < 1e-4 && Math.hypot(point[0] - axis[0], point[1] - axis[1]) < pocketRadius(config) + 1e-3
  if (name === 'pointer') {
    // Raised marks are in the second colour, so the body's top is its own.
    const top = min[0]
    const axis = [top + apothem, centre[1]]
    return (point: number[]) => point[0] <= top + depth + 1e-3 || roof(point, axis)
  }
  return (point: number[]) => Math.hypot(point[0] - centre[0], point[1] - centre[1]) >= (apothem - depth) * 0.999 || roof(point, centre)
}

/** Splits the assembly into its drums and pointer, left to right. */
function assembled<T>(config: CounterConfig, measure: (pieces: Manifold[]) => T): T {
  return withOwner((own) => {
    const pieces = own(new wasm.Manifold(build(config).mesh))
      .decompose()
      .map(own)
      .toSorted((a, b) => a.boundingBox().min[0] - b.boundingBox().min[0])
    expect(pieces).toHaveLength(3)
    return measure(pieces)
  })
}

/** How much piece `moving` reaches into piece `still` once moved `along` the axis and turned `turn` degrees about it. */
function reach(config: CounterConfig, moving: number, still: number, along: number, turn = 0) {
  const axis = apothemOf(config) + raisedOf(config)
  return assembled(config, (pieces) =>
    withOwner((own) => {
      const moved = own(own(own(pieces[moving].translate([0, 0, -axis])).rotate([turn, 0, 0])).translate([along, 0, axis]))
      return own(moved.intersect(pieces[still])).volume()
    }),
  )
}

/** The second colour on the drums' top faces, where the counter is read. */
function onTop<T>(config: CounterConfig, measure: (colour: Manifold) => T): T {
  return withOwner((own) => {
    const top = 2 * apothemOf(config)
    // Only the top face's numbers come within 5mm of the middle, front to back.
    const slab = own(own(wasm.Manifold.cube([500, 10, 3])).translate([-250, -5, top - 2.5]))
    return measure(own(own(new wasm.Manifold(build(config).inserts!)).intersect(slab)))
  })
}

/** A pip stands the clearance plus the click on a 45° cone with a 0.3mm tip; its dimple is the cone from `clearance` up. */
const pip = (config: CounterConfig) => {
  const height = config.clearance + config.click
  const [base, tip] = [0.3 + height, 0.3]
  return (Math.PI * height * (base * base + base * tip + tip * tip)) / 3
}
const dimple = (config: CounterConfig) => (Math.PI * (0.3 + config.click) ** 3) / 3

describe('buildCounter', () => {
  describe.each(CONFIGS)('%s', (_name, config) => {
    const pieces = counterParts(config)
    const named = (name: string) => pieces.find((candidate) => candidate.name === name)!
    const names = pieces.map(({ name }) => name)

    it('assembles parts that never touch', () => {
      const total = pieces.reduce((sum, part) => sum + piece(config, part).stats.volume, 0)

      expect(build(config).stats.volume).toBeCloseTo(total, 2)
    })

    it.each(names.filter((name) => name !== 'tiles'))('prints the %s as one solid body', (name) => {
      withOwner((own) => {
        expect(
          own(new wasm.Manifold(piece(config, named(name)).mesh))
            .decompose()
            .map(own),
        ).toHaveLength(1)
      })
    })

    it.each(names)('stands the %s on the plate', (name) => {
      expect(bounds(piece(config, named(name)).mesh).min[2]).toBeCloseTo(0, 6)
    })

    it.each(names)('prints the %s without supports', (name) => {
      const { mesh } = piece(config, named(name))

      expect(unsupportedFaces(mesh, recessedIn(config, named(name).part, mesh))).toBe(0)
    })

    it.each(names)('leaves the %s watertight with no two vertices at one position', (name) => {
      const { mesh, inserts } = piece(config, named(name))

      expect([duplicateVertices(mesh), openEdges(mesh)]).toEqual([0, 0])
      if (inserts) expect([duplicateVertices(inserts), openEdges(inserts)]).toEqual([0, 0])
    })

    it('keeps the second colour out of the body', () => {
      const { mesh, inserts } = build(config)
      if (!inserts) return
      withOwner((own) => {
        // Each tile rests on its pocket floor and each inlay on its engraving's, which rounding can leave a sliver under.
        expect(own(own(new wasm.Manifold(mesh)).intersect(own(new wasm.Manifold(inserts)))).volume()).toBeCloseTo(0, 2)
      })
    })

    it('frames the counter around all its parts, colours included', () => {
      const { mesh, inserts, third } = build(config)
      const points = [mesh, inserts, third].flatMap((part) => (part ? vertices(part) : []))
      const { width, length, height, minZ } = counterLayout(config)
      // Meshes store float32 positions, good to about 4e-6 at this size.
      const outside = points.filter(
        ([x, y, z]) => Math.abs(x) > width / 2 + 1e-5 || Math.abs(y) > length / 2 + 1e-5 || z < minZ - 1e-5 || z > minZ + height + 1e-5,
      )

      expect(outside).toEqual([])
    })
  })

  it('makes a drum for each count, then the pointer', () => {
    expect(counterParts(counter()).map(({ name }) => name)).toEqual(['drum-1', 'drum-2', 'pointer'])
  })

  it.each(REFERENCE_VOLUMES)('keeps the default %s within 1%% of its reference volume', (name, volume) => {
    const part = counterParts(counter()).find((candidate) => candidate.name === name)!
    const { stats } = piece(counter(), part)

    expect(Math.abs(stats.volume / volume - 1)).toBeLessThan(0.01)
  })

  it('reports the assembled size', () => {
    const config = counter()
    const { size } = bounds(build(config).mesh)
    const { width, length, height } = counterLayout(config)

    expect(size.map((value) => value.toFixed(3))).toEqual([width, length, height].map((value) => value.toFixed(3)))
  })

  it('stands the counter on the table, each drum on its bottom flat', () => {
    expect(bounds(build(counter()).mesh).min[2]).toBeCloseTo(0, 6)
  })

  it("prints numbers as tall as production's 9.4mm by default, and nearly as tall on tiles", () => {
    expect(onTop(counter(), (colour) => colour.boundingBox().max[1] - colour.boundingBox().min[1])).toBeGreaterThan(9.3)
    expect(bounds(build({ ...counter({ digits: 'tiles' }), part: 'tiles', tile: 8 }).inserts!).size[1]).toBeGreaterThan(8.9)
  })

  it('shows the first number on top of every drum', () => {
    // Each drum shows a 0 on top for 00, and a 1 and a 0 for 10.
    const pieces = (first: number) =>
      onTop(counter({ first, mark: 'none' }), (colour) => colour.decompose().map((body) => (body.delete(), 1)).length)

    expect([pieces(0), pieces(10)]).toEqual([2, 4])
  })

  describe('the magnets and the click', () => {
    const config = counter({ digits: 'engraved' })
    const { click } = config

    it('seats each drum on its pips `clearance` off the pointer, its cones bearing on the dimples', () => {
      // The preview stands each drum 0.05 further off, so the seated cones never meet in one mesh.
      expect(reach(config, 2, 1, 0)).toBeCloseTo(0, 6)
      expect(reach(config, 2, 1, -0.05)).toBeLessThan(1e-3)
      expect(reach(config, 2, 1, -0.1)).toBeGreaterThan(1e-3)
      expect(reach(config, 0, 1, 0.05)).toBeLessThan(1e-3)
      expect(reach(config, 0, 1, 0.1)).toBeGreaterThan(1e-3)
    })

    it('lifts a drum by the click as its pips ride out of their dimples', () => {
      const lifted = click - 0.05

      expect(reach(config, 2, 1, lifted, 18)).toBeLessThan(1e-3)
      expect(reach(config, 2, 1, lifted - 0.05, 18)).toBeGreaterThan(1e-3)
      expect(reach(config, 2, 1, -0.05, 36)).toBeLessThan(1e-3)
    })

    it('leaves nothing standing out of the ends but the pips', () => {
      const between = config.clearance + 0.05
      assembled(config, ([left, pointer, right]) =>
        withOwner((own) => {
          const beyond = (solid: Manifold, from: number, to: number) =>
            own(solid.intersect(own(own(wasm.Manifold.cube([to - from, 200, 200])).translate([from, -100, -100])))).volume()
          const [pointerLeft, pointerRight] = [pointer.boundingBox().min[0], pointer.boundingBox().max[0]]
          expect(beyond(right, pointerLeft, pointerRight + between) / (10 * pip(config))).toBeCloseTo(1, 1)
          expect(beyond(left, pointerLeft - between, pointerRight) / (10 * pip(config))).toBeCloseTo(1, 1)
          expect(pointerRight - pointerLeft).toBeCloseTo(6, 4)
        }),
      )
    })

    it('sinks each magnet flush on the axis, in each drum and each face of the pointer', () => {
      const axis = apothemOf(config)
      const depth = pocketDepth(config)
      const height = config.clearance + config.click
      assembled(config, ([left, pointer, right]) =>
        withOwner((own) => {
          const inside = (solid: Manifold, x: number) =>
            own(solid.intersect(own(own(wasm.Manifold.sphere(0.05, 8)).translate([x, 0, axis])))).volume() > 0
          // A drum's end stands out by its pips, so its face is a pip's height in from its bounds.
          for (const [solid, face, inwards] of [
            [left, left.boundingBox().max[0] - height, -1],
            [right, right.boundingBox().min[0] + height, 1],
            [pointer, pointer.boundingBox().min[0], 1],
            [pointer, pointer.boundingBox().max[0], -1],
          ] as const) {
            expect(inside(solid, face + inwards * (depth - 0.1))).toBe(false)
            expect(inside(solid, face + inwards * (depth + 0.1))).toBe(true)
          }
        }),
      )
    })
  })

  it.each(['drum-1', 'drum-2'])('raises a pip under every face of %s', (name) => {
    const [light, firm] = [counter({ click: COUNTER_RANGES.click[0] }), counter({ click: COUNTER_RANGES.click[1] })]
    const part = counterParts(light).find((candidate) => candidate.name === name)!

    expect(piece(firm, part).stats.volume - piece(light, part).stats.volume).toBeCloseTo(10 * (pip(firm) - pip(light)), 0)
  })

  it('sinks a dimple under every face in each side of the pointer', () => {
    const [light, firm] = [counter({ click: COUNTER_RANGES.click[0] }), counter({ click: COUNTER_RANGES.click[1] })]
    const pointer = { part: 'pointer' as const, name: 'pointer' }

    expect(piece(light, pointer).stats.volume - piece(firm, pointer).stats.volume).toBeCloseTo(20 * (dimple(firm) - dimple(light)), 0)
  })

  it('thickens the pointer when the magnets need it', () => {
    const thick = counter({ magnets: { ...MAGNETS, thickness: 3 } })
    const width = (config: CounterConfig) => bounds(build({ ...config, part: 'pointer' }).mesh).size[2]

    expect(width(thick)).toBeCloseTo(2 * pocketDepth(thick) + 1, 5)
    expect(width(counter())).toBeCloseTo(6, 5)
  })

  it('refuses magnets too thick for the drums', () => {
    const config = counter({ drumWidth: 6 })

    expect(() => build({ ...config, magnets: { ...MAGNETS, thickness: maximumCounterMagnetThickness(config) + 0.1 } })).toThrow(/too thick/)
  })

  it('grows the smallest drum for wider magnets', () => {
    expect(minimumCounterSize(counter({ magnets: { ...MAGNETS, diameter: 20 } }))).toBeGreaterThan(minimumCounterSize(counter()))
  })

  it('refuses drums too small for their numbers and magnets', () => {
    const config = counter({ magnets: { ...MAGNETS, diameter: 20 } })

    expect(() => build({ ...config, size: minimumCounterSize(config) - 0.5 })).toThrow(/too small/)
  })

  it('refuses an odd number of faces', () => {
    expect(() => build(counter({ faces: 9 }))).toThrow(/even number/)
  })

  describe('press-in tiles', () => {
    const config = counter({ digits: 'tiles' })

    it('shrinks each tile by its clearance', () => {
      const tiles = (insertClearance: number) => build({ ...config, insertClearance, part: 'tiles' }).stats.volume

      expect(tiles(0.1)).toBeLessThan(tiles(0))
    })

    it('makes every tile exactly as thick as its pocket is deep, its mark starting where the base ends', () => {
      const { mesh, inserts } = build({ ...config, part: 'tiles' })

      expect(bounds(inserts!).max[2]).toBeCloseTo(COUNTER_POCKET, 6)
      expect(bounds(inserts!).min[2]).toBeCloseTo(COUNTER_TILE_BASE, 6)
      expect(bounds(mesh).max[2]).toBeCloseTo(COUNTER_TILE_BASE, 6)
    })

    it('prints a tile for every face of every drum and one for the mark', () => {
      withOwner((own) => {
        expect(
          own(new wasm.Manifold(build({ ...config, part: 'tiles' }).mesh))
            .decompose()
            .map(own),
        ).toHaveLength(2 * 10 + 1)
      })
    })

    it('builds the tiles one at a time exactly as the full set does', () => {
      const tile = (choice: CounterTile) => build({ ...config, part: 'tiles', tile: choice }).stats.volume
      const total = counterTileLayout(config).reduce((sum, { tile: choice }) => sum + tile(choice), 0)

      expect(total).toBeCloseTo(build({ ...config, part: 'tiles' }).stats.volume, 6)
    })

    it('lists every tile as its own part for the 3MF, named by drum and number', () => {
      const tileNames = counterParts(counter({ digits: 'tiles', first: 1, mark: 'none' }), 'each')
        .filter(({ part }) => part === 'tiles')
        .map(({ name }) => name)

      expect(tileNames).toHaveLength(20)
      expect(tileNames).toContain('tile-1-1')
      expect(tileNames).toContain('tile-2-10')
    })

    it('exports no tiles for printed-in digits', () => {
      expect(counterParts(counter()).map(({ part }) => part)).not.toContain('tiles')
    })
  })

  it('pulls every part and tile apart when exploded', () => {
    withOwner((own) => {
      expect(
        own(new wasm.Manifold(build(counter({ exploded: true, digits: 'tiles' })).mesh))
          .decompose()
          .map(own),
      ).toHaveLength(3 + 21)
    })
  })

  it('keeps every part whole when exploded', () => {
    expect(build(counter({ exploded: true })).stats.volume).toBeCloseTo(build(counter()).stats.volume, 2)
  })

  it('spreads the drums along the axis when exploded', () => {
    const across = (config: CounterConfig) => bounds(build(config).mesh).size[0]

    expect(across(counter({ exploded: true }))).toBeGreaterThan(across(counter()) + 10)
  })

  it('names the counter after what it counts and its size', () => {
    expect(counterName(counter())).toBe('counter-34.95mm')
    expect(counterName(counter({ faces: 16, first: 1, size: 42 }))).toBe('counter-2x1-16-42mm')
    expect(counterRange(counter({ faces: 12, first: 1, countDown: true }))).toBe('2×12–1')
  })
})
