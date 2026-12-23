import {
  defaultHolderConfig,
  holderHasMagnets,
  holderSlotStyle,
  MAX_HOLDER_HEIGHT,
  maxHolderMagnetThickness,
  maxHolderSlotDepth,
  minHolderHeight,
  withHolderSlotStyle,
  type HolderSlotStyle,
} from '../core/geometry/holder'
import {
  defaultPaintingTrayConfig,
  minimumPaintingTrayEdgeMargin,
  minimumPaintingTrayHeight,
  minimumPaintingTraySpacing,
} from '../core/geometry/paintingTray'
import { supportsFivePocketCross } from '../core/geometry/base'
import { defaultPaintRackConfig } from '../core/geometry/paintRack'
import { defaultTokenConfig } from '../core/geometry/token'
import { isRelief, TEXTURE_PATTERNS } from '../core/geometry/texture'
import {
  automaticMagnetCount,
  DEFAULT_PRESET,
  fitToSize,
  footprintKey,
  MAGNET_CHOICES,
  presetFor,
  sizeDefaults,
} from '../core/geometry/presets'
import { defaultFlightStemConfig } from '../core/geometry/stem'
import { DEFAULT_FILAMENTS, isPlaBasicColour, type FilamentColours } from '../core/geometry/filaments'
import {
  COUNTER_FACES,
  COUNTER_RANGES,
  defaultCounterConfig,
  MAX_COUNTER_DRUM_WIDTH,
  MAX_COUNTER_SIZE,
  MAX_COUNTER_VALUE,
  minimumCounterDrumWidth,
  minimumCounterSize,
} from '../core/geometry/counter'
import type {
  BaseConfig,
  FlightStemConfig,
  HolderConfig,
  PaintRackConfig,
  ShapeKind,
  TokenConfig,
  PaintingTrayConfig,
  CounterConfig,
} from '../core/geometry/types'

const WORKSPACE_KEY = 'mini-bases.workspace'
const WORKSPACE_VERSION = 31

const SHAPES = new Set<string>(['round', 'oval', 'pill', 'rect', 'polygon'])

interface SettingsStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface WorkspaceState {
  base: BaseConfig
  holder: HolderConfig
  paintingTray: PaintingTrayConfig
  paintRack: PaintRackConfig
  stem: FlightStemConfig
  token: TokenConfig
  counter: CounterConfig
  /** The colours every generator previews and writes into its 3MF. */
  filaments: FilamentColours
  /** Values exposed by multiple generators have one canonical owner. */
  shared: SharedSettings
  /** Base footprints exported together, each built with the current base settings. */
  batch: BatchEntry[]
}

export interface BatchEntry {
  shape: ShapeKind
  width: number
  length: number
  quantity: number
}

interface SharedSettings {
  labelsEnabled: boolean
  wallThickness: number
  magnetBossWall: number
  magnetCounts: Record<string, number>
  magnets: Pick<BaseConfig['magnets'], 'layout' | 'patternVersion' | 'maxCount' | 'diameter' | 'thickness' | 'clearance' | 'depthClearance'>
}

export function saveWorkspace(storage: SettingsStorage, workspace: WorkspaceState): void {
  try {
    storage.setItem(WORKSPACE_KEY, JSON.stringify({ version: WORKSPACE_VERSION, workspace }))
  } catch {
    // Storage can be unavailable in privacy-restricted browser contexts.
  }
}

function sharedFromBase(base: BaseConfig): SharedSettings {
  return {
    labelsEnabled: base.label.enabled,
    wallThickness: base.wallThickness,
    magnetBossWall: base.magnets.bossWall,
    magnetCounts: {},
    magnets: {
      layout: base.magnets.layout,
      patternVersion: base.magnets.patternVersion,
      maxCount: base.magnets.maxCount,
      diameter: base.magnets.diameter,
      thickness: base.magnets.thickness,
      clearance: base.magnets.clearance,
      depthClearance: base.magnets.depthClearance,
    },
  }
}

