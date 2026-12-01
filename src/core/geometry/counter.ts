import type { CrossSection, Manifold, ManifoldToplevel, Mat4, Vec3 } from 'manifold-3d'
import { buildResult, withOwner, type BuildResult } from './build'
import { COUNTER_DIGITS } from './counterDigits'
import { trimNumber } from './outline'
import { partSegments, previewSegmentsFor } from './quality'
import type { CounterConfig, CounterPart, CounterTile } from './types'

/*
 * Two drums of an even number of faces stand on the table either side of a pointer, each resting on a flat with its
 * count on the flat on top. A magnet sits flush on the axis in each drum's inner end and in each side of the pointer, so
 * each drum is pulled onto the pointer. A ring of pips on that end, one per face, sits in 45° cone dimples in the
 * pointer, which centre the drum and hold it `clearance` off; turning a drum lifts its pips out by `click` against the
 * magnets, so every count clicks into place. Nothing else stands out of an end.
 *
 * The assembly is modelled the way it is used: axis along X, front towards -Y, standing on z = 0. Each drum prints on
 * its outer end, so its pips and magnet face up, and the pointer on its left face.
 */

const BASE_FACES = 10
const degrees = (angle: number) => (angle * Math.PI) / 180

/** A ten-faced drum across its flats, which `size` measures, and how much further out each face moves per extra ten faces. */
export const DEFAULT_COUNTER_SIZE = 34.95
const FACE_GROWTH = 10.6
export const MIN_COUNTER_SIZE = 27
export const MAX_COUNTER_SIZE = 60
/** Two drums, tens and units by default, the pointer between them. */
export const COUNTER_DRUMS = 2
export const COUNTER_FACES = [6, 20] as const
/** Numbers stop at two digits, which is all a face has room for. */
export const MAX_COUNTER_VALUE = 99
export const MAX_COUNTER_DRUM_WIDTH = 24

/** Height of each tile under its raised digit; the 3MF changes filament above it. */
export const COUNTER_TILE_BASE = 1
/** How far a tile's digit stands up from its base, which leaves it flush with the face. */
const TILE_RELIEF = 0.6
/** Depth of the pocket each tile presses into. */
export const COUNTER_POCKET = COUNTER_TILE_BASE + TILE_RELIEF
/** Cuts start this far outside the face they cut, so no face is left coplanar. */
const OVERCUT = 0.05
/** Least material between neighbouring cuts. */
const WALL = 1
/** Material left round each face's tile pocket, between it and the face's edges. */
const TILE_WALL = 0.8
/** Space between a tile's digit and its edge; with the wall, it keeps the digits nearly as large as printed-in ones. */
const DIGIT_MARGIN = 0.4
/** Space between a printed-in number and its face's edges, which gives a default face a 9.4mm digit. */
const NUMBER_MARGIN = 0.98
/** The digits' outlines are drawn this tall. */
const DIGIT_OUTLINE_HEIGHT = 9.4
/** The space between the two digits of a number. */
const DIGIT_GAP = 0.6
const MIN_DIGIT_HEIGHT = 3
/** Radius of the flat top of each pip. */
const PIP_TIP = 0.3
/** The pointer's least thickness, wide enough for an arrow at each neighbouring drum; thicker magnets thicken it. */
const POINTER = 6
/** Each arrow on the pointer's top: its length along the axis, its width across it, and its gap from the middle. */
const ARROW_LENGTH = 1.9
const ARROW_WIDTH = 6
const ARROW_GAP = 0.5
/** Space between tiles laid out on their plate. */
const TILE_SPACING = 3
/** Preview-only: the gap added either side of the pointer, so seated pips and dimples never meet in one mesh. */
const PREVIEW_GAP = 0.05
/** How far an exploded preview lifts each tile clear of its pocket, and spreads the pieces, as a share of a drum's width. */
const EXPLODED_LIFT = 4
const EXPLODED_SPREAD = 0.75

