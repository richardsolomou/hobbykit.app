import type { CrossSection, Manifold, ManifoldToplevel, Mat4, Vec3 } from 'manifold-3d'
import { buildResult, withOwner, type BuildResult } from './build'
import { COUNTER_DIGITS } from './counterDigits'
import { trimNumber } from './outline'
import { partSegments, previewSegmentsFor } from './quality'
import type { CounterConfig, CounterPart } from './types'

/*
 * A counter is a stack of straight dials and a stand, held together by magnets. Each piece has a cone boss on its
 * right end and a socket to take its neighbour's on its left, a magnet flush in each, and a ring of bumps round the
 * boss that click into dimples round the next piece's socket, so a dial turns against its neighbours from outside.
 * Every piece is built along Z from its socket end at -DIAL_LENGTH / 2 to its boss end at DIAL_LENGTH / 2, and prints
 * socket down, so the bumps and boss point up and the dimples and socket, 45° cones, open onto the plate.
 *
 * Any other number of faces moves every feature radially by `shift`, so a dial grows round its faces and the
 * stand, feet and click keep their size.
 */

const BASE_FACES = 10
const FACE_GROWTH = 10.6
const degrees = (angle: number) => (angle * Math.PI) / 180

/** A dial's length along the axle, and how far it is across its flats from the axis, so `size` measures it. */
const DIAL_LENGTH = 9.5
const DIAL_APOTHEM = 17.47501
const CHAMFER = 0.5
/** The first value's face, round from +X; every other face follows on from it. */
const FIRST_FACE = -108
/** The space between the two digits of a number. */
const DIGIT_GAP = 0.6

/** The stand's feet were drawn round a disc this size, and keep their shape round any other. */
const FOOT_DISC = 17.2
/** One foot, from where it leaves the disc to the tip the counter stands on; an arch between the feet cuts them apart. */
const FOOT: [number, number][] = [
  [10, 14],
  [17.504, 13.281],
  [18.38, 11.771],
]
const FOOT_TIP = FOOT[2][0]
const ARCH_CENTRE = 46.262
const ARCH_RADIUS = 30.257
/** How far a dial stays above the table at any turn. */
const TABLE_CLEARANCE = 0.006
/** How far the stand stands past everything the dials sweep, so it frames them. */
const STAND_MARGIN = 0.5
/** The raised mark over the top row: this far past the stand, this far either side of the middle. */
const MARK_REACH = 1
const MARK_HALF = 5.7

const BOSS = 1.6
/** How much wall the boss keeps round its magnet at its top. */
const BOSS_WALL = 1
/** The ring of bumps, round from the axis, and each bump's radius where it meets the end. */
const DETENT_RING = 11
const BUMP_RADIUS = 1.2
/** Material kept between neighbouring cuts in a piece. */
const WALL = 0.8
/** Real distances: the socket's play round the boss, across and along the axle, and the dimple's round the bump. */
const SOCKET_PLAY = 0.3
const DIMPLE_PLAY = 0.1

/** Cuts start this far outside the face they cut, so no face is left coplanar. */
const OVERCUT = 0.1
/** Preview-only: the gap left between pieces, so each reads as its own body, and the room an exploded view adds. */
const PREVIEW_GAP = 0.1
const EXPLODED_GAP = 2

/** A ten-numbered dial across its flats, which `size` measures; every other size scales the whole counter from it. */
export const DEFAULT_COUNTER_SIZE = 34.95
export const MIN_COUNTER_SIZE = 27
export const MAX_COUNTER_SIZE = 60
export const MAX_COUNTER_DIALS = 4
export const COUNTER_FACES = [6, 20] as const
/** Numbers stop at two digits, which is all a face has room for. */
export const MAX_COUNTER_VALUE = 99
/** What each depth and the click may be set to, as real distances. */
export const COUNTER_RANGES = {
  relief: [0.2, 1],
  inlay: [0.2, 1.6],
  detent: [0.2, 0.8],
} as const

export const counterScale = ({ size }: Pick<CounterConfig, 'size'>): number => size / DEFAULT_COUNTER_SIZE

/**
 * Where the stand may go: after this many dials. Only the stand reaches the table, along its own thickness, so off
 * the middle the counter's weight passes its edge and it tips onto a dial; an odd count has two middles.
 */
export const counterStandPlaces = ({ dials }: Pick<CounterConfig, 'dials'>): number[] => [
  ...new Set([Math.floor(dials / 2), Math.ceil(dials / 2)]),
]