/** Rounds a minimum up to the 0.1mm the controls step in, so a value raised to it still builds. */
export const tenthAbove = (minimum: number) => Math.ceil((minimum - 1e-6) * 10) / 10
const atLeast = (value: number, minimum: number) => Math.max(value, tenthAbove(minimum))

export function synchronizeWorkspace(state: WorkspaceState): WorkspaceState {
  const { shared } = state
  const legacyPattern = shared.magnets.patternVersion === 1
  const fiveCross = shared.magnets.layout === 'five-cross' && (legacyPattern || supportsFivePocketCross(state.base.shape, state.base.width))
  const layout = fiveCross ? 'five-cross' : 'balanced'
  const key = footprintKey(state.base.shape, state.base.width, state.base.length)
  const count = fiveCross
    ? 5
    : legacyPattern
      ? shared.magnetCounts[key]
      : (shared.magnetCounts[key] ??
        automaticMagnetCount(
          state.base.width,
          state.base.length,
          shared.magnets.maxCount,
          shared.magnets.diameter,
          shared.magnets.thickness,
        ))
  // A five-pocket cross always takes four supports; the legacy pattern kept whatever supports were set.
  const pins = state.base.pinned.filter((pin) => !(fiveCross && pin === 'ribs'))
  return {
    ...state,
    counter: fittedCounter({
      ...state.counter,
      magnets: {
        diameter: shared.magnets.diameter,
        thickness: shared.magnets.thickness,
        clearance: shared.magnets.clearance,
        depthClearance: shared.magnets.depthClearance,
      },
    }),
    base: fitToSize({
      ...state.base,
      wallThickness: shared.wallThickness,
      label: { ...state.base.label, enabled: shared.labelsEnabled },
      magnets: {
        ...state.base.magnets,
        ...shared.magnets,
        layout,
        bossWall: shared.magnetBossWall,
        count: count ?? state.base.magnets.count,
      },
      pinned: legacyPattern && !fiveCross && !pins.includes('ribs') ? [...pins, 'ribs'] : pins,
    }),
    holder: fittedHolder(
      {
        ...state.holder,
        baseWallThickness: shared.wallThickness,
        magnetBossWall: shared.magnetBossWall,
        magnetCounts: shared.magnetCounts,
        engraving: { ...state.holder.engraving, enabled: shared.labelsEnabled },
        magnets: { ...state.holder.magnets, ...shared.magnets },
      },
      holderSlotStyle(state.holder),
    ),
    paintingTray: {
      ...state.paintingTray,
      height: atLeast(state.paintingTray.height, minimumPaintingTrayHeight({ magnets: shared.magnets })),
      spacing: atLeast(state.paintingTray.spacing, minimumPaintingTraySpacing({ magnets: shared.magnets })),
      edgeMargin: atLeast(state.paintingTray.edgeMargin, minimumPaintingTrayEdgeMargin({ magnets: shared.magnets })),
      magnets: { ...state.paintingTray.magnets, ...shared.magnets, enabled: true },
    },
  }
}

/**
 * A holder tall enough for everything cut into it, and no taller than the panel allows. Height gives way first, so the
 * slot depth someone chose survives; only a holder already at its tallest gets shallower slots.
 */
function fittedHolder(projected: HolderConfig, style: HolderSlotStyle | undefined): HolderConfig {
  // A holder in a slot style stays in it, at whatever height the style now asks for, whichever way the shared settings moved.
  const holder = style ? withHolderSlotStyle(projected, style) : projected
  const minHeight = minHolderHeight(holder)
  const fitted = { ...holder, height: Math.min(MAX_HOLDER_HEIGHT, Math.max(holder.height, minHeight)) }
  if (minHeight <= MAX_HOLDER_HEIGHT + 1e-9) return fitted
  return { ...fitted, slotDepth: Math.max(0, Math.floor((maxHolderSlotDepth(fitted) + 1e-6) * 10) / 10) }
}