/** What each setting may be set to. */
export const COUNTER_RANGES = {
  relief: [0.2, 1],
  inlay: [0.2, 1.6],
  clearance: [0.1, 0.6],
  click: [0.2, 0.8],
  insertClearance: [0, 0.2],
} as const

type DetentFit = Pick<CounterConfig, 'clearance' | 'click'>
type MagnetFit = Pick<CounterConfig, 'magnets'>
type FaceFit = Pick<CounterConfig, 'size' | 'faces'>
type NumberFit = Pick<CounterConfig, 'faces' | 'first'>
type DigitFit = Pick<CounterConfig, 'digits' | 'relief' | 'inlay'>

/** A pip stands the seated gap plus the click, so turning a drum lifts it off its neighbour by `click`. */
const pipHeight = (config: DetentFit) => config.clearance + config.click
/** Pips and dimples are 45° cones, so a pip's radius at its end is its tip plus its height. */
const pipRadius = (config: DetentFit) => PIP_TIP + pipHeight(config)
const magnetPocket = ({ magnets }: MagnetFit) => ({
  radius: (magnets.diameter + magnets.clearance) / 2,
  depth: magnets.thickness + magnets.depthClearance,
})
/** The pointer takes a magnet in each face, with a wall between the two pockets. */
const pointerThickness = (config: MagnetFit) => Math.max(POINTER, 2 * magnetPocket(config).depth + WALL)
/** How deep the digits reach into a face. */
const digitDepth = (config: DigitFit) =>
  config.digits === 'tiles'
    ? COUNTER_POCKET
    : config.digits === 'inlaid'
      ? config.relief + config.inlay
      : config.digits === 'engraved'
        ? config.relief
        : 0
/** How far raised digits stand off their faces. */
const raisedBy = (config: Pick<CounterConfig, 'digits' | 'relief'>) => (config.digits === 'raised' ? config.relief : 0)
const marginFor = ({ digits }: Pick<CounterConfig, 'digits'>) => (digits === 'tiles' ? TILE_WALL + DIGIT_MARGIN : NUMBER_MARGIN)

/** A drum's shape for its size and number of faces. */
function faceGeometry({ size, faces }: FaceFit) {
  const half = Math.PI / faces
  const apothem = size / 2 + (FACE_GROWTH * (faces / BASE_FACES - 1) * size) / DEFAULT_COUNTER_SIZE
  const corner = apothem / Math.cos(half)
  return {
    pitch: 360 / faces,
    apothem,
    corner,
    /** Half a face's width across it. */
    halfFace: apothem * Math.tan(half),
    /** How far the drum reaches front and back: to a corner when one points that way, otherwise to a side flat. */
    halfLength: faces % 4 === 2 ? corner : apothem,
  }
}

/** Each face's number, from the top face round. */
const faceValues = ({ faces, first }: NumberFit) => Array.from({ length: faces }, (_face, i) => first + i)

// Each digit stands upright read from the front, its top towards +Y and its width along the axis as X.
const DIGIT_RINGS = COUNTER_DIGITS.map((rings) => rings.map((ring) => ring.map(([u, v]): [number, number] => [v, -u])))
const extent = (rings: readonly (readonly (readonly [number, number])[])[], axis: 0 | 1) => {
  const values = rings.flat().map((point) => point[axis])
  return [Math.min(...values), Math.max(...values)] as const
}
/** A number's outline at the outlines' height, its digits side by side along the axis and centred on its middle. */
function numberRings(value: number): [number, number][][] {
  const glyphs = String(value)
    .split('')
    .map((digit) => DIGIT_RINGS[Number(digit)])
  const widths = glyphs.map((rings) => extent(rings, 0))
  let cursor = -(widths.reduce((total, [low, high]) => total + high - low, 0) + DIGIT_GAP * (glyphs.length - 1)) / 2
  return glyphs.flatMap((rings, i) => {
    const offset = cursor - widths[i][0]
    cursor += widths[i][1] - widths[i][0] + DIGIT_GAP
    return rings.map((ring) => ring.map(([x, y]): [number, number] => [x + offset, y]))
  })
}
/** The longest number's length along the axis over its height. */
const numbersLength = (config: NumberFit) =>
  Math.max(
    ...faceValues(config).map((value) => {
      const [low, high] = extent(numberRings(value), 0)
      return (high - low) / DIGIT_OUTLINE_HEIGHT
    }),
  )

