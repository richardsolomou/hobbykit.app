import type { Mesh } from 'manifold-3d'
import { beforeAll, describe, expect, it } from 'vitest'
import { bounds, duplicateVertices, font, openEdges, overhangs, vertices } from './geometry.test.utils'
import {
  buildHolder,
  defaultHolderConfig,
  holderSlotStyle,
  holderGroup,
  holderLayout,
  holderMagnetPocketCount,
  holderPlan,
  holderSlotMagnetCenters,
  holderSpareCapacity,
  maxHolderMagnetThickness,
  maxHolderSlotDepth,
  minHolderHeight,
  withHolderSlotStyle,
} from './holder'
import { LABEL_MARGIN } from './label'
import { loadManifold } from './manifold'
import { footprintKey, standardSize } from './presets'
import { exportSegmentsFor } from './quality'
import type { HolderConfig } from './types'

let wasm: Awaited<ReturnType<typeof loadManifold>>

beforeAll(async () => {
  wasm = await loadManifold()
})

/** Each module the plan holds, built alone at export quality the way the export builds it. */
function exportedModules(config: HolderConfig) {
  return holderPlan(config).modules.map((module, index) =>
    buildHolder(wasm, { ...config, module: index, segments: exportSegmentsFor(Math.max(module.layout.width, module.layout.length)) }, font),
  )
}

/** Slot recesses cut through a horizontal slice just under the holder's top face. */
function slotsCut(mesh: Mesh, config: HolderConfig) {
  const solid = new wasm.Manifold(mesh)
  const slice = solid.slice(config.height - config.slotDepth / 2)
  const holes = slice.toPolygons().length - 1
  slice.delete()
  solid.delete()
  return holes
}

