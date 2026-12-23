import { describe, expect, it } from 'vitest'
import { holderSlotMagnetCenters, holderSlotStyle, minHolderHeight, withHolderSlotStyle } from '../core/geometry/holder'
import type { HolderConfig } from '../core/geometry/types'
import { footprintKey, pinned, resized, sizeDefaults } from '../core/geometry/presets'
import {
  defaultWorkspace,
  loadWorkspace,
  resetGenerator,
  resetShared,
  saveWorkspace,
  sharedMagnetLimits,
  synchronizeWorkspace,
  type WorkspaceState,
} from './workspace'

const SAVED_ADAPTER = {
  kind: 'adapter',
  target: { shape: 'round', width: 32, length: 32 },
  source: { shape: 'round', width: 25, length: 25 },
  clearance: 0.5,
  recessDepth: 2,
  height: 4,
}

const SAVED_MOVEMENT_TRAY = { kind: 'movement-tray', shape: 'rect', width: 25, length: 25, columns: 5, ranks: 4 }

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  }
}

describe('workspace state', () => {
  it('starts every generator at its defaults', () => {
    expect(defaultWorkspace()).toMatchObject({
      base: { width: 32, magnets: { patternVersion: 2 } },
      holder: { kind: 'holder', groups: [{ width: 32 }], magnets: { patternVersion: 2 } },
      paintingTray: {
        kind: 'painting-tray',
        columns: 4,
        rows: 4,
        spacing: 50,
        edgeMargin: 12,
        magnets: { patternVersion: 2 },
        handle: {
          shape: 'round',
          length: 100,
          width: 28,
          angle: 0,
          roundedEnd: false,
          ribs: false,
        },
      },
      stem: { kind: 'stem', bodyHeight: 15, bodyDiameter: 4.8, connection: 'peg', modelPegDiameter: 1.8, ballDiameter: 4 },
      token: { kind: 'token', shape: 'round', size: 40, thickness: 3, text: 'Objective' },
    })
  })

  it('keeps every setting exposed by both generators synchronized', () => {
    const state = defaultWorkspace()
    state.base = { ...state.base, width: 60, length: 60 }
    state.shared.labelsEnabled = false
    state.shared.wallThickness = 2.5
    state.shared.magnetBossWall = 1.1
    state.shared.magnets.layout = 'five-cross'
    state.shared.magnetCounts[footprintKey(state.base.shape, state.base.width, state.base.length)] = 4
    state.shared.magnets = {
      layout: 'five-cross',
      patternVersion: 2,
      maxCount: 8,
      diameter: 6,
      thickness: 1.5,
      clearance: 0.3,
      depthClearance: 0.2,
    }
    const synchronized = synchronizeWorkspace(state)
    expect({ label: synchronized.base.label.enabled, engraving: synchronized.holder.engraving.enabled }).toEqual({
      label: false,
      engraving: false,
    })
    expect(synchronized.base.magnets).toMatchObject(synchronized.shared.magnets)
    expect(synchronized.holder.magnets).toMatchObject(synchronized.shared.magnets)
    expect(synchronized.paintingTray.magnets).toMatchObject(synchronized.shared.magnets)
    expect({ base: synchronized.base.magnets.count, ribs: synchronized.base.ribs.count, holder: synchronized.holder.magnetCounts }).toEqual(
      {
        base: 5,
        ribs: 4,
        holder: synchronized.shared.magnetCounts,
      },
    )
    expect({
      baseWall: synchronized.base.wallThickness,
      baseBoss: synchronized.base.magnets.bossWall,
      holderWall: synchronized.holder.baseWallThickness,
      holderBoss: synchronized.holder.magnetBossWall,
    }).toEqual({ baseWall: 2.5, baseBoss: 1.1, holderWall: 2.5, holderBoss: 1.1 })
  })

  it('grows the painting tray around larger shared magnet pockets', () => {
    const state = defaultWorkspace()
    state.paintingTray.spacing = 5
    state.paintingTray.edgeMargin = 1
    state.shared.magnets.diameter = 8
    state.shared.magnets.clearance = 0.6
    state.shared.magnets.thickness = 3
    state.shared.magnets.depthClearance = 0.2

    expect(synchronizeWorkspace(state).paintingTray).toMatchObject({ height: 4.1, spacing: 13.3, edgeMargin: 5.1 })
  })

  it('limits new five-pocket crosses to round bases at least 50mm wide', () => {
    const state = defaultWorkspace()
    state.shared.magnets.layout = 'five-cross'

    const small = synchronizeWorkspace(state)
    const large = synchronizeWorkspace({ ...state, base: { ...state.base, width: 50, length: 50 } })
    const oval = synchronizeWorkspace({ ...state, base: { ...state.base, shape: 'oval', width: 60, length: 35 } })

    expect({
      small: { layout: small.base.magnets.layout, count: small.base.magnets.count },
      large: { layout: large.base.magnets.layout, count: large.base.magnets.count },
      oval: { layout: oval.base.magnets.layout, count: oval.base.magnets.count },
    }).toEqual({
      small: { layout: 'balanced', count: 1 },
      large: { layout: 'five-cross', count: 5 },
      oval: { layout: 'balanced', count: 2 },
    })
  })

  it('migrates saved workspaces to the balanced pocket layout', () => {
    const storage = memoryStorage()
    const workspace = defaultWorkspace()
    const legacy = JSON.parse(JSON.stringify(workspace))
    delete legacy.shared.magnets.layout
    delete legacy.base.magnets.layout
    delete legacy.holder.magnets.layout
    storage.setItem('mini-bases.workspace', JSON.stringify({ version: 1, workspace: legacy }))
    expect(loadWorkspace(storage).shared.magnets).toMatchObject({ layout: 'balanced', patternVersion: 2 })
  })

  it('drops the unsupported solid underside from saved workspaces', () => {
    const storage = memoryStorage()
    const legacy = JSON.parse(JSON.stringify(defaultWorkspace()))
    legacy.base.underside = 'solid'
    delete legacy.shared.magnets.patternVersion
    delete legacy.base.magnets.patternVersion
    delete legacy.holder.magnets.patternVersion
    storage.setItem('mini-bases.workspace', JSON.stringify({ version: 2, workspace: legacy }))

    expect(loadWorkspace(storage).base).not.toHaveProperty('underside')
  })

  it('adds half the miniature spacing at holder edges to saved workspaces', () => {
    const storage = memoryStorage()
    const legacy = JSON.parse(JSON.stringify(defaultWorkspace()))
    legacy.holder.spacing = 3
    delete legacy.holder.edgeSpacing
    storage.setItem('mini-bases.workspace', JSON.stringify({ version: 3, workspace: legacy }))

    expect(loadWorkspace(storage).holder.edgeSpacing).toBe(1.5)
  })

  it('adds the flying-stem generator to saved workspaces', () => {
    const storage = memoryStorage()
    const legacy = JSON.parse(JSON.stringify(defaultWorkspace()))
    delete legacy.stem
    storage.setItem('mini-bases.workspace', JSON.stringify({ version: 4, workspace: legacy }))

    expect(loadWorkspace(storage).stem).toMatchObject({ kind: 'stem', bodyHeight: 15, bodyDiameter: 4.8, modelPegDiameter: 1.8 })
  })

  it('adds ball-joint settings to saved flying stems', () => {
    const storage = memoryStorage()
    const legacy = JSON.parse(JSON.stringify(defaultWorkspace()))
    legacy.stem.bodyHeight = 20
    delete legacy.stem.connection
    delete legacy.stem.ballDiameter
    storage.setItem('mini-bases.workspace', JSON.stringify({ version: 5, workspace: legacy }))

    expect(loadWorkspace(storage).stem).toMatchObject({ bodyHeight: 20, connection: 'peg', ballDiameter: 4 })
  })

  it('adds the paint-rack generator to saved workspaces', () => {
    const storage = memoryStorage()
    const legacy = JSON.parse(JSON.stringify(defaultWorkspace()))
    legacy.stem.bodyHeight = 20
    delete legacy.paintRack
    storage.setItem('mini-bases.workspace', JSON.stringify({ version: 12, workspace: legacy }))

    expect(loadWorkspace(storage)).toMatchObject({ stem: { bodyHeight: 20 }, paintRack: defaultWorkspace().paintRack })
  })

  it('adds the counter generator to saved workspaces', () => {
    const storage = memoryStorage()
    const legacy = JSON.parse(JSON.stringify(defaultWorkspace()))
    legacy.stem.bodyHeight = 20
    delete legacy.counter
    storage.setItem('mini-bases.workspace', JSON.stringify({ version: 13, workspace: legacy }))

    expect(loadWorkspace(storage)).toMatchObject({ stem: { bodyHeight: 20 }, counter: defaultWorkspace().counter })
  })

  it('gives bases saved before textures a plain face', () => {
    const storage = memoryStorage()
    const legacy = JSON.parse(JSON.stringify(defaultWorkspace()))
    legacy.base.height = 5
    delete legacy.base.texture
    storage.setItem('mini-bases.workspace', JSON.stringify({ version: 14, workspace: legacy }))

    expect(loadWorkspace(storage).base).toMatchObject({ height: 5, texture: defaultWorkspace().base.texture })
  })

  it('discards a saved texture pattern it does not know', () => {
    const storage = memoryStorage()
    const workspace = defaultWorkspace()
    const saved = { ...workspace, base: { ...workspace.base, height: 5, texture: { ...workspace.base.texture, pattern: 'lava' } } }
    storage.setItem('mini-bases.workspace', JSON.stringify({ version: 15, workspace: saved }))

    expect(loadWorkspace(storage).base.height).toBe(defaultWorkspace().base.height)
  })

  it('replaces counters saved before the slim caddy with the default one', () => {
    const storage = memoryStorage()
    const legacy = JSON.parse(JSON.stringify(defaultWorkspace()))
    legacy.counter = { ...legacy.counter, drumDiameter: 34, drumWidth: 12, detent: 'printed' }
    storage.setItem('mini-bases.workspace', JSON.stringify({ version: 17, workspace: legacy }))

    expect(loadWorkspace(storage).counter).toEqual(defaultWorkspace().counter)
  })

  it('replaces a saved counter with the default and keeps its colours', () => {
    const saved = defaultWorkspace()
    const workspace = {
      ...saved,
      counter: { ...saved.counter, drumDiameter: 18, digits: 'printed', digitFilament: 3 },
      filaments: { ...saved.filaments, body: '#C12E1F' },
    }
    const storage = { getItem: () => JSON.stringify({ version: 19, workspace }), setItem: () => undefined }

    expect([loadWorkspace(storage).counter, loadWorkspace(storage).filaments.body]).toEqual([defaultWorkspace().counter, '#C12E1F'])
  })

  it('replaces a counter saved before the redesign with the default', () => {
    const saved = defaultWorkspace()
    const counter = { ...saved.counter, drumDiameter: 24, layout: 'knobs', digits: 'tiles', click: 0.5, pinned: ['click'] }
    const storage = { getItem: () => JSON.stringify({ version: 29, workspace: { ...saved, counter } }), setItem: () => undefined }

    expect(loadWorkspace(storage).counter).toEqual(saved.counter)
  })

  it('turns a saved axle counter into two drums that count and look the same', () => {
    const saved = defaultWorkspace()
    const axle = {
      kind: 'counter',
      size: 42,
      dials: 3,
      faces: 11,
      first: 1,
      countDown: true,
      digits: 'raised',
      relief: 0.7,
      inlay: 0.8,
      mark: 'pointer',
      plateFilament: 3,
      left: { text: 'Life', image: null, threshold: 0.5, invert: false },
      right: { text: '', image: null, threshold: 0.5, invert: false },
      pressFit: 0.1,
      dialClearance: 0.1,
      click: 0.2,
      leadIn: 0.4,
      segments: 112,
    }
    const storage = memoryStorage()
    storage.setItem('mini-bases.workspace', JSON.stringify({ version: 30, workspace: { ...saved, counter: axle } }))

    expect(loadWorkspace(storage).counter).toEqual({
      ...saved.counter,
      size: 42,
      faces: 12,
      first: 1,
      countDown: true,
      digits: 'raised',
      relief: 0.7,
      mark: 'arrows',
      pointerFilament: 3,
    })
  })

  it('gives the counter the shared magnet size', () => {
    const workspace = defaultWorkspace()
    const shared = { ...workspace.shared, magnets: { ...workspace.shared.magnets, diameter: 6, thickness: 3 } }

    expect(synchronizeWorkspace({ ...workspace, shared }).counter.magnets).toMatchObject({ diameter: 6, thickness: 3 })
  })

  it('widens and enlarges the drums to take thick or wide shared magnets', () => {
    const workspace = defaultWorkspace()
    const shared = { ...workspace.shared, magnets: { ...workspace.shared.magnets, diameter: 20, thickness: 6 } }
    const counter = { ...workspace.counter, drumWidth: 7, size: 30 }
    const fitted = synchronizeWorkspace({ ...workspace, shared, counter }).counter

    expect(fitted.drumWidth).toBeCloseTo(7.1, 6)
    expect(fitted.size).toBeGreaterThan(30)
  })

  it.each([
    [7, 8],
    [21, 20],
    [5, 6],
  ])('rounds %s numbers per drum to an even %s', (faces, kept) => {
    const workspace = defaultWorkspace()

    expect(synchronizeWorkspace({ ...workspace, counter: { ...workspace.counter, faces } }).counter.faces).toBe(kept)
  })

  it('refits every size-driven base setting nobody set by hand to a new footprint', () => {
    const workspace = defaultWorkspace()
    const base = synchronizeWorkspace({ ...workspace, base: resized(workspace.base, 65, 65) }).base
    const { height, floorThickness, labelHeight } = sizeDefaults(base)

    expect([base.height, base.floorThickness, base.label.height]).toEqual([height, floorThickness, labelHeight])
  })

  it('keeps every style choice through a change of footprint', () => {
    const workspace = defaultWorkspace()
    const styled = { ...workspace.base, profile: 'bevel' as const, profileSize: 0.5, sides: 8 }

    expect(resized(styled, 50, 50)).toMatchObject({ profile: 'bevel', profileSize: 0.5, sides: 8 })
  })

  it('lets a size-driven value follow the size again once it is set back to what the size gives', () => {
    const base = defaultWorkspace().base

    expect([pinned(base, 'height', base.height + 1), pinned(base, 'height', sizeDefaults(base).height)]).toEqual([['height'], []])
  })

  it('pins the size-driven settings a saved workspace had moved away from its size, and no others', () => {
    const saved = defaultWorkspace()
    const { pinned: _pinned, ...base } = { ...saved.base, height: 6 }
    const storage = memoryStorage()
    storage.setItem('mini-bases.workspace', JSON.stringify({ version: 26, workspace: { ...saved, base } }))

    expect(loadWorkspace(storage).base.pinned).toEqual(['height'])
  })

  it('keeps a saved textured base hollow, the way it was saved', () => {
    const saved = defaultWorkspace()
    const { solid: _solid, ...base } = { ...saved.base, texture: { ...saved.base.texture, pattern: 'flagstone' as const } }
    const storage = memoryStorage()
    storage.setItem('mini-bases.workspace', JSON.stringify({ version: 27, workspace: { ...saved, base } }))

    const loaded = loadWorkspace(storage).base

    expect([loaded.texture.pattern, loaded.solid]).toEqual(['flagstone', false])
  })

  it('keeps a saved relief base solid, the way it was saved', () => {
    const saved = defaultWorkspace()
    const { solid: _solid, ...base } = { ...saved.base, texture: { ...saved.base.texture, pattern: 'rock' as const } }
    const storage = memoryStorage()
    storage.setItem('mini-bases.workspace', JSON.stringify({ version: 27, workspace: { ...saved, base } }))
    const loaded = loadWorkspace(storage).base

    expect([loaded.texture.pattern, loaded.solid]).toEqual(['rock', true])
  })

  it.for([
    { solid: false, pattern: 'none', style: 'raised' },
    { solid: true, pattern: 'none', style: 'engraved' },
    { solid: false, pattern: 'rock', style: 'raised' },
  ] as const)('keeps the letters of a saved $pattern base with solid $solid $style', ({ solid, pattern, style }) => {
    const saved = defaultWorkspace()
    const { rotation: _rotation, ...base } = { ...saved.base, solid, texture: { ...saved.base.texture, pattern } }
    const { style: _style, ...label } = base.label
    const storage = memoryStorage()
    storage.setItem('mini-bases.workspace', JSON.stringify({ version: 28, workspace: { ...saved, base: { ...base, label } } }))

    expect(loadWorkspace(storage).base.label.style).toBe(style)
  })

  it('leaves a saved polygon base unturned', () => {
    const saved = defaultWorkspace()
    const { rotation: _rotation, ...base } = { ...saved.base, shape: 'polygon' as const }
    const storage = memoryStorage()
    storage.setItem('mini-bases.workspace', JSON.stringify({ version: 28, workspace: { ...saved, base } }))

    expect(loadWorkspace(storage).base.rotation).toBe(0)
  })

  it('drops the removed adapter generator from a version 11 workspace', () => {
    const storage = memoryStorage()
    storage.setItem('mini-bases.workspace', JSON.stringify({ version: 11, workspace: { ...defaultWorkspace(), adapter: SAVED_ADAPTER } }))

    expect(loadWorkspace(storage)).not.toHaveProperty('adapter')
  })

  it.each([10, 11, 12])('keeps every other setting of a version %i workspace', (version) => {
    const storage = memoryStorage()
    const saved = defaultWorkspace()
    saved.base = { ...saved.base, height: 5, pinned: ['height'] }
    saved.token = { ...saved.token, text: 'Objective' }
    saved.batch = [{ shape: 'round', width: 28.5, length: 28.5, quantity: 3 }]
    storage.setItem(
      'mini-bases.workspace',
      JSON.stringify({ version, workspace: version === 11 ? { ...saved, adapter: SAVED_ADAPTER } : saved }),
    )

    expect(loadWorkspace(storage)).toEqual(synchronizeWorkspace(saved))
  })

  it('adds the objective-token generator to saved workspaces', () => {
    const storage = memoryStorage()
    const legacy = JSON.parse(JSON.stringify(defaultWorkspace()))
    legacy.stem.bodyHeight = 20
    delete legacy.token
    storage.setItem('mini-bases.workspace', JSON.stringify({ version: 7, workspace: legacy }))

    expect(loadWorkspace(storage)).toMatchObject({
      stem: { bodyHeight: 20 },
      token: { kind: 'token', shape: 'round', size: 40, text: 'Objective' },
    })
  })

  it('keeps a token saved before shapes existed as a round of the same diameter', () => {
    const storage = memoryStorage()
    const legacy = JSON.parse(JSON.stringify(defaultWorkspace()))
    legacy.token = { ...legacy.token, diameter: 32.5, text: '6' }
    for (const key of ['shape', 'size', 'cornerRadius']) delete legacy.token[key]
    storage.setItem('mini-bases.workspace', JSON.stringify({ version: 8, workspace: legacy }))

    expect(loadWorkspace(storage).token).toMatchObject({ shape: 'round', size: 32.5, text: '6' })
  })

  it('keeps a saved token shape', () => {
    const storage = memoryStorage()
    const workspace = defaultWorkspace()
    saveWorkspace(storage, { ...workspace, token: { ...workspace.token, shape: 'hex', size: 25.4 } })

    expect(loadWorkspace(storage).token).toMatchObject({ shape: 'hex', size: 25.4 })
  })

  it('adds an empty base batch to saved workspaces', () => {
    const storage = memoryStorage()
    const legacy = JSON.parse(JSON.stringify(defaultWorkspace()))
    legacy.token.text = '6'
    delete legacy.batch
    storage.setItem('mini-bases.workspace', JSON.stringify({ version: 8, workspace: legacy }))

    expect(loadWorkspace(storage)).toMatchObject({ token: { text: '6' }, batch: [] })
  })

  it('keeps a saved base batch', () => {
    const storage = memoryStorage()
    const batch = [
      { shape: 'round' as const, width: 28.5, length: 28.5, quantity: 10 },
      { shape: 'oval' as const, width: 60, length: 35, quantity: 3 },
    ]
    saveWorkspace(storage, { ...defaultWorkspace(), batch })

    expect(loadWorkspace(storage).batch).toEqual(batch)
  })

  it('drops damaged batch entries without discarding the workspace', () => {
    const storage = memoryStorage()
    const workspace = defaultWorkspace()
    const kept = { shape: 'round', width: 40, length: 40, quantity: 2 }
    const batch = [kept, { shape: 'star', width: 40, length: 40, quantity: 1 }, { ...kept, quantity: 0 }, { ...kept, width: '40' }]
    storage.setItem(
      'mini-bases.workspace',
      JSON.stringify({ version: 8, workspace: { ...workspace, token: { ...workspace.token, text: '6' }, batch } }),
    )

    expect(loadWorkspace(storage)).toMatchObject({ token: { text: '6' }, batch: [kept] })
  })

  it('keeps a saved objective token', () => {
    const storage = memoryStorage()
    const workspace = defaultWorkspace()
    saveWorkspace(storage, { ...workspace, token: { ...workspace.token, text: '6' } })

    expect(loadWorkspace(storage).token.text).toBe('6')
  })

  it('keeps a saved engraved token', () => {
    const storage = memoryStorage()
    const workspace = defaultWorkspace()
    saveWorkspace(storage, { ...workspace, token: { ...workspace.token, emboss: -1 } })

    expect(loadWorkspace(storage).token.emboss).toBe(-1)
  })

  it('keeps an uploaded token image', () => {
    const storage = memoryStorage()
    const workspace = defaultWorkspace()
    const image = { name: 'skull.png', width: 2, height: 2, luminance: btoa('\0\xff\xff\0') }
    saveWorkspace(storage, { ...workspace, token: { ...workspace.token, image } })

    expect(loadWorkspace(storage).token.image).toEqual(image)
  })

  it('discards a workspace whose token image does not match its size', () => {
    const storage = memoryStorage()
    const workspace = defaultWorkspace()
    const image = { name: 'skull.png', width: 20, height: 20, luminance: btoa('\0\xff\xff\0') }
    saveWorkspace(storage, { ...workspace, token: { ...workspace.token, text: 'kept?', image } })

    expect(loadWorkspace(storage).token.text).toBe(defaultWorkspace().token.text)
  })

  it('adds the painting-tray generator to saved workspaces', () => {
    const storage = memoryStorage()
    const legacy = JSON.parse(JSON.stringify(defaultWorkspace()))
    delete legacy.paintingTray
    storage.setItem('mini-bases.workspace', JSON.stringify({ version: 6, workspace: legacy }))

    expect(loadWorkspace(storage).paintingTray).toMatchObject({
      kind: 'painting-tray',
      columns: 4,
      rows: 4,
      spacing: 50,
      edgeMargin: 12,
      height: 3,
      handle: { shape: 'round', length: 100 },
    })
  })

  it('drops the removed movement tray from a version 15 workspace', () => {
    const storage = memoryStorage()
    storage.setItem(
      'mini-bases.workspace',
      JSON.stringify({ version: 15, workspace: { ...defaultWorkspace(), movementTray: SAVED_MOVEMENT_TRAY } }),
    )

    expect(loadWorkspace(storage)).not.toHaveProperty('movementTray')
  })

  it('keeps every other setting of a version 15 workspace', () => {
    const storage = memoryStorage()
    const workspace = { ...defaultWorkspace(), movementTray: SAVED_MOVEMENT_TRAY }
    workspace.stem = { ...workspace.stem, bodyHeight: 20 }
    storage.setItem('mini-bases.workspace', JSON.stringify({ version: 15, workspace }))

    expect(loadWorkspace(storage).stem.bodyHeight).toBe(20)
  })

  it('loads a version 9 workspace, saved before the movement tray existed', () => {
    const storage = memoryStorage()
    const legacy = JSON.parse(JSON.stringify(defaultWorkspace()))
    legacy.stem.bodyHeight = 20
    storage.setItem('mini-bases.workspace', JSON.stringify({ version: 9, workspace: legacy }))

    expect(loadWorkspace(storage).stem.bodyHeight).toBe(20)
  })

  it('upgrades a version 8 token', () => {
    const storage = memoryStorage()
    const legacy = JSON.parse(JSON.stringify(defaultWorkspace()))
    legacy.token = { ...legacy.token, diameter: 32.5 }
    for (const key of ['shape', 'size', 'cornerRadius']) delete legacy.token[key]
    storage.setItem('mini-bases.workspace', JSON.stringify({ version: 8, workspace: legacy }))

    expect(loadWorkspace(storage).token).toMatchObject({ shape: 'round', size: 32.5 })
  })

  it('preserves saved count and layout behavior as the legacy pocket pattern', () => {
    const storage = memoryStorage()
    const workspace = defaultWorkspace()
    const legacy = JSON.parse(JSON.stringify(workspace))
    delete legacy.shared.magnets.patternVersion
    delete legacy.base.magnets.patternVersion
    delete legacy.holder.magnets.patternVersion
    legacy.shared.magnets.layout = 'five-cross'
    storage.setItem('mini-bases.workspace', JSON.stringify({ version: 2, workspace: legacy }))
    expect(loadWorkspace(storage).shared.magnets).toMatchObject({ layout: 'five-cross', patternVersion: 1 })
  })

  it('preserves saved balanced counts for matching bases and holders', () => {
    const storage = memoryStorage()
    const legacy = JSON.parse(JSON.stringify(defaultWorkspace()))
    const footprint = { shape: 'oval', width: 90, length: 52 }
    legacy.base = { ...legacy.base, ...footprint }
    legacy.holder.groups[0] = { ...legacy.holder.groups[0], ...footprint }
    legacy.shared.magnetCounts['oval:90x52'] = 1
    delete legacy.shared.magnets.patternVersion
    delete legacy.base.magnets.patternVersion
    delete legacy.holder.magnets.patternVersion
    storage.setItem('mini-bases.workspace', JSON.stringify({ version: 2, workspace: legacy }))

    const loaded = loadWorkspace(storage)
    expect({ base: loaded.base.magnets.count, holder: holderSlotMagnetCenters(loaded.holder.groups[0], loaded.holder).length }).toEqual({
      base: 1,
      holder: 1,
    })
  })

  it('automatically responds to magnet dimensions until the count is overridden', () => {
    const state = defaultWorkspace()
    state.base = { ...state.base, width: 80, length: 80 }
    state.holder.groups[0] = { ...state.holder.groups[0], width: 80, length: 80 }
    state.shared.magnets = { ...state.shared.magnets, diameter: 3, thickness: 1 }

    const automatic = synchronizeWorkspace(state)
    expect({
      base: automatic.base.magnets.count,
      holder: holderSlotMagnetCenters(automatic.holder.groups[0], automatic.holder).length,
      ribs: automatic.base.ribs.count,
    }).toEqual({
      base: 8,
      holder: 8,
      ribs: 8,
    })

    automatic.shared.magnetCounts['round:80x80'] = 4
    const overridden = synchronizeWorkspace(automatic)
    expect({
      base: overridden.base.magnets.count,
      holder: holderSlotMagnetCenters(overridden.holder.groups[0], overridden.holder).length,
      ribs: overridden.base.ribs.count,
    }).toEqual({
      base: 4,
      holder: 4,
      ribs: 4,
    })

    overridden.base.ribs.count = 0
    overridden.base.pinned = ['ribs']
    expect(synchronizeWorkspace(overridden).base.ribs.count).toBe(0)
  })

  it('restores the workspace from browser storage', () => {
    const storage = memoryStorage()
    const workspace = defaultWorkspace()
    workspace.base.width = 40
    workspace.holder.maxColumns = 4
    workspace.shared.labelsEnabled = false
    workspace.shared.magnets = {
      layout: 'five-cross',
      patternVersion: 1,
      maxCount: 8,
      diameter: 6,
      thickness: 2,
      clearance: 0.3,
      depthClearance: 0.2,
    }
    const synchronized = synchronizeWorkspace(workspace)
    saveWorkspace(storage, synchronized)
    expect(loadWorkspace(storage)).toEqual(synchronized)
  })

  it('preserves saved construction and fit preferences', () => {
    const storage = memoryStorage()
    const workspace = defaultWorkspace()
    workspace.base = { ...workspace.base, width: 80, length: 80, height: 4, floorThickness: 1 }
    workspace.shared.magnets.depthClearance = 0
    const saved = synchronizeWorkspace(workspace)
    saveWorkspace(storage, saved)
    expect(loadWorkspace(storage)).toEqual(saved)
  })

  it('ignores browser storage with a count override no picker offers', () => {
    const storage = memoryStorage()
    const workspace = defaultWorkspace()
    saveWorkspace(storage, { ...workspace, shared: { ...workspace.shared, magnetCounts: { [footprintKey('round', 32, 32)]: 1e9 } } })
    expect(loadWorkspace(storage)).toEqual(defaultWorkspace())
  })

  it('ignores invalid browser storage', () => {
    const storage = memoryStorage()
    storage.setItem('mini-bases.workspace', '{"version":1,"workspace":{"shared":{"labelsEnabled":false}}}')
    expect(loadWorkspace(storage)).toEqual(defaultWorkspace())
  })
})