/** The room a face gives its number, across the face and along the axis, and the tile pocket's half sizes. */
function numberRoom(config: FaceFit & Pick<CounterConfig, 'drumWidth' | 'digits'>) {
  const { halfFace } = faceGeometry(config)
  const margin = marginFor(config)
  return {
    across: 2 * (halfFace - margin),
    along: config.drumWidth - 2 * margin,
    pocketX: config.drumWidth / 2 - TILE_WALL,
    pocketY: halfFace - TILE_WALL,
  }
}
/** How tall every number is: all alike, as large as the longest allows. */
function numberHeight(config: FaceFit & NumberFit & Pick<CounterConfig, 'drumWidth' | 'digits'>) {
  const room = numberRoom(config)
  return Math.min(room.across, room.along / numbersLength(config))
}

/** The narrowest drum that gives its numbers room and keeps a wall behind its magnets. */
export function minimumCounterDrumWidth(config: MagnetFit & NumberFit & Pick<CounterConfig, 'digits'>): number {
  const magnets = magnetPocket(config).depth + WALL
  return Math.ceil(Math.max(2 * marginFor(config) + MIN_DIGIT_HEIGHT * numbersLength(config), magnets) * 10 - 1e-6) / 10
}

/** The thickest magnet a drum holds with a wall behind its pocket. */
export const maximumCounterMagnetThickness = (config: Pick<CounterConfig, 'drumWidth' | 'magnets'>): number =>
  Math.floor((config.drumWidth - WALL - config.magnets.depthClearance) * 10 + 1e-6) / 10

/** The pips ring each end this far from the axis, as far out as the digits allow. */
const pipBearing = (config: FaceFit & DetentFit & DigitFit) => faceGeometry(config).apothem - digitDepth(config) - WALL - pipRadius(config)

/**
 * Large enough for a readable number and the pointer's mark on each face, and for a ring of dimples round the magnet
 * that touch neither each other nor its pocket.
 */
export function minimumCounterSize(config: FaceFit & DetentFit & DigitFit & MagnetFit & Pick<CounterConfig, 'mark'>): number {
  const radius = pipRadius(config)
  const half = Math.PI / config.faces
  const bearing = Math.max(magnetPocket(config).radius + WALL + radius, (2 * radius + WALL) / (2 * Math.sin(half)))
  const apothem = bearing + radius + WALL + digitDepth(config)
  const halfFace = (Math.max(MIN_DIGIT_HEIGHT, config.mark === 'none' ? 0 : ARROW_WIDTH) / 2 + marginFor(config)) / Math.tan(half)
  const perSize = 0.5 + (FACE_GROWTH * (config.faces / BASE_FACES - 1)) / DEFAULT_COUNTER_SIZE
  return Math.max(MIN_COUNTER_SIZE, Math.max(apothem, halfFace) / perSize)
}

export function defaultCounterConfig(): CounterConfig {
  return {
    kind: 'counter',
    size: DEFAULT_COUNTER_SIZE,
    drumWidth: 12,
    faces: 10,
    first: 0,
    countDown: false,
    digits: 'inlaid',
    relief: 0.4,
    inlay: 0.8,
    insertClearance: 0.05,
    mark: 'arrows',
    pointerFilament: 1,
    clearance: 0.2,
    click: 0.4,
    magnets: { diameter: 5, thickness: 2, clearance: 0.2, depthClearance: 0.1 },
    segments: previewSegmentsFor(counterExportSize({ size: DEFAULT_COUNTER_SIZE, faces: 10 })),
  }
}