/**
 * The thickest shared magnets, and the most depth clearance behind them, that the base and the holder both take. A holder
 * grows to 42mm to fit its magnets, so it limits them only by what its recess leaves at 42mm, and a holder with no
 * magnet pockets limits nothing: a deep recess chosen while magnets were off must not shrink the magnets every other
 * generator uses, and a magnet change must never take slot depth someone chose.
 */
export function sharedMagnetLimits(base: BaseConfig, holder: HolderConfig): { thickness: number; depthClearance: number } {
  const baseThickness = Math.max(0.5, base.height - base.floorThickness) - base.magnets.depthClearance
  const holderThickness = holderHasMagnets(holder) ? maxHolderMagnetThickness({ ...holder, height: MAX_HOLDER_HEIGHT }) : Infinity
  const baseClearance = base.height - base.floorThickness - base.magnets.thickness
  const holderClearance = holderThickness + holder.magnets.depthClearance - holder.magnets.thickness
  // Floored onto the grids the controls step in, with room for float noise: 2.6 can arrive as 2.5999999999999974.
  const below = (value: number, step: number) => Math.floor((value + 1e-6) / step) * step
  return {
    thickness: Math.max(0.5, Number(below(Math.min(baseThickness, holderThickness), 0.1).toFixed(6))),
    depthClearance: Math.max(0, Number(below(Math.min(0.5, baseClearance, holderClearance), 0.05).toFixed(6))),
  }
}

/** Every counter setting kept within what its controls allow, the drums widened and enlarged to take the shared magnets. */
function fittedCounter(counter: CounterConfig): CounterConfig {
  const within = (value: number, [min, max]: readonly [number, number]) => Math.min(Math.max(value, min), max)
  // Only even counts give a drum a flat on top and one underneath.
  const faces = 2 * Math.round(within(counter.faces, COUNTER_FACES) / 2)
  const fitted = {
    ...counter,
    faces,
    first: Math.round(within(counter.first, [0, MAX_COUNTER_VALUE + 1 - faces])),
    relief: within(counter.relief, COUNTER_RANGES.relief),
    inlay: within(counter.inlay, COUNTER_RANGES.inlay),
    clearance: within(counter.clearance, COUNTER_RANGES.clearance),
    click: within(counter.click, COUNTER_RANGES.click),
    insertClearance: within(counter.insertClearance, COUNTER_RANGES.insertClearance),
  }
  const widened = { ...fitted, drumWidth: within(fitted.drumWidth, [minimumCounterDrumWidth(fitted), MAX_COUNTER_DRUM_WIDTH]) }
  return { ...widened, size: within(widened.size, [Math.ceil(minimumCounterSize(widened) * 20 - 1e-6) / 20, MAX_COUNTER_SIZE]) }
}

export function defaultWorkspace(): WorkspaceState {
  const base = presetFor(DEFAULT_PRESET)
  return synchronizeWorkspace({
    base,
    holder: defaultHolderConfig(),
    paintingTray: defaultPaintingTrayConfig(),
    paintRack: defaultPaintRackConfig(),
    stem: defaultFlightStemConfig(),
    token: defaultTokenConfig(),
    counter: defaultCounterConfig(),
    filaments: DEFAULT_FILAMENTS,
    shared: sharedFromBase(base),
    batch: [],
  })
}

export type GeneratorSettings = Exclude<keyof WorkspaceState, 'shared' | 'batch' | 'filaments'>

/** The batch is a list of base footprints, so it belongs to the base generator and resets with it. */
export function resetGenerator(state: WorkspaceState, part: GeneratorSettings): WorkspaceState {
  return synchronizeWorkspace({ ...state, [part]: defaultWorkspace()[part], ...(part === 'base' ? { batch: [] } : {}) })
}

export function resetShared(state: WorkspaceState): WorkspaceState {
  return synchronizeWorkspace({ ...state, shared: defaultWorkspace().shared })
}