describe('holderLayout', () => {
  it('returns independent copies of the canonical magnet defaults', () => {
    const first = defaultHolderConfig()
    const second = defaultHolderConfig()
    first.magnets.depthClearance = 0.3
    first.magnetCounts['round:32x32'] = 4
    expect(second).toMatchObject({ magnets: { depthClearance: 0.1 }, magnetCounts: {} })
  })

  it('defaults holder-edge spacing to half the miniature spacing', () => {
    const config = defaultHolderConfig()
    expect(config.edgeSpacing).toBe(config.spacing / 2)
  })

  it('uses a narrow 1×4 holder for five 32mm models', () => {
    const layout = holderLayout(defaultHolderConfig())
    expect(layout).toMatchObject({ unitsWide: 1, unitsDeep: 4 })
    expect(layout.slotCenters).toHaveLength(5)
  })

  it('moves to a second column when the row limit requires it', () => {
    const config = { ...defaultHolderConfig(), maxColumns: 2, maxRows: 3 }
    expect(holderLayout(config)).toMatchObject({ unitsWide: 2, unitsDeep: 2 })
  })

  it('uses an adaptive staggered lattice for eight 32mm models in 2×3', () => {
    const config = { ...defaultHolderConfig(), groups: [holderGroup('models-1', 8, { width: 32 })], maxColumns: 2, maxRows: 3 }
    expect(holderLayout(config)).toMatchObject({ unitsWide: 2, unitsDeep: 3 })
    expect(holderLayout(config).slotCenters).toHaveLength(8)
  })

  it('uses two columns for a 50mm model and three for a 90mm model', () => {
    expect(holderLayout({ ...defaultHolderConfig(), groups: [holderGroup('models-1', 1, { width: 50 })] }).unitsWide).toBe(2)
    expect(holderLayout({ ...defaultHolderConfig(), groups: [holderGroup('models-1', 1, { width: 90 })] }).unitsWide).toBe(3)
  })

  it('packs mixed model sizes into one holder', () => {
    const config = {
      ...defaultHolderConfig(),
      groups: [holderGroup('models-1', 5, { width: 32 }), holderGroup('models-2', 2, { width: 40 })],
    }
    const layout = holderLayout(config)
    expect(layout.slotCenters.map((slot) => slot.width).sort((a, b) => a - b)).toEqual([32, 32, 32, 32, 32, 40, 40])
  })

  it('uses full base footprints for non-round holder slots', () => {
    const layout = holderLayout({
      ...defaultHolderConfig(),
      groups: [
        holderGroup('bike', 2, { shape: 'oval', width: 60, length: 35 }),
        holderGroup('rank', 3, { shape: 'rect', width: 25, length: 50 }),
      ],
    })
    expect(layout.slotCenters.map((slot) => `${slot.shape}:${slot.width}x${slot.length}`).sort()).toEqual([
      'oval:60x35',
      'oval:60x35',
      'rect:25x50',
      'rect:25x50',
      'rect:25x50',
    ])
  })

  it('uses the supported base magnet layout for each holder slot', () => {
    expect(holderSlotMagnetCenters(holderGroup('models-1', 1, { width: 32 }))).toHaveLength(1)
    const largeRound = holderSlotMagnetCenters(holderGroup('models-1', 1, { width: 65 }))
    expect(largeRound).toHaveLength(3)
    expect(largeRound.every((center) => Math.hypot(center.x, center.y) > 1)).toBe(true)
    const oval = holderSlotMagnetCenters(holderGroup('models-1', 1, { shape: 'oval', width: 60, length: 35 }))
    expect(oval.map((center) => Math.round(center.y))).toEqual([0, 0])
    expect(Math.min(...oval.map((center) => center.x))).toBeLessThan(-20)
    expect(Math.max(...oval.map((center) => center.x))).toBeGreaterThan(20)
    expect(holderSlotMagnetCenters(holderGroup('models-1', 1, { shape: 'oval', width: 90, length: 52 }))).toHaveLength(2)
  })

  it('uses a saved base magnet count for the matching holder slot', () => {
    const oval = holderGroup('models-1', 1, { shape: 'oval', width: 90, length: 52 })
    const defaults = defaultHolderConfig()
    const config = {
      ...defaults,
      magnetCounts: { 'oval:90x52': 1 },
      magnets: { ...defaults.magnets, patternVersion: 1 as const },
    }
    expect(holderSlotMagnetCenters(oval, config)).toHaveLength(1)
  })

  it('uses count overrides instead of the automatic pocket pattern', () => {
    const oval = holderGroup('models-1', 1, { shape: 'oval', width: 90, length: 52 })
    const defaults = defaultHolderConfig()
    const config = { ...defaults, magnetCounts: { 'oval:90x52': 1 } }
    expect(holderSlotMagnetCenters(oval, config)).toHaveLength(1)
  })

  it('adjusts automatic holder counts for the selected magnet dimensions', () => {
    const slot = holderGroup('models-1', 1, { width: 80 })
    const defaults = defaultHolderConfig()
    const weak = { ...defaults, magnets: { ...defaults.magnets, diameter: 3, thickness: 1 } }
    const strong = { ...defaults, magnets: { ...defaults.magnets, diameter: 6, thickness: 3 } }
    expect({ weak: holderSlotMagnetCenters(slot, weak).length, strong: holderSlotMagnetCenters(slot, strong).length }).toEqual({
      weak: 8,
      strong: 3,
    })
  })

  it('matches the five-pocket cross base layout', () => {
    const config = {
      ...defaultHolderConfig(),
      groups: [holderGroup('models-1', 1, { width: 60 })],
      magnetCounts: { 'round:60x60': 5 },
      magnets: { ...defaultHolderConfig().magnets, layout: 'five-cross' as const, patternVersion: 1 as const },
    }
    const centers = holderSlotMagnetCenters(config.groups[0], config)
    expect(centers.filter(({ x, y }) => Math.hypot(x, y) < 1e-6)).toHaveLength(1)
    expect(centers).toHaveLength(5)
  })

  it('limits new five-pocket crosses to round slots at least 50mm wide', () => {
    const defaults = defaultHolderConfig()
    const settings = { ...defaults, magnets: { ...defaults.magnets, layout: 'five-cross' as const } }

    expect({
      small: holderSlotMagnetCenters(holderGroup('small', 1, { width: 40 }), settings).length,
      large: holderSlotMagnetCenters(holderGroup('large', 1, { width: 50 }), settings).length,
      oval: holderSlotMagnetCenters(holderGroup('oval', 1, { shape: 'oval', width: 60, length: 35 }), settings).length,
    }).toEqual({ small: 1, large: 5, oval: 2 })
  })

  it('preserves legacy five-pocket crosses on unsupported slots', () => {
    const defaults = defaultHolderConfig()
    const settings = {
      ...defaults,
      magnets: { ...defaults.magnets, layout: 'five-cross' as const, patternVersion: 1 as const },
    }
    const oval = holderGroup('oval', 1, { shape: 'oval', width: 60, length: 35 })

    expect(holderSlotMagnetCenters(oval, settings)).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 7.75 },
      { x: -7.75, y: 0 },
      { x: 0, y: -7.75 },
      { x: 7.75, y: 0 },
    ])
  })

  it('fits forty 32mm models within a 7×5 box without false overflow', () => {
    const config = { ...defaultHolderConfig(), groups: [holderGroup('models-1', 40, { width: 32 })] }
    const layout = holderLayout(config)
    expect(layout).toMatchObject({ unitsWide: 6, unitsDeep: 5 })
    expect(layout.slotCenters).toHaveLength(40)
    expect(holderPlan(config).omitted).toEqual([])
  })

  it('fits a large mixed request with structured shelf packing', () => {
    const config = {
      ...defaultHolderConfig(),
      groups: [holderGroup('models-1', 34, { width: 32 }), holderGroup('models-2', 2, { width: 40 })],
    }
    expect(holderLayout(config).slotCenters).toHaveLength(36)
    expect(holderPlan(config).omitted).toEqual([])
  })

  it('caps impossible high quantities before packing', () => {
    const config = { ...defaultHolderConfig(), groups: [holderGroup('models-1', 500, { width: 32 })] }
    const plan = holderPlan(config)
    const fitted = plan.modules.reduce(
      (total, module) => total + module.config.groups.reduce((moduleTotal, group) => moduleTotal + group.quantity, 0),
      0,
    )
    expect(fitted).toBeLessThan(500)
    expect(plan.omitted.reduce((total, group) => total + group.quantity, 0)).toBe(500 - fitted)
  })

  it('keeps a hundred model request bounded by actual holder capacity', () => {
    const config = { ...defaultHolderConfig(), groups: [holderGroup('models-1', 100, { width: 32 })] }
    expect(holderLayout(config).slotCenters.length).toBeLessThan(100)
    expect(holderPlan(config).omitted.reduce((total, group) => total + group.quantity, 0)).toBeGreaterThan(0)
  })

  it.each([4, 5])('preserves every 50mm recess when rebuilding a planned module for quantity %s', (quantity) => {
    const config = { ...defaultHolderConfig(), groups: [holderGroup('models-1', quantity, { width: 50 })] }
    const layout = holderLayout(config)
    const module = holderPlan(config).modules[0]
    expect(holderLayout(module.config).slotCenters).toHaveLength(quantity)
    expect(
      layout.slotCenters.every(
        (point) =>
          Math.abs(point.x) <= layout.width / 2 - (point.width + config.slotClearance) / 2 &&
          Math.abs(point.y) <= layout.length / 2 - (point.length + config.slotClearance) / 2,
      ),
    ).toBe(true)
    for (let i = 0; i < layout.slotCenters.length; i++) {
      for (let j = 0; j < i; j++) {
        expect(
          Math.hypot(layout.slotCenters[i].x - layout.slotCenters[j].x, layout.slotCenters[i].y - layout.slotCenters[j].y),
        ).toBeGreaterThanOrEqual(50 + config.slotClearance + config.spacing - 1e-5)
      }
    }
  })

  it('keeps the requested spacing between every pair of models', () => {
    const config = {
      ...defaultHolderConfig(),
      groups: [holderGroup('models-1', 5, { width: 32 }), holderGroup('models-2', 2, { width: 40 })],
    }
    const points = holderLayout(config).slotCenters
    for (let i = 0; i < points.length; i++) {
      for (let j = 0; j < i; j++)
        expect(Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y)).toBeGreaterThanOrEqual(
          (points[i].width + points[j].width) / 2 + config.slotClearance + config.spacing - 1e-5,
        )
    }
  })

  it('keeps every slot recess away from the holder edge', () => {
    const config = {
      ...defaultHolderConfig(),
      edgeSpacing: 3,
      groups: [holderGroup('models-1', 5, { width: 32 }), holderGroup('models-2', 2, { width: 40 })],
    }
    const layout = holderLayout(config)
    for (const point of layout.slotCenters) {
      expect(Math.abs(point.x)).toBeLessThanOrEqual(layout.width / 2 - (point.width + config.slotClearance) / 2 - config.edgeSpacing + 1e-5)
      expect(Math.abs(point.y)).toBeLessThanOrEqual(
        layout.length / 2 - (point.length + config.slotClearance) / 2 - config.edgeSpacing + 1e-5,
      )
    }
  })

  it('uses another Gridfinity column when the requested edge spacing needs it', () => {
    const group = holderGroup('models-1', 1, { width: 40 })
    expect(holderLayout({ ...defaultHolderConfig(), groups: [group], edgeSpacing: 0.25 }).unitsWide).toBe(1)
    expect(holderLayout({ ...defaultHolderConfig(), groups: [group], edgeSpacing: 0.75 }).unitsWide).toBe(2)
  })

  it('never lets a slot touch the holder wall at zero edge spacing', () => {
    const config = { ...defaultHolderConfig(), edgeSpacing: 0, groups: [holderGroup('models-1', 4, { shape: 'polygon', width: 60 })] }
    const layout = holderLayout(config)
    const reach = Math.max(...layout.slotCenters.map((slot) => Math.abs(slot.x) + (slot.width + config.slotClearance) / 2))
    expect(layout.width / 2 - reach).toBeGreaterThan(0)
  })

  it('reports no layout when the box constraints are too small', () => {
    const config = { ...defaultHolderConfig(), groups: [holderGroup('models-1', 2, { width: 90 })], maxColumns: 3, maxRows: 2 }
    expect(holderLayout(config).slotCenters).toHaveLength(0)
  })
})