/** What the drums count, as a reader would write it: 00–99 for ten numbers from 0, or each drum's own run of numbers. */
export function counterRange(config: Pick<CounterConfig, 'faces' | 'first' | 'countDown'>, dash = '–'): string {
  if (config.faces === 10 && config.first === 0 && !config.countDown) return `00${dash}99`
  const last = config.first + config.faces - 1
  return `2×${config.countDown ? `${last}${dash}${config.first}` : `${config.first}${dash}${last}`}`
}

export function counterName(config: Pick<CounterConfig, 'size' | 'faces' | 'first' | 'countDown'>): string {
  const original = config.faces === 10 && config.first === 0 && !config.countDown
  return `counter-${original ? '' : `${counterRange(config, '-').replace('×', 'x')}-`}${trimNumber(config.size)}mm`
}

/** Across the counter's widest part, which sets its curve segments. */
export function counterExportSize(config: FaceFit): number {
  return 2 * faceGeometry(config).corner
}

/** The tiles to print: every face of every drum, and the pointer's mark. */
function tileList({ faces, mark, digits }: Pick<CounterConfig, 'faces' | 'mark' | 'digits'>) {
  if (digits !== 'tiles') return []
  return [
    ...Array.from({ length: COUNTER_DRUMS }, (_drum, drum) =>
      Array.from({ length: faces }, (_face, face) => ({ tile: face as CounterTile, drum: drum as number | undefined })),
    ).flat(),
    ...(mark === 'none' ? [] : [{ tile: 'mark' as CounterTile, drum: undefined }]),
  ]
}

/** The parts to print: the drums and pointer, then the tiles as one plate or each tile on its own. */
export function counterParts(
  config: Pick<CounterConfig, 'faces' | 'first' | 'mark' | 'digits' | 'pointerFilament'>,
  tiles: 'each' | 'plate' = 'plate',
): { part: CounterPart; name: string; drum?: number; tile?: CounterTile; filament?: 3 }[] {
  const parts: { part: CounterPart; name: string; drum?: number; tile?: CounterTile; filament?: 3 }[] = [
    ...Array.from({ length: COUNTER_DRUMS }, (_drum, drum) => ({ part: 'drum' as const, name: `drum-${drum + 1}`, drum })),
    { part: 'pointer', name: 'pointer', ...(config.pointerFilament === 3 ? { filament: 3 as const } : {}) },
  ]
  const list = tileList(config)
  if (list.length === 0) return parts
  if (tiles === 'plate') return [...parts, { part: 'tiles', name: 'tiles' }]
  const values = faceValues(config)
  return [
    ...parts,
    ...list.map(({ tile, drum }) => ({
      part: 'tiles' as const,
      name: tile === 'mark' ? 'tile-mark' : `tile-${drum! + 1}-${values[tile]}`,
      tile,
    })),
  ]
}

export interface CounterTilePlacement {
  tile: CounterTile
  drum?: number
  /** The tile base's lower-left corner, with the plate's at the origin. */
  x: number
  y: number
}

/** Every tile lies face up: a row of faces for each drum, then the mark. */
export function counterTileLayout(config: CounterConfig): CounterTilePlacement[] {
  const room = numberRoom(config)
  const across = 2 * (room.pocketX - config.insertClearance) + TILE_SPACING
  const down = 2 * (room.pocketY - config.insertClearance) + TILE_SPACING
  return tileList(config).map(({ tile, drum }) =>
    tile === 'mark' ? { tile, x: 0, y: 0 } : { tile, drum, x: tile * across, y: (COUNTER_DRUMS - drum!) * down },
  )
}