const MIGRATIONS = [
  migrateWorkspaceV1,
  migrateWorkspaceV2,
  migrateWorkspaceV3,
  migrateWorkspaceV4,
  migrateWorkspaceV5,
  migrateWorkspaceV6,
  migrateWorkspaceV7,
  migrateWorkspaceV8,
  migrateWorkspaceV9,
  migrateWorkspaceV10,
  migrateWorkspaceV11,
  migrateWorkspaceV12,
  migrateWorkspaceV13,
  migrateWorkspaceV14,
  migrateWorkspaceV15,
  migrateWorkspaceV16,
  migrateWorkspaceV17,
  migrateWorkspaceV18,
  migrateWorkspaceV19,
  migrateWorkspaceV20,
  migrateWorkspaceV21,
  migrateWorkspaceV22,
  migrateWorkspaceV23,
  migrateWorkspaceV24,
  migrateWorkspaceV25,
  migrateWorkspaceV26,
  migrateWorkspaceV27,
  migrateWorkspaceV28,
  migrateWorkspaceV29,
  migrateWorkspaceV30,
]

function migrateWorkspace(version: unknown, value: unknown): unknown {
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1 || version > WORKSPACE_VERSION) return undefined
  return MIGRATIONS.slice(version - 1).reduce((migrated, migrate) => migrate(migrated), value)
}

/** Saved or shared state that passes validation, before anything is fitted to it. */
function checkedWorkspace(value: unknown): WorkspaceState | undefined {
  const workspace = withValidBatch(value)
  if (!isWorkspaceState(workspace, defaultWorkspace())) return undefined
  const base = { ...workspace.base } as BaseConfig & { underside?: unknown }
  delete base.underside
  return { ...workspace, base }
}

function validWorkspace(value: unknown): WorkspaceState | undefined {
  const workspace = checkedWorkspace(value)
  return workspace && synchronizeWorkspace(workspace)
}

/** `onLost` hears when saved settings exist but cannot be read, so they start over; it gets their version, or null without one. */
export function loadWorkspace(storage: SettingsStorage, onLost?: (version: number | null) => void): WorkspaceState {
  let saved: string | null = null
  let version: unknown
  try {
    saved = storage.getItem(WORKSPACE_KEY)
    if (saved === null) return defaultWorkspace()
    const parsed = JSON.parse(saved) as { version?: unknown; workspace?: unknown }
    version = parsed.version
    const workspace = validWorkspace(migrateWorkspace(version, parsed.workspace))
    if (workspace) return workspace
  } catch {
    // Storage can be unavailable, and saved text or a migration of it can be broken.
  }
  if (saved !== null) onLost?.(typeof version === 'number' ? version : null)
  return defaultWorkspace()
}

const PARTS: readonly GeneratorSettings[] = ['base', 'holder', 'paintingTray', 'paintRack', 'stem', 'token', 'counter']
const PARTS_USING_SHARED = new Set<GeneratorSettings>(['base', 'holder', 'paintingTray', 'counter'])

/**
 * One generator's settings and the shared settings that shape it, as a share link carries them.
 * The base batch stays behind: it is the sender's own export queue, not part of the base's design.
 */
interface WorkspaceSetup {
  version: number
  part: GeneratorSettings
  config: WorkspaceState[GeneratorSettings]
  shared?: SharedSettings
}

function magnetCountKeys(workspace: WorkspaceState, part: GeneratorSettings): string[] {
  if (part === 'base') return [footprintKey(workspace.base.shape, workspace.base.width, workspace.base.length)]
  if (part === 'holder') return workspace.holder.groups.map((group) => footprintKey(group.shape, group.width, group.length))
  return []
}

export function workspaceSetup(workspace: WorkspaceState, part: GeneratorSettings): WorkspaceSetup {
  const setup: WorkspaceSetup = { version: WORKSPACE_VERSION, part, config: workspace[part] }
  if (!PARTS_USING_SHARED.has(part)) return setup
  const keys = magnetCountKeys(workspace, part)
  const magnetCounts = Object.fromEntries(Object.entries(workspace.shared.magnetCounts).filter(([key]) => keys.includes(key)))
  return { ...setup, shared: { ...workspace.shared, magnetCounts } }
}

