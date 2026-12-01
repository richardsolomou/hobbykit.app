import { Dimension, PictureChoice, Section, ToggleSetting } from '@/components/controls'
import { COUNTER_DIGIT_PICTURES, COUNTER_MARK_PICTURES, counterSizePicture, filamentPicture } from '@/components/pictures'
import { FieldDescription } from '@/components/ui/field'
import {
  COUNTER_FACES,
  COUNTER_RANGES,
  counterRange,
  DEFAULT_COUNTER_SIZE,
  defaultCounterConfig,
  MAX_COUNTER_DRUM_WIDTH,
  MAX_COUNTER_SIZE,
  MAX_COUNTER_VALUE,
  maximumCounterMagnetThickness,
  minimumCounterDrumWidth,
  minimumCounterSize,
} from '@/core/geometry/counter'
import type { FilamentColours } from '@/core/geometry/filaments'
import type { CounterConfig } from '@/core/geometry/types'
import { MagnetClearanceField, MagnetSizeFields, Panel, type ResetAction, type SharedMagnetChanges } from './shared'

const COUNTER_DEFAULTS = defaultCounterConfig()
const SIZES = [
  { value: 28, label: 'Small' },
  { value: DEFAULT_COUNTER_SIZE, label: 'Standard' },
  { value: 42, label: 'Large' },
  { value: 50, label: 'Extra large' },
].map((size) => ({ ...size, picture: counterSizePicture(size.value, 50) }))
const DIGIT_STYLES = [
  { value: 'inlaid' as const, label: 'Inlaid' },
  { value: 'tiles' as const, label: 'Press-in tiles' },
  { value: 'engraved' as const, label: 'Engraved for paint' },
  { value: 'raised' as const, label: 'Raised' },
]
const DIGIT_NOTES: Record<CounterConfig['digits'], string> = {
  inlaid: 'Printed in place: engraved into the drums and filled with the second filament as they print.',
  tiles: 'Each number is raised in the second filament on a tile you press into its face, so the drums print in one filament.',
  engraved: 'One filament, engraved ready to paint.',
  raised: 'Printed in place, standing on the faces in the second filament.',
}
const MARKS = [
  { value: 'arrows' as const, label: 'Arrows' },
  { value: 'bar' as const, label: 'Bar' },
  { value: 'none' as const, label: 'None' },
]

interface Props {
  resets: ResetAction[]
  counter: CounterConfig
  setCounter: (counter: CounterConfig) => void
  filaments: FilamentColours
  setSharedMagnets: (changes: SharedMagnetChanges) => void
  maxSharedMagnetThickness: number
}