describe('holderPlan', () => {
  it('reuses a plan for an unchanged configuration', () => {
    const config = defaultHolderConfig()
    expect(holderPlan(config)).toBe(holderPlan(config))
  })

  it('keeps separate miniature groups in reusable modules', () => {
    const config = {
      ...defaultHolderConfig(),
      maxColumns: 2,
      maxRows: 4,
      splitGroups: true,
      groups: [holderGroup('unit', 5, { width: 32 }), holderGroup('character', 1, { width: 32 })],
    }
    const plan = holderPlan(config)
    expect(plan.modules.map((module) => module.config.groups[0].id)).toEqual(['unit', 'character'])
    expect(plan.omitted).toEqual([])
  })

  it('reduces the fitted quantity instead of blocking an undersized box', () => {
    const config = {
      ...defaultHolderConfig(),
      maxColumns: 1,
      maxRows: 4,
      groups: [holderGroup('unit', 5, { width: 32 }), holderGroup('character', 1, { width: 32 })],
    }
    const plan = holderPlan(config)
    expect(plan.omitted).toEqual([holderGroup('character', 1, { width: 32 })])
  })

  it('keeps earlier groups first when the whole request cannot fit', () => {
    const config = {
      ...defaultHolderConfig(),
      maxColumns: 1,
      maxRows: 4,
      groups: [holderGroup('character', 1, { width: 32 }), holderGroup('unit', 5, { width: 32 })],
    }
    expect(holderPlan(config).omitted).toEqual([holderGroup('unit', 2, { width: 32 })])
  })

  it('keeps different sizes together unless splitting is enabled', () => {
    const config = {
      ...defaultHolderConfig(),
      splitGroups: false,
      groups: [holderGroup('unit', 5, { width: 32 }), holderGroup('character', 1, { width: 40 })],
    }
    expect(holderPlan(config).modules).toHaveLength(1)
  })
})