/** Where each piece stands along the axis, left to right: a drum, the pointer, a drum. */
function arrangement(config: CounterConfig) {
  const gap = config.clearance + PREVIEW_GAP + (config.exploded ? EXPLODED_SPREAD * config.drumWidth : 0)
  const thickness = pointerThickness(config)
  const reach = thickness / 2 + gap + config.drumWidth / 2
  return {
    length: 2 * (config.drumWidth + gap) + thickness,
    pieces: [
      { drum: 0, centre: -reach },
      { drum: undefined, centre: 0 },
      { drum: 1, centre: reach },
    ],
  }
}

/** The assembly's extents, which grow to take in an exploded view's spread pieces and lifted tiles. */
export function counterLayout(config: CounterConfig) {
  const { apothem, halfLength, corner, pitch } = faceGeometry(config)
  const lift = config.exploded && config.digits === 'tiles' ? EXPLODED_LIFT : 0
  const raised = raisedBy(config)
  // Raised numbers reach out past a face's middle by their own height, front and back, on the faces that lean that way.
  const half = numberHeight(config) / 2
  const numbersReach =
    raised > 0
      ? Math.max(
          ...Array.from({ length: config.faces }, (_face, k) => {
            const angle = degrees(k * pitch)
            return (apothem + raised) * Math.abs(Math.sin(angle)) + half * Math.abs(Math.cos(angle))
          }),
        )
      : 0
  return {
    width: arrangement(config).length,
    length: 2 * (lift > 0 ? corner + lift : Math.max(halfLength, numbersReach)),
    height: 2 * (apothem + raised + lift),
    minZ: -lift,
  }
}

const mat4 = (x: Vec3, y: Vec3, z: Vec3, t: Vec3 = [0, 0, 0]): Mat4 => [...x, 0, ...y, 0, ...z, 0, ...t, 1] as Mat4
/** Lays a section drawn in the YZ plane, extruded along Z, along X: (y, z, h) becomes (h, y, z). */
const ALONG_X = mat4([0, 1, 0], [0, 0, 1], [1, 0, 0])
/** A positive angle rolls the top of a drum towards the front, which is -Y. */
const rollX = (angle: number): Mat4 => {
  const a = degrees(angle)
  return mat4([1, 0, 0], [0, Math.cos(a), Math.sin(a)], [0, -Math.sin(a), Math.cos(a)])
}
/** A drum or the pointer laid on its end towards -X, or on its end towards +X. */
const DOWN_LEFT = mat4([0, 0, 1], [0, 1, 0], [-1, 0, 0])
const DOWN_RIGHT = mat4([0, 0, -1], [0, 1, 0], [1, 0, 0])