export function CounterPanel({ counter, setCounter, filaments, setSharedMagnets, maxSharedMagnetThickness, resets }: Props) {
  const patch = (changes: Partial<CounterConfig>) => setCounter({ ...counter, ...changes })
  const range = (key: keyof typeof COUNTER_RANGES) => ({ min: COUNTER_RANGES[key][0], max: COUNTER_RANGES[key][1] })
  return (
    <Panel page="counter" resets={resets}>
      <Section title="Size" first>
        <PictureChoice
          label="Size"
          value={counter.size}
          defaultValue={COUNTER_DEFAULTS.size}
          columns={4}
          options={SIZES}
          onChange={(size) => patch({ size })}
        />
        <Dimension
          label="Drum size"
          advanced={SIZES.some(({ value }) => value === counter.size)}
          value={counter.size}
          min={Math.ceil(minimumCounterSize(counter) * 20 - 1e-6) / 20}
          max={MAX_COUNTER_SIZE}
          step={0.05}
          onChange={(size) => patch({ size })}
        />
        <Dimension
          label="Drum width"
          advanced
          value={counter.drumWidth}
          min={minimumCounterDrumWidth(counter)}
          max={MAX_COUNTER_DRUM_WIDTH}
          step={0.1}
          defaultValue={COUNTER_DEFAULTS.drumWidth}
          onChange={(drumWidth) => patch({ drumWidth })}
        />
        <FieldDescription>Measured across a ten-numbered drum's flats; drums with more numbers grow round them.</FieldDescription>
      </Section>

      <Section title="Numbers" aside={<span className="readout text-xs text-muted-foreground">{counterRange(counter)}</span>}>
        <Dimension
          label="Numbers per drum"
          value={counter.faces}
          min={COUNTER_FACES[0]}
          max={COUNTER_FACES[1]}
          step={2}
          unit=""
          defaultValue={COUNTER_DEFAULTS.faces}
          onChange={(faces) => patch({ faces, first: Math.min(counter.first, MAX_COUNTER_VALUE + 1 - faces) })}
        />
        <Dimension
          label="First number"
          value={counter.first}
          min={0}
          max={MAX_COUNTER_VALUE + 1 - counter.faces}
          step={1}
          unit=""
          defaultValue={COUNTER_DEFAULTS.first}
          onChange={(first) => patch({ first })}
        />
        <ToggleSetting
          label="Count down"
          checked={counter.countDown}
          defaultChecked={COUNTER_DEFAULTS.countDown}
          onChange={(countDown) => patch({ countDown })}
        />
        <FieldDescription>
          Ten numbers from 0 read 00 to 99 across the two drums. Each drum needs an even number, so it has a flat on top and one underneath.
        </FieldDescription>
      </Section>

      <Section title="Digits">
        <PictureChoice
          label="Digits"
          value={counter.digits}
          defaultValue={COUNTER_DEFAULTS.digits}
          columns={4}
          options={DIGIT_STYLES.map((style) => ({ ...style, picture: COUNTER_DIGIT_PICTURES[style.value] }))}
          onChange={(digits) => patch({ digits })}
        />
        {counter.digits !== 'tiles' && (
          <Dimension
            label={counter.digits === 'raised' ? 'Digit height' : 'Digit depth'}
            advanced
            value={counter.relief}
            {...range('relief')}
            step={0.05}
            defaultValue={COUNTER_DEFAULTS.relief}
            onChange={(relief) => patch({ relief })}
          />
        )}
        {counter.digits === 'inlaid' && (
          <Dimension
            label="Inlay depth"
            advanced
            value={counter.inlay}
            {...range('inlay')}
            step={0.05}
            defaultValue={COUNTER_DEFAULTS.inlay}
            onChange={(inlay) => patch({ inlay })}
          />
        )}
        {counter.digits === 'tiles' && (
          <Dimension
            label="Tile clearance"
            advanced
            value={counter.insertClearance}
            {...range('insertClearance')}
            step={0.01}
            defaultValue={COUNTER_DEFAULTS.insertClearance}
            onChange={(insertClearance) => patch({ insertClearance })}
          />
        )}
        <FieldDescription>{DIGIT_NOTES[counter.digits]}</FieldDescription>
      </Section>

      <Section title="Pointer">
        <PictureChoice
          label="Mark"
          value={counter.mark}
          defaultValue={COUNTER_DEFAULTS.mark}
          options={MARKS.map((mark) => ({ ...mark, picture: COUNTER_MARK_PICTURES[mark.value] }))}
          onChange={(mark) => patch({ mark })}
        />
        <PictureChoice
          label="Pointer colour"
          value={counter.pointerFilament}
          defaultValue={COUNTER_DEFAULTS.pointerFilament}
          columns={4}
          options={[
            { value: 1 as const, label: 'Body colour', picture: filamentPicture(filaments.body) },
            { value: 3 as const, label: 'Third colour', picture: filamentPicture(filaments.third) },
          ]}
          onChange={(pointerFilament) => patch({ pointerFilament })}
        />
      </Section>

      <Section title="Magnets">
        <MagnetSizeFields
          magnets={counter.magnets}
          maxThickness={Math.max(0.5, Math.min(maxSharedMagnetThickness, maximumCounterMagnetThickness(counter)))}
          setSharedMagnets={setSharedMagnets}
        />
        <MagnetClearanceField magnets={counter.magnets} setSharedMagnets={setSharedMagnets} />
        <FieldDescription>
          Four in all: one in each drum and one in each side of the pointer, shared with every generator. Glue them so each drum pulls on
          the pointer.
        </FieldDescription>
      </Section>

      <Section title="Fit">
        <Dimension
          label="Clearance"
          advanced
          value={counter.clearance}
          {...range('clearance')}
          step={0.05}
          defaultValue={COUNTER_DEFAULTS.clearance}
          onChange={(clearance) => patch({ clearance })}
        />
        <Dimension
          label="Click"
          advanced
          value={counter.click}
          {...range('click')}
          step={0.05}
          defaultValue={COUNTER_DEFAULTS.click}
          onChange={(click) => patch({ click })}
        />
        <FieldDescription>Raise the click if the drums turn too easily, and lower it if they are hard to turn.</FieldDescription>
      </Section>
    </Panel>
  )
}