describe('holderSpareCapacity', () => {
  const withGroup = (quantity: number, overrides: Parameters<typeof holderGroup>[2] = {}) => ({
    ...defaultHolderConfig(),
    groups: [holderGroup('unit', quantity, { width: 32, ...overrides })],
  })

  it('reports no room when the modules are full', () => {
    expect(holderSpareCapacity(withGroup(5), 'unit')).toBe(0)
  })

  it('reports room for one more in a partly filled module', () => {
    expect(holderSpareCapacity(withGroup(4), 'unit')).toBe(1)
  })

  it('reports room for several more across the planned modules', () => {
    expect(holderSpareCapacity(withGroup(13), 'unit')).toBe(2)
  })

  it('reports room that the planner fills without changing the printed modules', () => {
    const config = withGroup(13)
    const plan = holderPlan(config)
    const filled = holderPlan(withGroup(13 + holderSpareCapacity(config, 'unit')))
    expect(filled.modules.map((module) => [module.column, module.row, module.layout.unitsWide, module.layout.unitsDeep])).toEqual(
      plan.modules.map((module) => [module.column, module.row, module.layout.unitsWide, module.layout.unitsDeep]),
    )
  })

  it('reports no room once one more would need another module', () => {
    const config = withGroup(13)
    const plan = holderPlan(config)
    const overfilled = holderPlan(withGroup(14 + holderSpareCapacity(config, 'unit')))
    expect(overfilled.modules.map((module) => [module.column, module.row, module.layout.unitsWide, module.layout.unitsDeep])).not.toEqual(
      plan.modules.map((module) => [module.column, module.row, module.layout.unitsWide, module.layout.unitsDeep]),
    )
  })

  it('reports no room for a group that already overflows the box', () => {
    expect(holderSpareCapacity({ ...withGroup(6), maxColumns: 1, maxRows: 4 }, 'unit')).toBe(0)
  })

  it('counts room for each group of a combined holder', () => {
    const config = {
      ...defaultHolderConfig(),
      splitGroups: false,
      groups: [holderGroup('unit', 4, { width: 32 }), holderGroup('character', 1, { width: 50 })],
    }
    expect(config.groups.map((group) => holderSpareCapacity(config, group.id))).toEqual([2, 1])
  })
})