/**
 * Lays an untrusted setup over a workspace through the same migrations and validation
 * as saved state. Count overrides for the setup's own footprints are replaced, so an
 * automatic count in the setup stays automatic; other footprints keep their overrides.
 */
export function applyWorkspaceSetup(
  workspace: WorkspaceState,
  setup: unknown,
): { workspace: WorkspaceState; part: GeneratorSettings } | undefined {
  if (typeof setup !== 'object' || setup === null) return undefined
  const { version, part, config, shared } = setup as Record<string, unknown>
  const key = PARTS.find((candidate) => candidate === part)
  if (!key) return undefined
  const usesShared = PARTS_USING_SHARED.has(key) && shared !== undefined
  const migrated = migrateWorkspace(version, { ...workspace, [key]: config, shared: usesShared ? shared : workspace.shared })
  if (typeof migrated !== 'object' || migrated === null) return undefined
  const incoming = migrated as Record<string, unknown>
  const candidate = checkedWorkspace({ ...workspace, [key]: incoming[key], shared: usesShared ? incoming.shared : workspace.shared })
  if (!candidate) return undefined
  if (!usesShared) return { workspace: synchronizeWorkspace(candidate), part: key }
  // The kept overrides go in before anything is fitted: fitted without them, a holder could lose slot depth for magnets
  // an override of the recipient's had taken out, and putting the override back afterwards would not return it.
  const replaced = magnetCountKeys(candidate, key)
  const kept = Object.entries(workspace.shared.magnetCounts).filter(([footprint]) => !replaced.includes(footprint))
  const magnetCounts = { ...Object.fromEntries(kept), ...candidate.shared.magnetCounts }
  return { workspace: synchronizeWorkspace({ ...candidate, shared: { ...candidate.shared, magnetCounts } }), part: key }
}

/**
 * Counters became two drums either side of a pointer, pulled onto it by magnets. A saved axle counter keeps what it
 * counts, how its digits print, its size and its mark's kind, its plates' colour goes to the pointer, and the axle's
 * fits, its number of dials and the plates' artwork go. An odd number of numbers rounds up to the next even one.
 */
function migrateWorkspaceV30(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value
  const workspace = value as Record<string, unknown>
  const counter = workspace.counter as Record<string, unknown> | null | undefined
  if (typeof counter !== 'object' || counter === null || 'pointerFilament' in counter) return value
  const defaults = defaultCounterConfig()
  const faces = typeof counter.faces === 'number' ? Math.min(COUNTER_FACES[1], 2 * Math.ceil(counter.faces / 2)) : defaults.faces
  const first = typeof counter.first === 'number' ? Math.min(counter.first, MAX_COUNTER_VALUE + 1 - faces) : defaults.first
  const kept = ['size', 'countDown', 'digits', 'relief', 'inlay'] as const
  return {
    ...workspace,
    counter: {
      ...defaults,
      ...Object.fromEntries(kept.filter((key) => key in counter).map((key) => [key, counter[key]])),
      faces,
      first,
      mark: counter.mark === 'none' ? 'none' : counter.mark === 'bar' ? 'bar' : 'arrows',
      pointerFilament: counter.plateFilament === 3 ? 3 : 1,
    },
  }
}

/** Counters were redesigned, sharing no settings with the dials they replaced. */
function migrateWorkspaceV29(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value
  return { ...(value as Record<string, unknown>), counter: defaultCounterConfig() }
}

/**
 * Polygon bases could turn, and labels could be raised or engraved anywhere; every saved base keeps its letters as
 * they were, raised on a hollow base and engraved into a solid one. A hollow relief base engraves whatever its style.
 */