/** The thickest magnet a piece holds, in its boss and over its socket, with a wall between them. */
export const maximumCounterMagnetThickness = (config: Pick<CounterConfig, 'size' | 'magnets'>): number => {
  const pockets = (DIAL_LENGTH - WALL) * counterScale(config) - SOCKET_PLAY
  return Math.floor((pockets / 2 - config.magnets.depthClearance) * 10 + 1e-6) / 10
}

/** The shape of the dials for a number of faces, at the default size. */
function faceGeometry(faces: number) {
  const pitch = 360 / faces
  const shift = FACE_GROWTH * (faces / BASE_FACES - 1)
  return {
    pitch,
    shift,
    /** From the axis to a dial's corners. */
    corner: (DIAL_APOTHEM + shift) / Math.cos(degrees(pitch / 2)),
    /** A face's width, against a ten-faced dial's. */
    widthRatio: ((DIAL_APOTHEM + shift) * Math.tan(degrees(pitch / 2))) / (DIAL_APOTHEM * Math.tan(degrees(18))),
  }
}

/** Each face's number, from the first value's face round, backwards when counting down. */
function faceValues({ faces, first, countDown }: Pick<CounterConfig, 'faces' | 'first' | 'countDown'>) {
  const { pitch } = faceGeometry(faces)
  return Array.from({ length: faces }, (_face, i) => ({ value: first + i, angle: FIRST_FACE + (countDown ? -1 : 1) * i * pitch }))
}

const extent = (rings: readonly (readonly (readonly [number, number])[])[], axis: 0 | 1) => {
  const values = rings.flat().map((point) => point[axis])
  return [Math.min(...values), Math.max(...values)] as const
}
/** The room a number has on a ten-faced dial's face: across it, which is a digit's height, and along it. */
const NUMBER_ACROSS = 9.4
const NUMBER_ALONG = 7.5

/** A number's outline from the digits, side by side along the face and centred on its middle. */
function numberRings(value: number): [number, number][][] {
  const glyphs = String(value)
    .split('')
    .map((digit) => COUNTER_DIGITS[Number(digit)])
  if (glyphs.length === 1) return glyphs[0].map((ring) => ring.map(([u, v]): [number, number] => [u, v]))
  const widths = glyphs.map((rings) => extent(rings, 1))
  let cursor = -(widths.reduce((total, [low, high]) => total + high - low, 0) + DIGIT_GAP * (glyphs.length - 1)) / 2
  return glyphs.flatMap((rings, i) => {
    const offset = cursor - widths[i][0]
    cursor += widths[i][1] - widths[i][0] + DIGIT_GAP
    return rings.map((ring) => ring.map(([u, v]): [number, number] => [u, v + offset]))
  })
}

/** Every face's number, all shrunk alike until the widest fits the room a face has. */
function dialNumbers(config: Pick<CounterConfig, 'faces' | 'first' | 'countDown'>) {
  const numbers = faceValues(config).map(({ value, angle }) => ({ angle, rings: numberRings(value) }))
  const across = Math.max(...numbers.map(({ rings }) => extent(rings, 0)[1] - extent(rings, 0)[0]))
  const along = Math.max(...numbers.map(({ rings }) => extent(rings, 1)[1] - extent(rings, 1)[0]))
  const scale = Math.min(1, NUMBER_ALONG / along, (NUMBER_ACROSS * faceGeometry(config.faces).widthRatio) / across)
  return numbers.map(({ angle, rings }) => ({
    angle,
    rings: rings.map((ring) => ring.map(([u, v]): [number, number] => [u * scale, v * scale])),
  }))
}

/** The face at `angle`: across it, along the axle, out of it, and the middle of its number. */
function faceFrame(angle: number, shift: number) {
  const face = degrees(angle)
  const middle = DIAL_APOTHEM + shift
  return {
    across: [-Math.sin(face), Math.cos(face), 0] as Vec3,
    along: [0, 0, 1] as Vec3,
    normal: [Math.cos(face), Math.sin(face), 0] as Vec3,
    origin: [middle * Math.cos(face), middle * Math.sin(face), 0] as Vec3,
  }
}

type ReachConfig = Pick<CounterConfig, 'faces' | 'first' | 'countDown' | 'digits' | 'relief' | 'size'>
/** How much a dial turns from its own frame as assembled, so its first value is on top. */
const DIAL_TURN = 180 - FIRST_FACE