export function buildCounter(wasm: ManifoldToplevel, config: CounterConfig): BuildResult {
  const { CrossSection, Manifold } = wasm

  return withOwner((own) => {
    if (config.faces % 2 !== 0) throw new Error('A drum needs an even number of faces, so it has a flat on top and one underneath')
    if (config.first + config.faces - 1 > MAX_COUNTER_VALUE)
      throw new Error(`Numbers stop at ${MAX_COUNTER_VALUE} — start lower or use fewer faces`)
    if (config.drum !== undefined && !(Number.isInteger(config.drum) && config.drum >= 0 && config.drum < COUNTER_DRUMS))
      throw new Error(`The counter has no drum ${config.drum + 1}`)
    if (config.clearance <= 0) throw new Error('The drums need clearance to turn')
    if (config.click <= 0) throw new Error('The click must be more than 0')
    if (config.size < minimumCounterSize(config) - 1e-6)
      throw new Error('The drums are too small for their numbers and magnets — enlarge them')
    if (config.magnets.thickness > maximumCounterMagnetThickness(config) + 1e-6)
      throw new Error('The magnets are too thick for the drums — widen them or use thinner magnets')
    if (config.insertClearance < 0) throw new Error('Tiles need a clearance of zero or more')
    const height = numberHeight(config)
    if (height < MIN_DIGIT_HEIGHT - 1e-6) throw new Error('The numbers would be too small to read — widen or enlarge the drums')

    const { drumWidth: width, faces } = config
    const { pitch, apothem, corner, halfLength } = faceGeometry(config)
    const room = numberRoom(config)
    const thickness = pointerThickness(config)
    const relief = raisedBy(config)
    const segmentsFor = partSegments(2 * corner, config.segments)
    const alongX = (solid: Manifold) => own(solid.transform(ALONG_X))
    const rectangle = (x: number, y: number) => own(CrossSection.square([2 * x, 2 * y], true))
    const cone = (length: number, low: number, high: number, segments = segmentsFor(2 * Math.max(low, high), 24)) =>
      own(Manifold.cylinder(length, low, high, segments))

    // A drum from x = 0, its inner end, to its width, flats on top and underneath.
    const polygon = own(
      CrossSection.ofPolygons(
        [
          Array.from({ length: faces }, (_corner, i): [number, number] => {
            const angle = Math.PI / 2 + Math.PI / faces + (2 * Math.PI * i) / faces
            return [corner * Math.cos(angle), corner * Math.sin(angle)]
          }),
        ],
        'NonZero',
      ),
    )
    const drumBody = alongX(own(polygon.extrude(width)))

    /** The magnet's pocket into an end at x = 0, towards +X, flush with the end. */
    const pocket = magnetPocket(config)
    const magnetHole = alongX(own(cone(pocket.depth + OVERCUT, pocket.radius, pocket.radius).translate([0, 0, -OVERCUT])))

    // A cone per face standing from x = -OVERCUT towards +X under the middle of the face, the first under the top one.
    const radius = pipRadius(config)
    const bearing = pipBearing(config)
    // Pips and dimples share one segment count, so a seated pip's facets lie on its dimple's.
    const pipSegments = segmentsFor(2 * (radius + OVERCUT), 24)
    const ring = (length: number, base: number, tip: number) => {
      const one = alongX(own(cone(length + OVERCUT, base + OVERCUT, tip, pipSegments).translate([0, bearing, -OVERCUT])))
      return own(Manifold.union(Array.from({ length: faces }, (_pip, k) => own(one.transform(rollX(k * pitch))))))
    }
    /** Each pip stands from just inside its end, so the two fuse without sharing a face. */
    const pips = ring(pipHeight(config), radius, PIP_TIP)
    /** The pips' cone where it meets the neighbour `clearance` off, run on to its apex, so a seated pip bears on it all round. */
    const dimples = ring(radius - config.clearance, radius - config.clearance, 0)
    /** What an end that takes a neighbour's pips has cut into it, from x = 0 towards +X. */
    const socket = own(Manifold.union([dimples, magnetHole]))

    /** The drum right of the pointer, centred on x = 0, its inner end towards -X with its pips; the left one is it mirrored. */
    const drumShape = own(
      own(own(Manifold.union([drumBody, own(pips.mirror([1, 0, 0]))])).subtract(magnetHole)).translate([-width / 2, 0, 0]),
    )

    // The pointer follows the drums' outline above the axis and stands on a base as wide as theirs, as low as their
    // lowest point.
    const base = apothem + relief
    const pointerSection = own(
      CrossSection.union([
        own(polygon.intersect(own(own(CrossSection.square([4 * corner, 2 * corner])).translate([-2 * corner, 0])))),
        own(own(CrossSection.square([2 * halfLength, base])).translate([-halfLength, -base])),
      ]),
    )
    const pointerSockets = own(
      Manifold.union([own(socket.translate([-thickness / 2, 0, 0])), own(own(socket.mirror([1, 0, 0])).translate([thickness / 2, 0, 0]))]),
    )
    const pointerBody = own(own(alongX(own(pointerSection.extrude(thickness))).translate([-thickness / 2, 0, 0])).subtract(pointerSockets))

    // Every number at its outlines' scale, all shrunk alike to the face.
    const scale = numberHeight(config) / DIGIT_OUTLINE_HEIGHT
    const numberSections = faceValues(config).map((value) =>
      own(
        CrossSection.ofPolygons(
          numberRings(value).map((outline) => outline.map(([x, y]): [number, number] => [x * scale, y * scale])),
          'EvenOdd',
        ),
      ),
    )
    /** The pointer's mark: an arrow at each neighbouring drum, or a bar across its top. */
    const markSection =
      config.mark === 'none'
        ? undefined
        : config.mark === 'bar'
          ? rectangle(thickness / 2 - DIGIT_MARGIN, ARROW_WIDTH / 2)
          : own(
              CrossSection.ofPolygons(
                [-1, 1].map((aim) => [
                  [aim * ARROW_GAP, -ARROW_WIDTH / 2],
                  [aim * (ARROW_GAP + ARROW_LENGTH), 0],
                  [aim * ARROW_GAP, ARROW_WIDTH / 2],
                ]),
                'NonZero',
              ),
            )
    /** The pointer's tile pocket runs right through it, so its tile is held between the drums. */
    const markPocketX = thickness / 2 + OVERCUT
    const markTileX = thickness / 2

    /** Drawn on the face plane, from `from` to `to` out of it along +Z, before it is rolled onto its face. */
    const prism = (section: CrossSection, from: number, to: number) => own(own(section.extrude(to - from)).translate([0, 0, from]))
    const shrunk = (section: CrossSection) =>
      config.insertClearance > 0 ? own(own(section.offset(-config.insertClearance, 'Miter', 2)).simplify(1e-3)) : section
    /** A tile prints as two parts, its base in the body's filament and its raised mark in the second, which no layer shares. */
    const tileBase = (x: number) => prism(shrunk(rectangle(x, room.pocketY)), 0, COUNTER_TILE_BASE)
    const tileMark = (section: CrossSection) => prism(section, COUNTER_TILE_BASE, COUNTER_POCKET)
    /** What a face loses, and what it gains in the second colour, for a mark drawn with `section` in a tile pocket `pocketX` wide. */
    const faceMark = (section: CrossSection, pocketX: number): { cut?: Manifold; colour?: Manifold } => {
      const { relief: depth, inlay } = config
      switch (config.digits) {
        case 'tiles':
          return { cut: prism(rectangle(pocketX, room.pocketY), -COUNTER_POCKET, OVERCUT) }
        case 'inlaid':
          return { cut: prism(section, -depth - inlay, OVERCUT), colour: prism(section, -depth - inlay, -depth) }
        case 'engraved':
          return { cut: prism(section, -depth, OVERCUT) }
        case 'raised':
          return { colour: prism(section, 0, depth) }
      }
    }
    /** Every face's solid rolled onto its face of a drum centred at `centre`, `lift` out from it. */
    const onDrum = (centre: number, solid: (face: number) => Manifold | undefined, lift = 0) => {
      const placed = numberSections
        .map((_section, face) => {
          const made = solid(face)
          if (!made) return undefined
          const turn = rollX((config.countDown ? -1 : 1) * face * pitch)
          return own(own(made.translate([centre, 0, apothem + lift])).transform(turn))
        })
        .filter((made) => made !== undefined)
      return placed.length > 0 ? own(Manifold.union(placed)) : undefined
    }
    const onPointer = (solid: Manifold | undefined, lift = 0) => solid && own(solid.translate([0, 0, apothem + lift]))
    const faceMarks = numberSections.map((section) => faceMark(section, room.pocketX))
    const pointerMark = markSection ? faceMark(markSection, markPocketX) : {}

    const without = (body: Manifold, cut: Manifold | undefined) => (cut ? own(body.subtract(cut)) : body)
    /** Drum `index` from the left, centred on x = 0, its numbers cut and their colour. */
    const drum = (index: number) => {
      const placed = index === 1 ? drumShape : own(drumShape.mirror([1, 0, 0]))
      return {
        body: without(
          placed,
          onDrum(0, (face) => faceMarks[face].cut),
        ),
        colour: onDrum(0, (face) => faceMarks[face].colour),
      }
    }
    const pointer = () => ({ body: without(pointerBody, onPointer(pointerMark.cut)), colour: onPointer(pointerMark.colour) })

    /** Each tile, face up, centred on its pocket. */
    const tileOf = (tile: CounterTile) =>
      tile === 'mark'
        ? { base: tileBase(markTileX), mark: tileMark(markSection!) }
        : { base: tileBase(room.pocketX), mark: tileMark(numberSections[tile]) }
    const tilePlate = (only?: CounterTile) => {
      const placed = (only === undefined ? counterTileLayout(config) : [{ tile: only, x: 0, y: 0 }]).map(({ tile, x, y }) => {
        const { base: bottom, mark } = tileOf(tile)
        const { min } = bottom.boundingBox()
        const shift: Vec3 = [x - min[0], y - min[1], 0]
        return { base: own(bottom.translate(shift)), mark: own(mark.translate(shift)) }
      })
      const bases = own(Manifold.union(placed.map(({ base: bottom }) => bottom)))
      const { min, max } = bases.boundingBox()
      const centre: Vec3 = [-(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2, 0]
      return { bases: own(bases.translate(centre)), marks: own(own(Manifold.union(placed.map(({ mark }) => mark))).translate(centre)) }
    }
    /** A part and its colour turned as it prints, centred on the plate and standing on it. */
    const onPlate = (body: Manifold, colour: Manifold | undefined, turn: Mat4) => {
      const turned = own(body.transform(turn))
      const { min, max } = turned.boundingBox()
      const shift: Vec3 = [-(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2, -min[2]]
      return buildResult(own(turned.translate(shift)), colour && own(own(colour.transform(turn)).translate(shift)))
    }

    if (config.part === 'tiles') {
      if (config.digits !== 'tiles') throw new Error('Only press-in tiles print as tiles')
      if (config.tile === 'mark' && !markSection) throw new Error('The pointer has no mark')
      const { bases, marks } = tilePlate(config.tile)
      return buildResult(bases, marks)
    }
    if (config.part === 'pointer') {
      const { body, colour } = pointer()
      return onPlate(body, colour, DOWN_LEFT)
    }
    if (config.part === 'drum') {
      const index = config.drum ?? 0
      const { body, colour } = drum(index)
      return onPlate(body, colour, index === 1 ? DOWN_RIGHT : DOWN_LEFT)
    }

    const lift = config.exploded ? EXPLODED_LIFT : 0
    const bodies: Manifold[] = []
    const colours: Manifold[] = []
    const thirds: Manifold[] = []
    const inPocket = (solid: Manifold) => own(solid.translate([0, 0, -COUNTER_POCKET]))
    for (const { drum: index, centre } of arrangement(config).pieces) {
      const at = (solid: Manifold) => own(solid.translate([centre, 0, 0]))
      if (index === undefined) {
        const { body, colour } = pointer()
        ;(config.pointerFilament === 3 ? thirds : bodies).push(at(body))
        if (colour) colours.push(at(colour))
        if (config.digits === 'tiles' && markSection) {
          bodies.push(at(onPointer(inPocket(tileBase(markTileX)), lift)!))
          colours.push(at(onPointer(inPocket(tileMark(markSection)), lift)!))
        }
        continue
      }
      const { body, colour } = drum(index)
      bodies.push(at(body))
      if (colour) colours.push(at(colour))
      if (config.digits === 'tiles') {
        bodies.push(onDrum(centre, () => inPocket(tileBase(room.pocketX)), lift)!)
        colours.push(onDrum(centre, (face) => inPocket(tileMark(numberSections[face])), lift)!)
      }
    }
    const standing = (solids: Manifold[]) =>
      solids.length > 0 ? own(own(Manifold.union(solids)).translate([0, 0, apothem + relief])) : undefined
    return buildResult(standing(bodies)!, standing(colours), standing(thirds))
  })
}
