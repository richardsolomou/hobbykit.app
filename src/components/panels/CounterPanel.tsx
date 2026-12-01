import { Dimension, PictureChoice, Section, ToggleSetting } from '@/components/controls'
import {
  COUNTER_DIGIT_PICTURES,
  COUNTER_MARK_PICTURES,
  counterSizePicture,
  counterStackPicture,
  filamentPicture,
} from '@/components/pictures'
import { FieldDescription } from '@/components/ui/field'
import {
  COUNTER_FACES,
  COUNTER_RANGES,
  counterRange,
  counterStandPlaces,
  defaultCounterConfig,
  DEFAULT_COUNTER_SIZE,
  MAX_COUNTER_SIZE,
  MAX_COUNTER_VALUE,
  maximumCounterMagnetThickness,
  MIN_COUNTER_SIZE,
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
/** Where the stand goes among `dials` dials: as near `stand` as the middle allows. */
const standAmong = (dials: number, stand: number) => {
  const places = counterStandPlaces({ dials })
  return Math.min(Math.max(stand, places[0]), places[places.length - 1])
}
const standLabel = (stand: number, dials: number) => (stand === 0 ? 'Left' : stand === dials ? 'Right' : `After dial ${stand}`)
const DIGIT_STYLES = [
  { value: 'inlaid' as const, label: 'Inlaid' },
  { value: 'engraved' as const, label: 'Engraved for paint' },
  { value: 'raised' as const, label: 'Raised' },
]
const MARKS = [
  { value: 'bar' as const, label: 'Bar' },
  { value: 'pointer' as const, label: 'Pointer' },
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
  const standPlaces = counterStandPlaces(counter)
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
          label="Dial size"
          advanced={SIZES.some(({ value }) => value === counter.size)}
          value={counter.size}
          min={MIN_COUNTER_SIZE}
          max={MAX_COUNTER_SIZE}
          step={0.05}
          onChange={(size) => patch({ size })}
        />
        <FieldDescription>Scales the whole counter; the fits and magnets stay the same.</FieldDescription>
      </Section>

      <Section title="Dials" aside={<span className="readout text-xs text-muted-foreground">{counterRange(counter)}</span>}>
        <PictureChoice
          label="Dials"
          value={counter.dials}
          defaultValue={COUNTER_DEFAULTS.dials}
          columns={4}
          options={[1, 2, 3, 4].map((dials) => ({
            value: dials,
            label: String(dials),
            picture: counterStackPicture(dials, standAmong(dials, counter.stand)),
          }))}
          onChange={(dials) => patch({ dials })}
        />
        {/* The stand stays in the middle; an odd count has two middles to choose from. */}
        {standPlaces.length > 1 && (
          <PictureChoice
            label="Stand"
            value={counter.stand}
            defaultValue={standAmong(counter.dials, COUNTER_DEFAULTS.stand)}
            options={standPlaces.map((stand) => ({
              value: stand,
              label: standLabel(stand, counter.dials),
              picture: counterStackPicture(counter.dials, stand),
            }))}
            onChange={(stand) => patch({ stand })}
          />
        )}
        <Dimension
          label="Numbers per dial"
          value={counter.faces}
          min={COUNTER_FACES[0]}
          max={COUNTER_FACES[1]}
          step={1}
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
        <FieldDescription>Ten numbers from 0 read 00 to 99 across the dials.</FieldDescription>
      </Section>

      <Section title="Digits">
        <PictureChoice
          label="Digits"
          value={counter.digits}
          defaultValue={COUNTER_DEFAULTS.digits}
          options={DIGIT_STYLES.map((style) => ({ ...style, picture: COUNTER_DIGIT_PICTURES[style.value] }))}
          onChange={(digits) => patch({ digits })}
        />
        <Dimension
          label={counter.digits === 'raised' ? 'Digit height' : 'Digit depth'}
          advanced
          value={counter.relief}
          {...range('relief')}
          step={0.05}
          defaultValue={COUNTER_DEFAULTS.relief}
          onChange={(relief) => patch({ relief })}
        />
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
      </Section>

      <Section title="Stand">
        <PictureChoice
          label="Top-row mark"
          value={counter.mark}
          defaultValue={COUNTER_DEFAULTS.mark}
          options={MARKS.map((mark) => ({ ...mark, picture: COUNTER_MARK_PICTURES[mark.value] }))}
          onChange={(mark) => patch({ mark })}
        />
        <PictureChoice
          label="Stand colour"
          value={counter.standFilament}
          defaultValue={COUNTER_DEFAULTS.standFilament}
          columns={4}
          options={[
            { value: 1 as const, label: 'Body colour', picture: filamentPicture(filaments.body) },
            { value: 3 as const, label: 'Third colour', picture: filamentPicture(filaments.third) },
          ]}
          onChange={(standFilament) => patch({ standFilament })}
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
          Each piece holds two, shared with every generator. Glue them all the same way round so each piece pulls on the next.
        </FieldDescription>
      </Section>

      <Section title="Fit">
        <Dimension
          label="Click"
          advanced
          value={counter.detent}
          {...range('detent')}
          step={0.05}
          defaultValue={COUNTER_DEFAULTS.detent}
          onChange={(detent) => patch({ detent })}
        />
        <FieldDescription>Raise the click if the dials turn too easily, and lower it if they are hard to turn.</FieldDescription>
      </Section>
    </Panel>
  )
}