/** How far a dial reaches from the axle, turned as assembled: across the counter and up, and at any turn, by its corners or the tops of raised digits. */
function dialReach(config: ReachConfig) {
  const geometry = faceGeometry(config.faces)
  const points: [number, number][] = Array.from({ length: config.faces }, (_corner, i) => {
    const angle = degrees(FIRST_FACE + geometry.pitch / 2 + i * geometry.pitch)
    return [geometry.corner * Math.cos(angle), geometry.corner * Math.sin(angle)]
  })
  if (config.digits === 'raised') {
    const height = config.relief / counterScale(config)
    for (const { angle, rings } of dialNumbers(config)) {
      const { across, normal, origin } = faceFrame(angle, geometry.shift)
      for (const [u] of rings.flat()) {
        points.push([0, 1].map((axis) => origin[axis] + u * across[axis] + height * normal[axis]) as [number, number])
      }
    }
  }
  const turn = degrees(DIAL_TURN)
  const turned = points.map(([x, y]) => [x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn)])
  return {
    across: Math.max(...turned.map(([, y]) => Math.abs(y))),
    up: Math.max(...turned.map(([x]) => -x)),
    /** What passes over the table as a dial turns against the stand. */
    sweep: Math.max(...points.map(([x, y]) => Math.hypot(x, y))),
  }
}

/** Where the counter stands: the feet's tips, far enough out that no dial reaches the table at any turn. */
const footTip = (config: ReachConfig) => Math.max(FOOT_TIP + faceGeometry(config.faces).shift, dialReach(config).sweep + TABLE_CLEARANCE)
/** The stand's disc, round everything the dials reach as they turn. */
const standRadius = (config: ReachConfig) => dialReach(config).sweep + STAND_MARGIN

/**
 * The pieces from left to right, the stand among the dials, each with its left end along the axle, and the whole
 * length from the first piece's socket end to the last piece's boss. Exploded, each boss stands clear of the next
 * socket with room either side to see it and its bumps.
 */
function arrangement({ dials, stand, exploded }: Pick<CounterConfig, 'dials' | 'stand' | 'exploded'>) {
  const gap = PREVIEW_GAP + (exploded ? BOSS + 2 * EXPLODED_GAP : 0)
  const length = (dials + 1) * DIAL_LENGTH + dials * gap + BOSS
  const pieces = Array.from({ length: dials + 1 }, (_piece, i) => ({
    dial: i === stand ? undefined : i < stand ? i : i - 1,
    left: -length / 2 + i * (DIAL_LENGTH + gap),
  }))
  return { length, pieces }
}

/** Across the counter's widest part, which sets its curve segments. */
export const counterExportSize = (config: Pick<CounterConfig, 'size' | 'faces'>): number =>
  2 * faceGeometry(config.faces).corner * counterScale(config)

export function counterParts(config: Pick<CounterConfig, 'dials' | 'standFilament'>): {
  part: CounterPart
  name: string
  dial?: number
  filament?: 3
}[] {
  return [
    { part: 'stand', name: 'stand', ...(config.standFilament === 3 ? { filament: 3 as const } : {}) },
    ...Array.from({ length: config.dials }, (_dial, i) => ({
      part: 'dial' as const,
      name: config.dials === 1 ? 'dial' : `dial-${i + 1}`,
      dial: i,
    })),
  ]
}

export function defaultCounterConfig(): CounterConfig {
  return {
    kind: 'counter',
    size: DEFAULT_COUNTER_SIZE,
    dials: 2,
    faces: 10,
    first: 0,
    countDown: false,
    digits: 'inlaid',
    relief: 0.4,
    inlay: 0.8,
    mark: 'bar',
    standFilament: 1,
    stand: 1,
    detent: 0.5,
    magnets: { diameter: 5, thickness: 2, clearance: 0.2, depthClearance: 0.1 },
    segments: previewSegmentsFor(2 * faceGeometry(10).corner),
  }
}

/** What the dials count, as a reader would write it: 00–99 for ten numbers from 0, or each dial's own run of numbers. */
export function counterRange(config: Pick<CounterConfig, 'dials' | 'faces' | 'first' | 'countDown'>, dash = '–'): string {
  if (config.faces === 10 && config.first === 0) return `${'0'.repeat(config.dials)}${dash}${'9'.repeat(config.dials)}`
  const last = config.first + config.faces - 1
  return `${config.dials > 1 ? `${config.dials}×` : ''}${config.first}${dash}${last}`
}

