/** Footprints that cover the tabletop range; all are convex, which the body loft relies on. */
export type ShapeKind = 'round' | 'oval' | 'pill' | 'rect' | 'polygon'

/** Edge treatment applied where the wall meets the table-contact bottom. */
export type EdgeProfile = 'taper' | 'straight' | 'bevel' | 'round'

export type MagnetLayout = 'balanced' | 'five-cross'
export type MagnetPatternVersion = 1 | 2

interface MagnetSpec {
  /** 0 disables pockets. 1 sits at the centre, more spread over the footprint. */
  count: number
  /** Balanced follows the selected count; five-cross provides a centre and four outer pockets. */
  layout: MagnetLayout
  /** Version 1 preserves legacy balanced recommendations; version 2 makes balanced recommendations magnet-aware. */
  patternVersion: MagnetPatternVersion
  /** Upper bound for counts chosen automatically from the footprint. */
  maxCount: number
  diameter: number
  /** Added to the diameter so a nominal magnet actually drops in. */
  clearance: number
  /** Added to the pocket depth for adhesive and Z-axis tolerance. */
  depthClearance: number
  /** Wall left around each pocket, forming the boss that carries it. */
  bossWall: number
  /** Nominal magnet thickness, before depth clearance is added to the pocket. */
  thickness: number
}

interface RibSpec {
  count: number
  thickness: number
  /** Height above the well floor. */
  height: number
}

/** Raised letters stand proud of the surface around them; engraved ones are cut into it. */
export type LabelStyle = 'raised' | 'engraved'

interface LabelSpec {
  enabled: boolean
  /**
   * Raised on a well's floor, or in a recess level with a solid base's face; engraved into either. A hollow relief
   * base always engraves, because raised letters would hang from its well ceiling.
   */
  style: LabelStyle
  /** Defaults to the measured size, so a 28.5mm base reads "28.5". */
  text?: string
  /** Cap height in mm. */
  height: number
  /** How far the letters stand proud or are cut in. */
  emboss: number
}

export type TexturePattern =
  | 'none'
  | 'flagstone'
  | 'cobblestone'
  | 'hex'
  | 'tile'
  | 'plank'
  | 'plate'
  | 'brick'
  | 'herringbone'
  | 'diamond'
  | 'rock'
  | 'earth'
  | 'rubble'
  | 'sand'
  | 'cracked'
  | 'snow'
  | 'roots'

/**
 * A pattern on the face the model stands on. Joint patterns are cut into it as it
 * lies on the build plate; relief patterns rise from it, and the base prints face up.
 */
export interface TextureSpec {
  pattern: TexturePattern
  /** Stone or tile size, plank width or plate depth in mm, constant across footprints so a batch matches. */
  scale: number
  /** How far each joint cuts into the face, or how high the relief rises from it. */
  depth: number
  /** Which of the pattern's random layouts to draw, so a base can be rerolled and still exported the same. */
  seed: number
  /** How far a pattern strays from its tidiest form, from 0 to 100. */
  irregularity: number
}

export interface BaseConfig {
  shape: ShapeKind
  /** X extent. The diameter for round, the across-corners size for polygons. */
  width: number
  /** Y extent. Ignored by round and polygon, which are driven by width alone. */
  length: number
  /** Corner rounding for rect. */
  cornerRadius: number
  /** Side count for polygon: 3 is a triangle, 6 a hex. */
  sides: number
  /** Degrees a polygon turns anticlockwise from a corner on +x. */
  rotation: number
  height: number
  profile: EdgeProfile
  /** Bevel/taper/round size, measured inwards from the top face. */
  profileSize: number
  wallThickness: number
  /** Fills the well, leaving only the magnet pockets; relief bases are always solid. */
  solid: boolean
  /** Material between the well floor and the table. */
  floorThickness: number
  magnets: MagnetSpec
  ribs: RibSpec
  label: LabelSpec
  texture: TextureSpec
  /** Segments per full circle, so curves stay smooth at print scale. */
  segments: number
  /** Size-driven settings someone set by hand; every other one follows the footprint. */
  pinned: BasePinned[]
}

/** The settings whose default depends on the footprint. */
export type BasePinned = 'height' | 'floorThickness' | 'cornerRadius' | 'labelHeight' | 'ribs'