function migrateWorkspaceV28(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value
  const workspace = value as Record<string, unknown>
  const base = workspace.base as Partial<BaseConfig> | undefined
  if (typeof base !== 'object' || base === null || typeof base.label !== 'object' || base.label === null) return value
  return { ...workspace, base: { ...base, rotation: 0, label: { ...base.label, style: base.solid ? 'engraved' : 'raised' } } }
}

/** Bases could be left solid or hollow; every saved one stays as it was, which was solid only under relief. */
function migrateWorkspaceV27(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value
  const workspace = value as Record<string, unknown>
  const base = workspace.base as Partial<BaseConfig> | undefined
  if (typeof base !== 'object' || base === null) return value
  return { ...workspace, base: { ...base, solid: base.texture !== undefined && isRelief(base.texture.pattern) } }
}

/**
 * Size-driven settings learnt whether they follow the footprint. One saved away from what its size gives was set by
 * hand, so it stays pinned; the rest follow the size from now on.
 */
function migrateWorkspaceV26(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value
  const workspace = value as Record<string, unknown>
  const base = workspace.base as BaseConfig | undefined
  if (typeof base !== 'object' || base === null) return value
  const auto = sizeDefaults(base)
  const saved = {
    height: base.height,
    floorThickness: base.floorThickness,
    cornerRadius: base.cornerRadius,
    labelHeight: base.label?.height,
    ribs: base.ribs?.count,
  }
  const pinned = (Object.keys(saved) as (keyof typeof saved)[]).filter(
    (key) => typeof saved[key] === 'number' && Math.abs(saved[key] - auto[key]) > 1e-9,
  )
  return { ...workspace, base: { ...base, pinned } }
}

/** Version 25 only changed the counter, which version 30 replaced. */
function migrateWorkspaceV25(value: unknown): unknown {
  return value
}

/** Version 24 only changed the counter, which version 30 replaced. */
function migrateWorkspaceV24(value: unknown): unknown {
  return value
}

/** Version 23 only changed the counter, which version 30 replaced. */
function migrateWorkspaceV23(value: unknown): unknown {
  return value
}

/** Version 22 only changed the counter, which version 30 replaced. */
function migrateWorkspaceV22(value: unknown): unknown {
  return value
}

/** Version 21 only changed the counter, which version 30 replaced. */
function migrateWorkspaceV21(value: unknown): unknown {
  return value
}

/** Version 20 only changed the counter, which version 30 replaced. */
function migrateWorkspaceV20(value: unknown): unknown {
  return value
}

/** Counters went back to full-size dials with press-in tiles, which flush far less than digits printed in the dial. */
function migrateWorkspaceV19(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value
  return { ...(value as Record<string, unknown>), counter: defaultCounterConfig() }
}

/** Version 18 only changed the counter's defaults, which version 19 replaced. */
function migrateWorkspaceV18(value: unknown): unknown {
  return value
}

/** The slim caddy shares no dimensions with the drums and pointer it replaced, and colours arrived with it. */
function migrateWorkspaceV17(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value
  return { ...(value as Record<string, unknown>), counter: defaultCounterConfig(), filaments: DEFAULT_FILAMENTS }
}

/** Version 16 only added magnet detents to the counter, which version 17 replaced. */
function migrateWorkspaceV16(value: unknown): unknown {
  return value
}

function migrateWorkspaceV15(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value
  const { movementTray: _movementTray, ...workspace } = value as Record<string, unknown>
  return workspace
}

function migrateWorkspaceV14(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value
  const workspace = value as Record<string, unknown>
  if (typeof workspace.base !== 'object' || workspace.base === null) return value
  return { ...workspace, base: { ...workspace.base, texture: presetFor(DEFAULT_PRESET).texture } }
}

/** Version 13 only added the counter and its colours, which version 17 replaced. */
function migrateWorkspaceV13(value: unknown): unknown {
  return value
}

function migrateWorkspaceV12(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value
  return { ...(value as Record<string, unknown>), paintRack: defaultPaintRackConfig() }
}