export function counterName(config: Pick<CounterConfig, 'size' | 'dials' | 'faces' | 'first' | 'countDown'>): string {
  const original = config.dials === 2 && config.faces === 10 && config.first === 0
  return `counter-${original ? '' : `${counterRange(config, '-').replace('×', 'x')}-`}${trimNumber(config.size)}mm`
}

/** The assembly's extents, axle along X, standing on the stand at Z = 0. */
export function counterLayout(
  config: Pick<CounterConfig, 'size' | 'exploded' | 'dials' | 'stand' | 'mark' | 'faces' | 'first' | 'countDown' | 'digits' | 'relief'>,
) {
  const scale = counterScale(config)
  const reach = dialReach(config)
  const disc = standRadius(config)
  return {
    width: scale * arrangement(config).length,
    length: scale * 2 * Math.max(reach.across, disc),
    height: scale * (footTip(config) + Math.max(config.mark === 'none' ? 0 : disc + MARK_REACH, disc, reach.up)),
    minZ: 0,
  }
}

const mat4 = (x: Vec3, y: Vec3, z: Vec3, t: Vec3 = [0, 0, 0]): Mat4 => [...x, 0, ...y, 0, ...z, 0, ...t, 1] as Mat4
/** From a part's own frame to the assembly's: its Z along the axle, and its -X up, standing on feet whose tips are `tip` from the axle. */
const alongAxle = (offset: number, tip: number): Mat4 => mat4([0, 0, -1], [0, 1, 0], [1, 0, 0], [offset, 0, tip])

/**
 * Built at the default size and then scaled, so every fit and depth, which are real distances, is first shrunk by
 * the scale the model then gains.
 */