export interface BaseStats {
  triangles: number
  /** mm³ */
  volume: number
  /** Grams at 1.24 g/cm³ (PLA). */
  grams: number
}

export interface HolderConfig {
  kind: 'holder'
  groups: HolderGroup[]
  maxColumns: number
  maxRows: number
  splitGroups: boolean
  engraving: {
    enabled: boolean
    placement: 'slots' | 'module'
  }
  /** Edge-to-edge distance between slot recesses. */
  spacing: number
  /** Minimum distance from a slot recess to the holder edge. */
  edgeSpacing: number
  /** Added to the diameter so bases lift out without binding. */
  slotClearance: number
  slotDepth: number
  height: number
  magnets: {
    enabled: boolean
    layout: MagnetLayout
    patternVersion: MagnetPatternVersion
    maxCount: number
    diameter: number
    clearance: number
    depthClearance: number
    thickness: number
  }
  magnetCounts: Record<string, number>
  baseWallThickness: number
  magnetBossWall: number
  segments: number
  /** Export-only: build this module of the plan on its own instead of the whole holder. */
  module?: number
}

export interface HolderGroup {
  id: string
  quantity: number
  shape: ShapeKind
  width: number
  length: number
  cornerRadius: number
  sides: number
}

export type PaintingHandleShape = 'round' | 'oval' | 'flared' | 'pistol'

export interface PaintingHandleSettings {
  shape: PaintingHandleShape
  length: number
  width: number
  angle: number
  roundedEnd: boolean
  ribs: boolean
}

export interface PaintingTrayConfig {
  kind: 'painting-tray'
  columns: number
  rows: number
  /** Centre-to-centre distance between magnet pockets. */
  spacing: number
  /** Distance from an outer magnet centre to the tray edge. */
  edgeMargin: number
  height: number
  magnets: HolderConfig['magnets']
  handle: PaintingHandleSettings
  segments: number
  /** Export-only: omit the detachable handle from the assembled preview mesh. */
  assembly?: boolean
  /** Preview-only: hang the grip below the tray instead of against it. */
  exploded?: boolean
}

export interface PaintRackItem {
  id: string
  /** A corner turns the rack a quarter round an inside corner, with the back rows against both walls. */
  kind: 'module' | 'corner'
  /** Ignored by a corner, whose size follows the rows. */
  columns: number
}

export interface PaintRackConfig {
  kind: 'paint-rack'
  /**
   * Pieces left to right as seen from the front. A rack grows from either end over time, so a piece never changes
   * when another is added beside it.
   */
  items: PaintRackItem[]
  /** Rows of every piece; corners join runs of the same depth. */
  rows: number
  /** Wings that add bottle cells at the rack's open ends, so each side steps back with the rows. */
  leftEnd: boolean
  rightEnd: boolean
  /** Centre-to-centre distance across a row, which is also each cell's flat-to-flat size. */
  pitch: number
  /** Height gained by each row behind the front one. */
  rise: number
  /** Height of the front row's deck, below its pot pocket. */
  frontHeight: number
  /** Bore through each cell's deck that locates a dropper bottle; wider pots stand on the deck. */
  seatDiameter: number
  /** Depth of the bore, down to where its ledge meets the bore wall. */
  seatDepth: number
  /** Hole through the ledge, smaller than any bottle so it can push one out. */
  holeDiameter: number
  /** Round pocket above each deck that holds a wide pot. Zero leaves a flat deck that pots stand on. */
  pocketDiameter: number
  pocketDepth: number
  wall: number
  /**
   * Holes in a corner's leftover cells. Each is a tube standing on the table, so it must clear the widest part of a
   * handle that goes in, such as the triangular grip on Army Painter brushes.
   */
  brushDiameter: number
  segments: number
  /** Export-only: build this piece of the loadout on its own instead of the whole assembly. */
  piece?: number
}

export interface PaintingHandleConfig {
  kind: 'painting-handle'
  handle: PaintingHandleSettings
  segments: number
}

export interface FlightStemConfig {
  kind: 'stem'
  /** Height of the tapered body, excluding the miniature connection. */
  bodyHeight: number
  bodyDiameter: number
  connection: 'peg' | 'ball'
  modelPegDiameter: number
  modelPegLength: number
  ballDiameter: number
  segments: number
}