describe('buildHolder', () => {
  it('exports every slot the plan holds when relaxation beats the capacity estimate', () => {
    const config = { ...defaultHolderConfig(), groups: [holderGroup('models-1', 10, { width: 60 })] }
    const [module] = exportedModules(config)
    expect(slotsCut(module.mesh, config)).toBe(holderLayout(config).slotCenters.length)
  })

  it.each([
    { shape: 'polygon' as const, width: 60, quantity: 4 },
    { shape: 'round' as const, width: 32, quantity: 7 },
  ])('exports $shape slots at zero edge spacing with no open edges', ({ shape, width, quantity }) => {
    const config = { ...defaultHolderConfig(), edgeSpacing: 0, groups: [holderGroup('models-1', quantity, { shape, width })] }
    expect(exportedModules(config).map(({ mesh }) => openEdges(mesh))).toEqual([0])
  })

  it('builds a solid with the exact Gridfinity footprint and requested height', () => {
    const config = defaultHolderConfig()
    const result = buildHolder(wasm, config)
    expect(openEdges(result.mesh)).toBe(0)
    expect(bounds(result.mesh).size).toEqual([41.5, 167.5, 14])
  })

  it('has a separate locating foot for every Gridfinity cell', () => {
    const { mesh } = buildHolder(wasm, { ...defaultHolderConfig(), groups: [holderGroup('models-1', 8, { width: 32 })], maxRows: 3 })
    const { numProp, vertProperties } = mesh
    let innerBottomVertices = 0
    for (let i = 0; i < vertProperties.length; i += numProp) {
      if (Math.abs(vertProperties[i]) < 5 && Math.abs(vertProperties[i + 2]) < 1e-6) innerBottomVertices++
    }
    expect(innerBottomVertices).toBeGreaterThan(0)
  })

  it('builds separated modules in their planned box positions', () => {
    const config = {
      ...defaultHolderConfig(),
      maxColumns: 2,
      maxRows: 4,
      splitGroups: true,
      groups: [holderGroup('unit', 5, { width: 32 }), holderGroup('character', 1, { width: 32 })],
    }
    expect(bounds(buildHolder(wasm, { ...config, segments: 512 }).mesh).size).toEqual([83.5, 167.5, 14])
    expect(bounds(buildHolder(wasm, config).mesh).size[0]).toBeGreaterThan(83.5)
  })

  it('cuts non-round miniature slots', () => {
    const config = {
      ...defaultHolderConfig(),
      groups: [holderGroup('bike', 1, { shape: 'oval', width: 60, length: 35 })],
      maxRows: 1,
    }
    const result = buildHolder(wasm, config, font)
    expect(openEdges(result.mesh)).toBe(0)
    expect(bounds(result.mesh).size).toEqual([83.5, 41.5, 14])
  })

  it('separates every module when several share one row', () => {
    const config = {
      ...defaultHolderConfig(),
      maxColumns: 4,
      maxRows: 1,
      groups: Array.from({ length: 4 }, (_, index) => holderGroup(`models-${index}`, 1, { width: 32 })),
    }
    expect(bounds(buildHolder(wasm, config).mesh).size[0]).toBeCloseTo(185.5)
  })

  it('opens one flush magnet pocket in the floor of every mini slot', () => {
    const defaults = defaultHolderConfig()
    const config = {
      ...defaults,
      groups: [holderGroup('models-1', 1, { width: 32 })],
      maxRows: 1,
      magnets: { ...defaults.magnets, depthClearance: 0.2 },
    }
    const { mesh } = buildHolder(wasm, config)
    const { numProp, vertProperties } = mesh
    const pocketRadius = (config.magnets.diameter + config.magnets.clearance) / 2
    const slotFloor = config.height - config.slotDepth
    let minZ = Infinity
    let maxZ = -Infinity
    for (let i = 0; i < vertProperties.length; i += numProp) {
      if (Math.hypot(vertProperties[i], vertProperties[i + 1]) <= pocketRadius + 0.05) {
        minZ = Math.min(minZ, vertProperties[i + 2])
        maxZ = Math.max(maxZ, vertProperties[i + 2])
      }
    }
    expect(minZ).toBeCloseTo(slotFloor - config.magnets.thickness - config.magnets.depthClearance, 2)
    expect(maxZ).toBeCloseTo(slotFloor, 2)
  })

  it('cuts every default magnet pocket for larger supported bases', () => {
    const config = { ...defaultHolderConfig(), groups: [holderGroup('models-1', 2, { width: 65 })], maxRows: 2 }
    expect(holderMagnetPocketCount(config)).toBe(6)
    expect(openEdges(buildHolder(wasm, config).mesh)).toBe(0)
  })

  it.each([
    { name: 'engraving', config: { ...defaultHolderConfig(), magnets: { ...defaultHolderConfig().magnets, enabled: false } } },
    { name: 'magnets', config: defaultHolderConfig() },
  ])('rejects slots that cut through the Gridfinity foot with $name', ({ config }) => {
    const maxDepth = maxHolderSlotDepth(config)
    expect(openEdges(buildHolder(wasm, { ...config, slotDepth: maxDepth }, font).mesh)).toBe(0)
    expect(() => buildHolder(wasm, { ...config, slotDepth: maxDepth + 0.01 }, font)).toThrow(
      'Slots leave too little material above the Gridfinity foot',
    )
  })

  it('limits magnet thickness to the material above the Gridfinity foot', () => {
    const config = defaultHolderConfig()
    expect(maxHolderMagnetThickness(config)).toBeCloseTo(5.75)
  })

  it('needs only the material the selected slot features leave above the Gridfinity foot', () => {
    const config = defaultHolderConfig()
    const shallow = {
      ...config,
      slotDepth: 1,
      magnets: { ...config.magnets, enabled: false },
      engraving: { ...config.engraving, enabled: false },
    }

    expect({ default: minHolderHeight(config), shallow: minHolderHeight(shallow) }).toEqual({ default: 10.25, shallow: 6.15 })
  })

  it.each(['slots', 'module'] as const)('subtracts size engraving %s', (placement) => {
    const config = defaultHolderConfig()
    const plain = buildHolder(wasm, { ...config, engraving: { ...config.engraving, enabled: false } }, font).stats.volume
    const engraved = buildHolder(wasm, { ...config, engraving: { enabled: true, placement } }, font).stats.volume
    expect(engraved).toBeLessThan(plain)
  })

  it('places in-slot engraving around multi-pocket magnet layouts', () => {
    const config = {
      ...defaultHolderConfig(),
      groups: [holderGroup('models-1', 1, { width: 65 })],
      maxRows: 2,
      engraving: { enabled: true, placement: 'slots' as const },
    }
    const plain = buildHolder(wasm, { ...config, engraving: { ...config.engraving, enabled: false } }, font).stats.volume
    const engraved = buildHolder(wasm, config, font).stats.volume
    expect(holderMagnetPocketCount(config)).toBe(3)
    expect(engraved).toBeLessThan(plain)
  })
})