function migrateWorkspaceV11(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value
  const { adapter: _adapter, ...workspace } = value as Record<string, unknown>
  return workspace
}

/** Version 11 only added the adapter generator, which version 12 removed again. */
function migrateWorkspaceV10(value: unknown): unknown {
  return value
}

/** Version 10 only added the movement tray generator, which version 16 removed again. */
function migrateWorkspaceV9(value: unknown): unknown {
  return value
}

function isBatchEntry(entry: unknown): entry is BatchEntry {
  if (typeof entry !== 'object' || entry === null) return false
  const { shape, width, length, quantity } = entry as Record<string, unknown>
  const size = (value: unknown) => typeof value === 'number' && value >= 15 && value <= 180
  return (
    typeof shape === 'string' && SHAPES.has(shape) && size(width) && size(length) && Number.isInteger(quantity) && (quantity as number) >= 1
  )
}

/** Workspaces saved before batches existed load with an empty one, and a damaged entry costs only itself. */
function withValidBatch(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value
  const { batch } = value as Record<string, unknown>
  return { ...value, batch: Array.isArray(batch) ? batch.filter(isBatchEntry) : [] }
}

function migrateWorkspaceV8(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value
  const workspace = value as Record<string, unknown>
  const saved = workspace.token as Record<string, unknown> | undefined
  if (!saved || !('diameter' in saved)) return value
  const { diameter, ...token } = saved
  return { ...workspace, token: { ...token, shape: 'round', size: diameter, cornerRadius: defaultTokenConfig().cornerRadius } }
}

function migrateWorkspaceV7(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value
  return { ...(value as Record<string, unknown>), token: defaultTokenConfig() }
}

function migrateWorkspaceV6(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value
  return { ...(value as Record<string, unknown>), paintingTray: defaultPaintingTrayConfig() }
}

function migrateWorkspaceV5(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value
  const workspace = value as Record<string, unknown>
  const stem = workspace.stem
  if (typeof stem !== 'object' || stem === null) return value
  return { ...workspace, stem: { ...defaultFlightStemConfig(), ...stem } }
}

function migrateWorkspaceV4(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value
  return { ...(value as Record<string, unknown>), stem: defaultFlightStemConfig() }
}

function migrateWorkspaceV3(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value
  const workspace = value as Record<string, unknown>
  const holder = workspace.holder as Record<string, unknown> | undefined
  if (!holder || typeof holder.spacing !== 'number' || !Number.isFinite(holder.spacing)) return value
  return { ...workspace, holder: { ...holder, edgeSpacing: holder.spacing / 2 } }
}

function migrateWorkspaceV2(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value
  const workspace = value as Record<string, unknown>
  const shared = workspace.shared as Record<string, unknown> | undefined
  const base = workspace.base as Record<string, unknown> | undefined
  const holder = workspace.holder as Record<string, unknown> | undefined
  if (!shared || !base || !holder) return value
  const sharedMagnets = shared.magnets as Record<string, unknown> | undefined
  const baseMagnets = base.magnets as Record<string, unknown> | undefined
  const holderMagnets = holder.magnets as Record<string, unknown> | undefined
  if (!sharedMagnets || !baseMagnets || !holderMagnets) return value
  const patternVersion = sharedMagnets.layout === 'five-cross' ? 1 : 2
  return {
    ...workspace,
    shared: { ...shared, magnets: { ...sharedMagnets, patternVersion } },
    base: { ...base, magnets: { ...baseMagnets, patternVersion } },
    holder: { ...holder, magnets: { ...holderMagnets, patternVersion } },
  }
}