function customizedWorkspace() {
  const state = defaultWorkspace()
  state.base = { ...state.base, width: 60, length: 60, height: 5, label: { ...state.base.label, text: 'SQUAD 3' } }
  state.holder = { ...state.holder, height: 30 }
  state.paintingTray = { ...state.paintingTray, rows: 2, columns: 3 }
  state.paintRack = { ...state.paintRack, leftEnd: true, rise: 20 }
  state.stem = { ...state.stem, bodyDiameter: 6 }
  state.token = { ...state.token, text: 'A', shape: 'hex', size: 32 }
  state.counter = { ...state.counter, segments: 512 }
  state.shared = { ...state.shared, labelsEnabled: false, magnets: { ...state.shared.magnets, diameter: 6 } }
  state.batch = [{ shape: 'round', width: 40, length: 40, quantity: 3 }]
  return synchronizeWorkspace(state)
}

describe('resetting settings', () => {
  const parts = ['base', 'holder', 'paintingTray', 'paintRack', 'stem', 'token', 'counter'] as const

  it.each([
    ['base', (state: WorkspaceState) => state.base.height],
    ['holder', (state: WorkspaceState) => state.holder.height],
    ['paintingTray', (state: WorkspaceState) => state.paintingTray.rows],
    ['paintRack', (state: WorkspaceState) => state.paintRack],
    ['stem', (state: WorkspaceState) => state.stem],
    ['token', (state: WorkspaceState) => state.token],
    // The counter's magnets are the shared ones, which a reset leaves alone.
    ['counter', ({ counter: { magnets: _shared, ...counter } }: WorkspaceState) => counter],
  ] as const)('restores the %s settings to their defaults', (part, read) => {
    expect(read(resetGenerator(customizedWorkspace(), part))).toEqual(read(defaultWorkspace()))
  })

  it.each(parts)('leaves every other generator unchanged when the %s is reset', (part) => {
    const before = customizedWorkspace()
    const { [part]: _reset, batch: _resetBatch, ...others } = resetGenerator(before, part)
    const { [part]: _original, batch: _originalBatch, ...expected } = before
    expect(others).toEqual(expected)
  })

  it('empties the batch list on a reset base', () => {
    expect(resetGenerator(customizedWorkspace(), 'base').batch).toEqual([])
  })

  it.each(parts.filter((part) => part !== 'base'))('keeps the batch list when the %s is reset', (part) => {
    expect(resetGenerator(customizedWorkspace(), part).batch).toEqual(customizedWorkspace().batch)
  })

  it('keeps the batch list when the shared settings are reset', () => {
    expect(resetShared(customizedWorkspace()).batch).toEqual(customizedWorkspace().batch)
  })

  it('keeps the shared magnet settings on a reset base', () => {
    expect(resetGenerator(customizedWorkspace(), 'base').base.magnets.diameter).toBe(6)
  })

  it('clears custom label text on a reset base', () => {
    expect(resetGenerator(customizedWorkspace(), 'base').base.label.text).toBe(defaultWorkspace().base.label.text)
  })

  it('returns a reset base to the default footprint', () => {
    expect(resetGenerator(customizedWorkspace(), 'base').base.width).toBe(defaultWorkspace().base.width)
  })

  it('restores the shared settings to their defaults', () => {
    expect(resetShared(customizedWorkspace()).shared).toEqual(defaultWorkspace().shared)
  })

  it('applies the default shared settings to every generator that uses them', () => {
    expect(resetShared(customizedWorkspace()).holder.magnets.diameter).toBe(defaultWorkspace().holder.magnets.diameter)
  })

  it('keeps generator-owned settings when the shared settings are reset', () => {
    const reset = resetShared(customizedWorkspace())
    expect({ width: reset.base.width, rows: reset.paintingTray.rows, stem: reset.stem, token: reset.token }).toEqual({
      width: 60,
      rows: 2,
      stem: customizedWorkspace().stem,
      token: customizedWorkspace().token,
    })
  })
})