/** A one-slot holder of a named standard size, with the slot at the origin. */
function lowProfile(shape: 'round' | 'oval' | 'rect' | 'polygon', label: string, changes: Partial<HolderConfig> = {}): HolderConfig {
  const size = standardSize(shape, label)
  const config = {
    ...defaultHolderConfig(),
    groups: [holderGroup('models-1', 1, { shape, width: size.width, length: size.length ?? size.width })],
    maxColumns: 4,
    maxRows: 4,
    ...changes,
  }
  return { ...config, height: minHolderHeight(config) }
}

const withoutMagnets = (config: HolderConfig): HolderConfig => ({ ...config, magnets: { ...config.magnets, enabled: false } })
const withMagnetThickness = (config: HolderConfig, thickness: number): HolderConfig => ({
  ...config,
  magnets: { ...config.magnets, thickness },
})
const withoutLabels = (config: HolderConfig): HolderConfig => ({ ...config, engraving: { ...config.engraving, enabled: false } })
const labelledOnModule = (config: HolderConfig): HolderConfig => ({ ...config, engraving: { enabled: true, placement: 'module' } })

/** The lowest point any cut reaches above the seam where the Gridfinity foot meets the holder's body. */
function deepestCut(mesh: Mesh) {
  return Math.min(...vertices(mesh).flatMap(([, , z]) => (z > 4.75 + 1e-6 ? [z] : [])))
}

/** Holes and islands in a horizontal slice, beyond the module's own outline. */
function contoursBelowTop(mesh: Mesh, z: number) {
  const solid = new wasm.Manifold(mesh)
  const slice = solid.slice(z)
  const contours = slice.toPolygons().length - 1
  slice.delete()
  solid.delete()
  return contours
}

function bodies(mesh: Mesh) {
  const solid = new wasm.Manifold(mesh)
  const parts = solid.decompose()
  const count = parts.length
  for (const part of parts) part.delete()
  solid.delete()
  return count
}