export interface TokenImage {
  /** The uploaded file's name, used for the export name when the token has no text. */
  name: string
  width: number
  height: number
  /** Base64, one byte per pixel from the top row down, composited over white. */
  luminance: string
}

/** Hexes sit with a flat edge at the top and bottom, which gives text the widest band through the middle. */
export type TokenShape = 'round' | 'square' | 'hex'

export interface TokenConfig {
  kind: 'token'
  shape: TokenShape
  /** Measured across the flats: the diameter of a round, the side of a square, flat to flat on a hex. */
  size: number
  /** Corner rounding for square. */
  cornerRadius: number
  /** Disc thickness, excluding the raised artwork. */
  thickness: number
  /** Treatment on the top edge; the table face stays full size. */
  profile: EdgeProfile
  profileSize: number
  text: string
  /** Requested cap height, shrunk to fit the flat top face. */
  textHeight: number
  image: TokenImage | null
  /** Luminance, from 0 to 1, below which pixels form the image silhouette. */
  threshold: number
  /** Use the light parts of the image instead of the dark ones. */
  invert: boolean
  /** Positive raises the artwork; negative engraves it into the body. */
  emboss: number
  segments: number
}

/** Each part of a counter, laid flat for printing on its own: a drum, the pointer, or the tiles. */
export type CounterPart = 'drum' | 'pointer' | 'tiles'
/**
 * Raised in the second filament on tiles that press into the faces, engraved and filled with the second filament as
 * it prints, engraved for paint, or raised on the faces in the second filament.
 */
export type CounterDigits = 'tiles' | 'inlaid' | 'engraved' | 'raised'
/** What marks the counting row on the pointer's top: an arrow at each neighbouring drum, a bar, or nothing. */
export type CounterMark = 'arrows' | 'bar' | 'none'
/** One press-in tile: a face's, by its index round a drum, or the pointer's mark. */
export type CounterTile = number | 'mark'

/** Two drums either side of a pointer, pulled onto it by magnets, that click from count to count. */
export interface CounterConfig {
  kind: 'counter'
  /** Across a ten-faced drum's flats; drums with more faces grow round them. */
  size: number
  /** Length of each drum along the axis. */
  drumWidth: number
  /** Faces round each drum, one number to a face; always even, so a drum has a flat on top and one underneath. */
  faces: number
  /** The number on the first face; the rest follow on from it. */
  first: number
  /** Numbers run backwards, so rolling a drum forwards counts down. */
  countDown: boolean
  digits: CounterDigits
  /** How deep the digits are engraved, or how far raised ones stand. */
  relief: number
  /** How far the second filament fills under inlaid digits. */
  inlay: number
  /** Gap left all round each tile inside its pocket. */
  insertClearance: number
  mark: CounterMark
  /** The pointer prints in the body's filament or a third of its own. */
  pointerFilament: 1 | 3
  /** The gap between a drum and the pointer while the pips sit in their dimples. */
  clearance: number
  /** How far a drum lifts off the pointer against the magnets as its pips ride out of their dimples. */
  click: number
  /** The magnets on the axis in each drum's inner end and each side of the pointer: the workspace's shared size. */
  magnets: Pick<BaseConfig['magnets'], 'diameter' | 'thickness' | 'clearance' | 'depthClearance'>
  segments: number
  /** Export-only: build one part flat on the plate instead of the assembly. */
  part?: CounterPart
  /** Export-only, with the drum part: the left drum, 0, or the right, 1. */
  drum?: number
  /** Export-only, with the tiles part: build just this tile, which the 3MF makes an object of its own. */
  tile?: CounterTile
  /** Preview-only: spread the drums from the pointer and lift each tile out of its pocket. */
  exploded?: boolean
}

interface BasePartConfig extends BaseConfig {
  kind?: 'base'
}

export type PartConfig =
  | BasePartConfig
  | HolderConfig
  | PaintingTrayConfig
  | PaintRackConfig
  | FlightStemConfig
  | TokenConfig
  | CounterConfig
export type BuildConfig = PartConfig | PaintingHandleConfig