describe('low-profile holders', () => {
  /** A workspace whose holder has been changed the way the panel changes it. */
  function withHolder(change: (holder: HolderConfig) => HolderConfig, workspace = defaultWorkspace()): WorkspaceState {
    return synchronizeWorkspace({ ...workspace, holder: change(workspace.holder) })
  }
  const withSharedMagnets = (workspace: WorkspaceState, magnets: Partial<WorkspaceState['shared']['magnets']>) =>
    synchronizeWorkspace({ ...workspace, shared: { ...workspace.shared, magnets: { ...workspace.shared.magnets, ...magnets } } })

  it('raises a low-profile holder as the shared magnets grow, keeping it flat', () => {
    const flat = withHolder((holder) => withHolderSlotStyle(holder, 'flat'))
    expect(flat.holder).toMatchObject({ slotDepth: 0, height: 7.25 })

    expect(withSharedMagnets(flat, { thickness: 3 }).holder).toMatchObject({ slotDepth: 0, height: 8.25 })
    expect(withSharedMagnets(flat, { thickness: 3, depthClearance: 0.3 }).holder).toMatchObject({ slotDepth: 0, height: 8.45 })
  })

  it('leaves a holder that already has room for thicker magnets alone', () => {
    expect(withSharedMagnets(defaultWorkspace(), { thickness: 3 }).holder).toMatchObject({ slotDepth: 3, height: 14 })
  })

  it('raises a deep holder only as far as 42mm', () => {
    const deep = withHolder((holder) => ({ ...holder, slotDepth: 34, height: 41.25 }))
    expect(deep.holder).toMatchObject({ slotDepth: 34, height: 41.25 })

    const thicker = withSharedMagnets(deep, { thickness: 2.5 })
    expect(thicker.holder).toMatchObject({ slotDepth: 34, height: 41.75 })
    const tooThick = withSharedMagnets(deep, { thickness: 3 })
    expect(tooThick.holder).toMatchObject({ slotDepth: 33.7, height: 42 })
    expect(minHolderHeight(tooThick.holder)).toBeLessThanOrEqual(42)
  })

  it('makes a deep recess shallower when magnets come back at 42mm', () => {
    const deep = withHolder((holder) => ({ ...holder, magnets: { ...holder.magnets, enabled: false }, slotDepth: 36, height: 42 }))
    expect(deep.holder).toMatchObject({ slotDepth: 36, height: 42 })

    const magnetised = withHolder((holder) => ({ ...holder, magnets: { ...holder.magnets, enabled: true } }), deep)
    expect(magnetised.holder).toMatchObject({ slotDepth: 34.7, height: 42 })
  })

  it('keeps the shared magnet limits when a 42mm holder has a deep recess and no magnets', () => {
    const workspace = defaultWorkspace()
    const deep = withHolder((holder) => ({ ...holder, magnets: { ...holder.magnets, enabled: false }, slotDepth: 36.4, height: 42 }), {
      ...workspace,
      shared: { ...workspace.shared, labelsEnabled: false },
    })
    expect(deep.holder).toMatchObject({ slotDepth: 36.4, height: 42 })
    const limits = sharedMagnetLimits(deep.base, deep.holder)
    expect(limits).toEqual({ thickness: 2.9, depthClearance: 0.5 })
    expect(limits).toEqual(sharedMagnetLimits(workspace.base, workspace.holder))

    // Magnets at those limits still fit once the holder takes them back, by giving up slot depth at 42mm.
    const thickest = withSharedMagnets(deep, { thickness: limits.thickness, depthClearance: limits.depthClearance })
    const magnetised = withHolder((holder) => ({ ...holder, magnets: { ...holder.magnets, enabled: true } }), thickest)
    expect(magnetised.shared.magnets).toMatchObject({ thickness: limits.thickness, depthClearance: limits.depthClearance })
    expect(magnetised.holder.height).toBe(42)
    expect(magnetised.holder.slotDepth).toBeLessThan(36.4)
    expect(minHolderHeight(magnetised.holder)).toBeLessThanOrEqual(42)
  })

  it('caps the shared magnets at what a 42mm holder with a deep recess and magnets has left, so its slot depth stays', () => {
    const deep = withHolder((holder) => ({ ...holder, slotDepth: 34.7, height: 42 }))
    expect(deep.holder).toMatchObject({ slotDepth: 34.7, height: 42 })
    const limits = sharedMagnetLimits(deep.base, deep.holder)
    expect(limits.thickness).toBe(2)
    expect(limits.depthClearance).toBeCloseTo(0.15, 6)

    expect(withSharedMagnets(deep, { thickness: limits.thickness + 0.1 }).holder.slotDepth).toBeLessThan(34.7)
  })

  it('offers the thickest magnets a 42mm holder has room for, through float noise in the limit', () => {
    const deep = withHolder(
      (holder) => ({ ...holder, slotDepth: 34.2, height: 42 }),
      withSharedMagnets(defaultWorkspace(), { depthClearance: 0.05 }),
    )
    expect(deep.holder).toMatchObject({ slotDepth: 34.2, height: 42 })
    expect(sharedMagnetLimits(deep.base, deep.holder).thickness).toBe(2.6)
    expect(withSharedMagnets(deep, { thickness: 2.6 }).holder).toMatchObject({ slotDepth: 34.2, height: 42 })
  })

  it.each([
    { style: 'flat' as const, height: 7.25 },
    { style: 'micro-lip' as const, height: 8.05 },
  ])('leaves the shared magnet limits alone for a $style holder with magnets', ({ style, height }) => {
    const styled = withHolder((holder) => withHolderSlotStyle(holder, style))
    expect(styled.holder.height).toBe(height)
    expect(styled.holder.magnets.enabled).toBe(true)
    expect(sharedMagnetLimits(styled.base, styled.holder)).toEqual({ thickness: 2.9, depthClearance: 0.5 })
  })

  it.each([
    { style: 'flat' as const, slotDepth: 0, height: 7.25, thicker: 8.25 },
    { style: 'micro-lip' as const, slotDepth: 0.8, height: 8.05, thicker: 9.05 },
  ])('keeps a $style holder at its style height as the shared magnets grow and shrink back', ({ style, slotDepth, height, thicker }) => {
    const styled = withHolder((holder) => withHolderSlotStyle(holder, style))
    const grown = withSharedMagnets(styled, { thickness: 3 })
    expect(grown.holder).toMatchObject({ slotDepth, height: thicker })
    expect(holderSlotStyle(grown.holder)).toBe(style)

    const shrunk = withSharedMagnets(grown, { thickness: 2 })
    expect(shrunk.holder).toMatchObject({ slotDepth, height })
    expect(holderSlotStyle(shrunk.holder)).toBe(style)
  })

  it('keeps a micro-lip holder with no magnets at its style height as labels under its slots go and come back', () => {
    const plain = withHolder((holder) => withHolderSlotStyle({ ...holder, magnets: { ...holder.magnets, enabled: false } }, 'micro-lip'))
    expect(plain.holder).toMatchObject({ slotDepth: 0.8, height: 6.35 })
    const labels = (workspace: WorkspaceState, labelsEnabled: boolean) =>
      synchronizeWorkspace({ ...workspace, shared: { ...workspace.shared, labelsEnabled } })

    const unlabelled = labels(plain, false)
    expect(unlabelled.holder).toMatchObject({ slotDepth: 0.8, height: 5.95 })
    expect(holderSlotStyle(unlabelled.holder)).toBe('micro-lip')
    expect(labels(unlabelled, true).holder).toMatchObject({ slotDepth: 0.8, height: 6.35 })
  })

  it('returns a flat holder to its style height when the shared settings reset', () => {
    const grown = withSharedMagnets(
      withHolder((holder) => withHolderSlotStyle(holder, 'flat')),
      { thickness: 3 },
    )
    expect(grown.holder).toMatchObject({ slotDepth: 0, height: 8.25 })
    expect(resetShared(grown).holder).toMatchObject({ slotDepth: 0, height: 7.25 })
  })

  it('leaves a holder height set by hand where it is when the shared magnets shrink', () => {
    const custom = withHolder((holder) => ({ ...holder, slotDepth: 1.5, height: 12 }))
    expect(holderSlotStyle(custom.holder)).toBeUndefined()
    expect(withSharedMagnets(custom, { thickness: 1 }).holder).toMatchObject({ slotDepth: 1.5, height: 12 })
  })

  it('never lets a holder grow past 42mm', () => {
    expect(withHolder((holder) => ({ ...holder, height: 49 })).holder.height).toBe(42)
  })

  it('raises the holder for labels engraved under its slots', () => {
    const workspace = defaultWorkspace()
    const unlabelled = withHolder(
      (holder) => ({ ...holder, magnets: { ...holder.magnets, enabled: false }, slotDepth: 0.8, height: 5.95 }),
      { ...workspace, shared: { ...workspace.shared, labelsEnabled: false } },
    )
    expect(unlabelled.holder).toMatchObject({ slotDepth: 0.8, height: 5.95 })

    expect(synchronizeWorkspace({ ...unlabelled, shared: { ...unlabelled.shared, labelsEnabled: true } }).holder).toMatchObject({
      slotDepth: 0.8,
      height: 6.35,
    })
  })

  it('moves a plain holder between flat and recessed slots by depth alone', () => {
    const plain = (holder: HolderConfig): HolderConfig => ({ ...holder, magnets: { ...holder.magnets, enabled: false } })
    const unlabelled = (workspace: WorkspaceState) =>
      synchronizeWorkspace({ ...workspace, shared: { ...workspace.shared, labelsEnabled: false } })
    const flat = unlabelled(withHolder((holder) => ({ ...plain(holder), slotDepth: 0, height: 5.55 })))
    expect(flat.holder).toMatchObject({ slotDepth: 0, height: 5.55 })

    const recessed = withHolder((holder) => ({ ...holder, slotDepth: 2 }), flat)
    expect(recessed.holder).toMatchObject({ slotDepth: 2, height: 7.15 })

    const reset = withHolder((holder) => ({ ...holder, slotDepth: defaultWorkspace().holder.slotDepth }), recessed)
    expect(reset.holder).toMatchObject({ slotDepth: 3, height: 8.15 })

    const flatAgain = withHolder((holder) => ({ ...holder, slotDepth: 0 }), reset)
    expect(flatAgain.holder).toMatchObject({ slotDepth: 0, height: 8.15 })
  })

  it.each([
    { style: 'flat' as const, slotDepth: 0, height: 7.25 },
    { style: 'micro-lip' as const, slotDepth: 0.8, height: 8.05 },
  ])('saves and reloads a $style holder exactly', ({ style, slotDepth, height }) => {
    const storage = memoryStorage()
    saveWorkspace(
      storage,
      withHolder((holder) => withHolderSlotStyle(holder, style)),
    )
    expect(loadWorkspace(storage).holder).toMatchObject({ slotDepth, height })
  })
})

describe('saved settings that cannot be read', () => {
  const lostFrom = (saved: string | null) => {
    const lost: (number | null)[] = []
    const workspace = loadWorkspace({ getItem: () => saved, setItem: () => undefined }, (version) => lost.push(version))
    expect(workspace).toEqual(defaultWorkspace())
    return lost
  }

  it.each([
    ['settings that fail validation', '{"version":31,"workspace":{"base":1}}', [31]],
    ['a version from the future', '{"version":9999,"workspace":{}}', [9999]],
    ['broken text', '{', [null]],
    ['no saved settings', null, []],
  ])('reports %s', (_name, saved, versions) => {
    expect(lostFrom(saved)).toEqual(versions)
  })
})