function migrateWorkspaceV1(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value
  const workspace = value as Record<string, unknown>
  const shared = workspace.shared as Record<string, unknown> | undefined
  const base = workspace.base as Record<string, unknown> | undefined
  const holder = workspace.holder as Record<string, unknown> | undefined
  if (!shared || !base || !holder) return value
  const sharedMagnets = shared.magnets as Record<string, unknown> | undefined
  const baseMagnets = base.magnets as Record<string, unknown> | undefined
  const holderMagnets = holder.magnets as Record<string, unknown> | undefined
  if (!sharedMagnets || !baseMagnets || !holderMagnets) return value
  return {
    ...workspace,
    shared: { ...shared, magnets: { ...sharedMagnets, layout: 'balanced' } },
    base: { ...base, magnets: { ...baseMagnets, layout: 'balanced' } },
    holder: { ...holder, magnets: { ...holderMagnets, layout: 'balanced' } },
  }
}

function hasShape(value: unknown, template: unknown): boolean {
  if (typeof template === 'number') return typeof value === 'number' && Number.isFinite(value)
  if (Array.isArray(template)) return Array.isArray(value) && (template.length === 0 || value.every((item) => hasShape(item, template[0])))
  if (typeof template !== 'object' || template === null) return typeof value === typeof template
  if (typeof value !== 'object' || value === null) return false
  return Object.entries(template).every(([key, child]) => hasShape((value as Record<string, unknown>)[key], child))
}

function isTokenImage(image: unknown): boolean {
  if (image === null) return true
  const { name, width, height, luminance } = image as Record<string, unknown>
  return (
    typeof name === 'string' &&
    Number.isInteger(width) &&
    Number.isInteger(height) &&
    typeof luminance === 'string' &&
    Math.ceil(((width as number) * (height as number)) / 3) * 4 === luminance.length
  )
}

function isWorkspaceState(value: unknown, template: WorkspaceState): value is WorkspaceState {
  if (!hasShape(value, template)) return false
  const workspace = value as WorkspaceState
  return (
    SHAPES.has(workspace.base.shape) &&
    TEXTURE_PATTERNS.includes(workspace.base.texture.pattern) &&
    ['raised', 'engraved'].includes(workspace.base.label.style) &&
    ['balanced', 'five-cross'].includes(workspace.shared.magnets.layout) &&
    [1, 2].includes(workspace.shared.magnets.patternVersion) &&
    workspace.stem.kind === 'stem' &&
    workspace.token.kind === 'token' &&
    ['round', 'square', 'hex'].includes(workspace.token.shape) &&
    ['taper', 'straight', 'bevel', 'round'].includes(workspace.token.profile) &&
    isTokenImage(workspace.token.image) &&
    workspace.paintingTray.kind === 'painting-tray' &&
    workspace.counter.kind === 'counter' &&
    ['tiles', 'inlaid', 'engraved', 'raised'].includes(workspace.counter.digits) &&
    ['arrows', 'bar', 'none'].includes(workspace.counter.mark) &&
    [1, 3].includes(workspace.counter.pointerFilament) &&
    workspace.base.pinned.every((key) => ['height', 'floorThickness', 'cornerRadius', 'labelHeight', 'ribs'].includes(key)) &&
    Object.values(workspace.filaments).every(isPlaBasicColour) &&
    workspace.paintRack.kind === 'paint-rack' &&
    workspace.paintRack.items.length > 0 &&
    workspace.paintRack.items.every((item) => ['module', 'corner'].includes(item.kind)) &&
    ['round', 'oval', 'flared', 'pistol'].includes(workspace.paintingTray.handle.shape) &&
    ['peg', 'ball'].includes(workspace.stem.connection) &&
    workspace.holder.groups.every((group) => SHAPES.has(group.shape)) &&
    [workspace.shared.magnetCounts, workspace.holder.magnetCounts].every(isMagnetCounts)
  )
}

/** Count overrides are only ever counts a picker offers; anything else would lay out an impossible number of pockets. */
function isMagnetCounts(counts: unknown): boolean {
  return (
    typeof counts === 'object' &&
    counts !== null &&
    !Array.isArray(counts) &&
    Object.values(counts).every((count) => typeof count === 'number' && MAGNET_CHOICES.includes(count))
  )
}