export function buildCounter(wasm: ManifoldToplevel, config: CounterConfig): BuildResult {
  const { CrossSection, Manifold } = wasm
  const scale = counterScale(config)
  const [relief, inlay, detent, diameter, thickness, magnetClearance, depthClearance, socketPlay, dimplePlay] = [
    config.relief,
    config.inlay,
    config.detent,
    config.magnets.diameter,
    config.magnets.thickness,
    config.magnets.clearance,
    config.magnets.depthClearance,
    SOCKET_PLAY,
    DIMPLE_PLAY,
  ].map((distance) => distance / scale)
  const { pitch, shift, corner } = faceGeometry(config.faces)
  const tip = footTip(config)
  const numbers = dialNumbers(config)
  const [socketEnd, bossEnd] = [-DIAL_LENGTH / 2, DIAL_LENGTH / 2]

  const pocketRadius = (diameter + magnetClearance) / 2
  const pocketDepth = thickness + depthClearance
  const bossTop = pocketRadius + BOSS_WALL
  const bossFoot = bossTop + BOSS
  const socketDepth = BOSS + socketPlay
  const socketMouth = bossFoot + socketPlay
  /** Each bump is a cap of this sphere. */
  const sphere = (BUMP_RADIUS ** 2 + detent ** 2) / (2 * detent)
  // Each dimple's 45° cone clears the cap by the play where the cap is steepest: its 45° point, or its rim when that
  // point lies below the end.
  const dimpleDepth =
    detent - sphere + sphere * Math.SQRT1_2 >= 0
      ? detent - sphere + (sphere + dimplePlay) * Math.SQRT2
      : BUMP_RADIUS + dimplePlay * Math.SQRT2
  const detentRing = Math.max(DETENT_RING + shift, socketMouth + dimpleDepth + WALL)
  const apothem = DIAL_APOTHEM + shift
  const digitDepth = config.digits === 'raised' ? 0 : relief + (config.digits === 'inlaid' ? inlay : 0)
  /** How far above the socket end the digits begin. */
  const digitsStart = Math.min(...numbers.flatMap(({ rings }) => rings.flat().map(([, v]) => v))) - socketEnd

  return withOwner((own) => {
    if (config.size < MIN_COUNTER_SIZE - 1e-6) throw new Error('The dials are too small — enlarge them')
    if (config.dial !== undefined && !(Number.isInteger(config.dial) && config.dial >= 0 && config.dial < config.dials))
      throw new Error(`The counter has no dial ${config.dial + 1}`)
    if (!counterStandPlaces(config).includes(config.stand))
      throw new Error('The stand must stand in the middle of the dials, or the counter tips over')
    if (config.first + config.faces - 1 > MAX_COUNTER_VALUE)
      throw new Error(`Numbers stop at ${MAX_COUNTER_VALUE} — start lower or use fewer faces`)
    if (DIAL_LENGTH - socketPlay - 2 * pocketDepth < WALL)
      throw new Error('The magnets are too thick for the dials — use thinner magnets or a larger counter')
    // Each dimple narrows as it rises, so it has to clear the end's flat at the end and the digits where they begin.
    if (
      detentRing + dimpleDepth + WALL > apothem - CHAMFER ||
      detentRing + Math.max(0, dimpleDepth - digitsStart) + WALL > apothem - digitDepth
    )
      throw new Error('The magnets are too wide for the dials — use smaller magnets or a larger counter')

    const segmentsFor = partSegments(2 * corner, config.segments)
    const circle = (radius: number, [x, y]: [number, number] = [0, 0]) =>
      own(own(CrossSection.circle(radius, segmentsFor(2 * radius, 24))).translate([x, y]))
    const polar = (radius: number, angle: number): [number, number] => [
      radius * Math.cos(degrees(angle)),
      radius * Math.sin(degrees(angle)),
    ]
    const prism = (section: CrossSection, from: number, to: number) => own(own(section.extrude(to - from)).translate([0, 0, from]))
    const cone = (from: number, to: number, low: number, high: number) =>
      own(own(Manifold.cylinder(to - from, low, high, segmentsFor(2 * Math.max(low, high), 24))).translate([0, 0, from]))
    const coloured = config.digits !== 'engraved'

    const bump = own(
      own(own(Manifold.sphere(sphere, segmentsFor(2 * sphere, 24))).translate([0, 0, detent - sphere])).trimByPlane([0, 0, 1], -OVERCUT),
    )
    const dimple = cone(-OVERCUT, dimpleDepth, dimpleDepth + OVERCUT, 0)
    const around = (solid: Manifold, angles: number[], z: number) =>
      angles.map((angle) => own(solid.translate([...polar(detentRing, angle), z])))
    /** A piece's body with its boss and bumps above its boss end and its socket, pockets and dimples, the bumps at `angles`. */
    const coupled = (body: Manifold, angles: number[]) => {
      const adds = [cone(bossEnd - OVERCUT, bossEnd + BOSS, bossFoot + OVERCUT, bossTop), ...around(bump, angles, bossEnd)]
      const cuts = [
        cone(bossEnd + BOSS - pocketDepth, bossEnd + BOSS + OVERCUT, pocketRadius, pocketRadius),
        cone(socketEnd - OVERCUT, socketEnd + socketDepth, socketMouth + OVERCUT, bossTop),
        cone(socketEnd + socketDepth - OVERCUT, socketEnd + socketDepth + pocketDepth, pocketRadius, pocketRadius),
        ...around(dimple, angles, socketEnd),
      ]
      return own(own(Manifold.union([body, ...adds])).subtract(own(Manifold.union(cuts))))
    }
    const faceAngles = (from: number) => Array.from({ length: config.faces }, (_face, i) => from + i * pitch)

    /** Every number on its face, as a solid from `from` to `to` along the face's normal. */
    const engraved = (from: number, to: number) =>
      own(
        Manifold.union(
          numbers.map(({ angle, rings }) => {
            const { across, along, normal, origin } = faceFrame(angle, shift)
            const section = own(CrossSection.ofPolygons(rings, 'EvenOdd'))
            return own(prism(section, from, to).transform(mat4(across, along, normal, origin)))
          }),
        ),
      )
    /** A straight dial, chamfered at both ends, with a bump in the middle of each face so a number rests under the mark. */
    const dial = () => {
      const ring = ([z, flat]: [number, number]): Vec3[] =>
        faceAngles(FIRST_FACE + pitch / 2).map((angle) => [...polar(flat / Math.cos(degrees(pitch / 2)), angle), z])
      const rings: [number, number][] = [
        [socketEnd, apothem - CHAMFER],
        [socketEnd + CHAMFER, apothem],
        [bossEnd - CHAMFER, apothem],
        [bossEnd, apothem - CHAMFER],
      ]
      const body = coupled(own(Manifold.hull(rings.flatMap(ring))), faceAngles(FIRST_FACE))
      // Inlaid numbers are engraved and filled below by the second filament; engraved ones are left for paint; raised
      // ones stand on the faces in the second filament.
      if (config.digits === 'raised') return { body, colour: engraved(0, relief) }
      if (config.digits === 'engraved') return { body: own(body.subtract(engraved(-relief, OVERCUT))), colour: undefined }
      return { body: own(body.subtract(engraved(-relief - inlay, OVERCUT))), colour: engraved(-relief - inlay, -relief) }
    }

    /**
     * The stand: a disc just past everything the dials sweep, with feet, one dial long and cut flat where the feet meet
     * the table, with a bump under its mark so every dial rests with a number on top.
     */
    const stand = () => {
      const discRadius = standRadius(config)
      // The feet keep their shape round a larger or smaller disc, and step further out to keep the dials off the table.
      const footDisc = FOOT_DISC + shift
      const footScale = Math.sqrt(footDisc ** 2 - (FOOT[0][0] + shift) ** 2) / Math.sqrt(FOOT_DISC ** 2 - FOOT[0][0] ** 2)
      const footOut = tip - (FOOT_TIP + shift)
      const foot = FOOT.map(([x, y], i): [number, number] => [x + shift + (i > 0 ? footOut : 0), y * footScale])
      const archRadius =
        (ARCH_RADIUS * Math.hypot(ARCH_CENTRE - FOOT_TIP, FOOT[2][1] * footScale)) / Math.hypot(ARCH_CENTRE - FOOT_TIP, FOOT[2][1])
      const feet = own(
        own(CrossSection.ofPolygons([[...foot, ...foot.map(([x, y]): [number, number] => [x, -y]).toReversed()]], 'NonZero')).subtract(
          circle(archRadius, [ARCH_CENTRE + shift + footOut, 0]),
        ),
      )
      const table = own(own(CrossSection.square([2 * discRadius + tip, 2 * discRadius])).translate([-2 * discRadius, -discRadius]))
      const outline = own(own(CrossSection.union([circle(discRadius), feet])).intersect(table))
      const body = coupled(prism(outline, socketEnd, bossEnd), faceAngles(180))
      const mark = markAround(discRadius)
      if (!mark) return { body, colour: undefined }
      const solid = prism(mark, socketEnd, bossEnd)
      return coloured ? { body, colour: solid } : { body: own(Manifold.union([body, solid])), colour: undefined }
    }
    /** The mark over the top row, standing past a disc of `discRadius`. */
    const markAround = (discRadius: number) => {
      if (config.mark === 'none') return undefined
      const markRadius = discRadius + MARK_REACH
      const markHalf = MARK_HALF * faceGeometry(config.faces).widthRatio
      const disc = circle(discRadius)
      if (config.mark === 'pointer') {
        const base = Math.sqrt(discRadius ** 2 - markHalf ** 2) - 0.5
        const pointer = own(
          CrossSection.ofPolygons(
            [
              [
                [-markRadius, 0],
                [-base, -markHalf],
                [-base, markHalf],
              ],
            ],
            'NonZero',
          ),
        )
        return own(pointer.subtract(disc))
      }
      const band = own(own(CrossSection.square([markRadius + 1, 2 * markHalf])).translate([-markRadius - 1, -markHalf]))
      // An even number of segments puts a vertex on top, so the mark reaches exactly its radius.
      const segments = segmentsFor(2 * markRadius, 24)
      const top = own(CrossSection.circle(markRadius, segments + (segments % 2)))
      return own(own(band.intersect(top)).subtract(disc))
    }

    const scaled = (solid: Manifold) => (scale === 1 ? solid : own(solid.scale(scale)))
    if (config.part) {
      const { body, colour } = config.part === 'stand' ? stand() : dial()
      // Lay the part on the plate, centred, as it prints.
      const { min, max } = body.boundingBox()
      const shiftTo: Vec3 = [-(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2, -min[2]]
      return buildResult(scaled(own(body.translate(shiftTo))), colour && scaled(own(colour.translate(shiftTo))))
    }

    const { pieces } = arrangement({ ...config, exploded: config.exploded ?? false })
    const bodies: Manifold[] = []
    const colours: Manifold[] = []
    const thirds: Manifold[] = []
    const built = { stand: stand(), dial: dial() }
    for (const { dial: index, left } of pieces) {
      const isStand = index === undefined
      const { body, colour } = isStand ? built.stand : built.dial
      const at = alongAxle(left + DIAL_LENGTH / 2, tip)
      const placed = (solid: Manifold) => own((isStand ? solid : own(solid.rotate([0, 0, DIAL_TURN]))).transform(at))
      ;(isStand && config.standFilament === 3 ? thirds : bodies).push(placed(body))
      if (colour) colours.push(placed(colour))
    }
    return buildResult(
      scaled(own(Manifold.union(bodies))),
      colours.length > 0 ? scaled(own(Manifold.union(colours))) : undefined,
      thirds.length > 0 ? scaled(own(Manifold.union(thirds))) : undefined,
    )
  })
}