describe('low-profile holders', () => {
  const defaults = defaultHolderConfig()
  const flat = { ...defaults, slotDepth: 0 }

  it.each([
    { name: 'a flat holder with no magnets or labels', config: withoutLabels(withoutMagnets(flat)), height: 5.55 },
    {
      name: 'a 0.1mm lip with module labels and no magnets',
      config: labelledOnModule(withoutMagnets({ ...defaults, slotDepth: 0.1 })),
      height: 5.55,
    },
    { name: 'a flat holder with in-slot labels and no magnets', config: withoutMagnets(flat), height: 5.55 },
    { name: 'a flat holder with 1mm magnets', config: withMagnetThickness(flat, 1), height: 6.25 },
    { name: 'a flat holder with 2mm magnets', config: flat, height: 7.25 },
    { name: 'a flat holder with 3mm magnets', config: withMagnetThickness(flat, 3), height: 8.25 },
    { name: 'a flat holder with 5mm magnets', config: withMagnetThickness(flat, 5), height: 10.25 },
    { name: 'a 0.8mm lip with 1mm magnets', config: withMagnetThickness({ ...defaults, slotDepth: 0.8 }, 1), height: 7.05 },
    { name: 'a 0.8mm lip with 2mm magnets', config: { ...defaults, slotDepth: 0.8 }, height: 8.05 },
    { name: 'a 3mm recess with 2mm magnets', config: defaults, height: 10.25 },
  ])('needs exactly $height mm for $name, and builds at it', ({ config, height }) => {
    expect(minHolderHeight(config)).toBe(height)
    const atMinimum = { ...config, height, groups: [holderGroup('models-1', 1, { width: 32 })], maxRows: 1 }
    expect(openEdges(buildHolder(wasm, atMinimum, font).mesh)).toBe(0)
    expect(() => buildHolder(wasm, { ...atMinimum, height: height - 0.01 }, font)).toThrow(
      'Slots leave too little material above the Gridfinity foot',
    )
  })

  it('rejects a negative slot depth', () => {
    expect(() => buildHolder(wasm, { ...defaults, slotDepth: -0.1 }, font)).toThrow('Slot depth cannot be negative')
  })

  it('offers no positive slot depth to a flat holder at its minimum height, and never a negative one', () => {
    expect(maxHolderSlotDepth({ ...flat, height: 7.25 })).toBe(0)
    expect(maxHolderSlotDepth({ ...flat, height: 6 })).toBe(0)
    expect(maxHolderSlotDepth(defaults)).toBe(6.75)
  })

  it.each([
    { shape: 'round' as const, label: '32' },
    { shape: 'oval' as const, label: '60×35.5' },
    { shape: 'rect' as const, label: '25×50' },
    { shape: 'polygon' as const, label: '40' },
  ])('engraves a ring round each flat $shape $label slot as one clean body with its magnets and labels', ({ shape, label }) => {
    for (const placement of ['slots', 'module'] as const) {
      const config = lowProfile(shape, label, { slotDepth: 0, engraving: { enabled: true, placement } })
      const recessed = { ...config, slotDepth: defaults.slotDepth, height: minHolderHeight({ ...config, slotDepth: defaults.slotDepth }) }
      const [{ mesh }] = exportedModules(config)
      const [{ mesh: recessedMesh }] = exportedModules(recessed)
      const pockets = holderMagnetPocketCount(config)
      const labelVolume = (built: HolderConfig) =>
        buildHolder(wasm, withoutLabels(built), font).stats.volume - buildHolder(wasm, built, font).stats.volume

      expect(bodies(mesh)).toBe(1)
      expect(openEdges(mesh)).toBe(0)
      expect(duplicateVertices(mesh)).toBe(0)
      expect(overhangs(mesh)).toEqual(overhangs(recessedMesh))
      expect(deepestCut(mesh)).toBeGreaterThanOrEqual(4.75 + 0.4 - 1e-4)
      expect(pockets).toBeGreaterThan(0)
      expect(contoursBelowTop(mesh, config.height - 1)).toBe(pockets)
      // The ring's groove and the island it encloses, round the pockets.
      expect(contoursBelowTop(mesh, config.height - 0.2)).toBeGreaterThanOrEqual(pockets + 2)
      // Labels fit wherever they fit on the recessed holder, and in-slot labels always fit.
      expect(labelVolume(config) > 0).toBe(labelVolume(recessed) > 0)
      if (placement === 'slots') expect(labelVolume(config)).toBeGreaterThan(0)
    }
  })

  it.each([
    { label: '32', diameter: 5 },
    // A wide magnet pushes the label out towards the ring.
    { label: '28.5', diameter: 8 },
  ])('keeps in-slot labels clear inside the ring engraved round a flat $label slot with $diameter mm magnets', ({ label, diameter }) => {
    const config = lowProfile('round', label, { slotDepth: 0, magnets: { ...defaults.magnets, diameter } })
    const { mesh } = buildHolder(wasm, config, font)
    const ringOuter = (Number(label) + config.slotClearance) / 2
    const ringInner = ringOuter - 0.8
    const grooveFloor = vertices(mesh).filter(([, , z]) => Math.abs(z - (config.height - 0.4)) < 1e-4)
    const radii = grooveFloor.map(([x, y]) => Math.hypot(x, y))

    expect(radii.some((r) => Math.abs(r - ringOuter) < 0.01)).toBe(true)
    expect(radii.some((r) => Math.abs(r - ringInner) < 0.01)).toBe(true)
    expect(radii.some((r) => r < ringInner - LABEL_MARGIN)).toBe(true)
    expect(radii.filter((r) => r > ringInner - LABEL_MARGIN + 0.01 && r < ringInner - 0.01)).toEqual([])
  })

  it('cuts a 0.8mm micro-lip recess at 8.05mm with 5×2mm magnets', () => {
    const config = { ...defaults, slotDepth: 0.8, height: 8.05 }
    const [{ mesh }] = exportedModules(config)
    const [{ mesh: recessed }] = exportedModules(defaults)
    expect(openEdges(mesh)).toBe(0)
    expect(duplicateVertices(mesh)).toBe(0)
    expect(overhangs(mesh)).toEqual(overhangs(recessed))
    expect(bounds(mesh).max[2]).toBeCloseTo(8.05, 5)
    expect(slotsCut(mesh, config)).toBe(holderLayout(config).slotCenters.length)
  })

  it.each([
    { style: 'recessed' as const, slotDepth: 3, height: 14 },
    { style: 'micro-lip' as const, slotDepth: 0.8, height: 8.05 },
    { style: 'flat' as const, slotDepth: 0, height: 7.25 },
  ])('sets and recognises the $style slot style', ({ style, slotDepth, height }) => {
    const styled = withHolderSlotStyle(defaults, style)
    expect(styled).toMatchObject({ slotDepth, height })
    expect(holderSlotStyle(styled)).toBe(style)
  })

  it('recognises no slot style for custom dimensions', () => {
    expect(holderSlotStyle({ ...defaults, slotDepth: 0, height: 14 })).toBeUndefined()
    expect(holderSlotStyle({ ...defaults, slotDepth: 0.8, height: 8.1 })).toBeUndefined()
  })

  it('reserves no magnet depth when no slot takes a magnet, and builds at that height', () => {
    const config: HolderConfig = {
      ...flat,
      groups: [holderGroup('models-1', 1, { width: 32 })],
      maxRows: 1,
      magnetCounts: { [footprintKey('round', 32, 32)]: 0 },
    }
    expect(config.magnets.enabled).toBe(true)
    expect(holderMagnetPocketCount(config)).toBe(0)
    expect(minHolderHeight(config)).toBe(5.55)
    const [{ mesh }] = exportedModules({ ...config, height: 5.55 })
    expect(bodies(mesh)).toBe(1)
    expect(openEdges(mesh)).toBe(0)
    expect(duplicateVertices(mesh)).toBe(0)
    expect(() => buildHolder(wasm, { ...config, height: 5.54 }, font)).toThrow('Slots leave too little material above the Gridfinity foot')
  })

  it('reserves no magnet depth for a group the plan leaves out', () => {
    const config: HolderConfig = {
      ...flat,
      groups: [holderGroup('small', 1, { width: 15 }), holderGroup('large', 1, { width: 50 })],
      maxColumns: 1,
      maxRows: 1,
    }
    expect(holderSlotMagnetCenters(config.groups[1], config).length).toBeGreaterThan(0)
    expect(holderPlan(config).omitted.map((group) => group.id)).toEqual(['large'])
    expect(holderMagnetPocketCount(config)).toBe(0)
    expect(minHolderHeight(config)).toBe(5.55)
    const [{ mesh }] = exportedModules({ ...config, height: 5.55 })
    expect(openEdges(mesh)).toBe(0)
    expect(bounds(mesh).max[2] - bounds(mesh).min[2]).toBeCloseTo(5.55, 6)
  })

  it('stops a flat ring short of magnet pockets it would open into', () => {
    const config: HolderConfig = {
      ...flat,
      groups: [holderGroup('models-1', 1, { shape: 'polygon', width: 24 })],
      maxRows: 1,
      slotClearance: 0.1,
      baseWallThickness: 1,
      magnetBossWall: 0.4,
      magnetCounts: { [footprintKey('polygon', 24, 24)]: 2 },
      magnets: { ...flat.magnets, diameter: 8, clearance: 0.6 },
    }
    const height = minHolderHeight(config)
    const [{ mesh }] = exportedModules({ ...config, height })
    expect(bodies(mesh)).toBe(1)
    expect(openEdges(mesh)).toBe(0)
    expect(duplicateVertices(mesh)).toBe(0)

    // Halfway down the groove, everything within 0.75mm of a pocket is solid apart from the pocket itself.
    const radius = (config.magnets.diameter + config.magnets.clearance) / 2
    const { slotCenters } = holderLayout(config)
    const centers = slotCenters.flatMap((slot) => holderSlotMagnetCenters(slot, config).map(({ x, y }) => [slot.x + x, slot.y + y]))
    expect(centers).toHaveLength(2)
    const solid = new wasm.Manifold(mesh)
    const slice = solid.slice(height - 0.2)
    for (const [x, y] of centers) {
      const around = wasm.CrossSection.circle(radius + 0.75, 256).translate([x, y])
      const open = around.subtract(slice)
      expect(open.area()).toBeLessThanOrEqual(Math.PI * radius ** 2 + 1e-3)
      expect(open.area()).toBeGreaterThan(Math.PI * radius ** 2 * 0.99)
      open.delete()
      around.delete()
    }
    slice.delete()
    solid.delete()
  })

  it('raises a recessed holder past 14mm when its magnets need the room', () => {
    expect(withHolderSlotStyle(withMagnetThickness(defaults, 8), 'recessed')).toMatchObject({ slotDepth: 3, height: 16.25 })
  })
})
