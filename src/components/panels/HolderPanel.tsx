import { useEffect, useMemo, useState } from 'react'
import { LABEL_PLACEMENT_PICTURES, MAGNET_LAYOUT_PICTURES, SLOT_STYLE_PICTURES } from '@/components/pictures'
import { Dimension, PictureChoice, Section, ToggleSetting } from '@/components/controls'
import { MiniatureGroupsEditor } from '@/components/MiniatureGroupsEditor'
import { FieldDescription } from '@/components/ui/field'
import { supportsFivePocketCross } from '@/core/geometry/base'
import {
  defaultHolderConfig,
  HOLDER_SLOT_STYLES,
  holderGroupLabel,
  holderSlotStyle,
  holderSpareCapacity,
  MAX_HOLDER_HEIGHT,
  maxHolderSlotDepth,
  MIN_EDGE_SPACING,
  minHolderHeight,
  withHolderSlotStyle,
  type holderLayout,
  type holderPlan,
} from '@/core/geometry/holder'
import { trimNumber } from '@/core/geometry/outline'
import type { HolderConfig, HolderGroup } from '@/core/geometry/types'
import { MAGNET_LAYOUTS, MagnetClearanceField, MagnetSizeFields, Panel, type ResetAction, type SharedMagnetChanges } from './shared'

const HOLDER_DEFAULTS = defaultHolderConfig()
const SPARE_ROOM_SETTLE_MS = 200
const NO_SPARE_ROOM = new Map<string, number>()
const ENGRAVING_PLACEMENTS = [
  { value: 'slots' as const, label: 'In slots', picture: LABEL_PLACEMENT_PICTURES.slots },
  { value: 'module' as const, label: 'On module', picture: LABEL_PLACEMENT_PICTURES.module },
]
const SLOT_STYLES = HOLDER_SLOT_STYLES.map((style) => ({ ...style, picture: SLOT_STYLE_PICTURES[style.value] }))

function fittedCounts(modules: { config: { groups: HolderGroup[] } }[]) {
  const fitted = new Map<string, number>()
  for (const module of modules) {
    for (const group of module.config.groups) fitted.set(group.id, (fitted.get(group.id) ?? 0) + group.quantity)
  }
  return fitted
}

interface Props {
  resets: ResetAction[]
  holder: HolderConfig
  setHolder: (holder: HolderConfig) => void
  holderSize: ReturnType<typeof holderLayout>
  plan: ReturnType<typeof holderPlan>
  maxSharedMagnetThickness: number
  maxSharedDepthClearance: number
  setSharedMagnets: (changes: SharedMagnetChanges) => void
  setSharedLabels: (enabled: boolean) => void
}

export function HolderPanel({
  holder,
  setHolder,
  holderSize,
  plan,
  maxSharedMagnetThickness,
  maxSharedDepthClearance,
  setSharedMagnets,
  setSharedLabels,
  resets,
}: Props) {
  // Any change but height, depth or style keeps a holder in its slot style, at the height that style now asks for: a layout
  // change can drop a group, and with it the pockets or labels that set the style's height.
  const slotStyle = holderSlotStyle(holder)
  const setStyledHolder = (next: HolderConfig) => setHolder(slotStyle ? withHolderSlotStyle(next, slotStyle) : next)
  // The holder grows to fit a deeper slot, so depth is limited only by the tallest holder.
  const maxSlotDepth = maxHolderSlotDepth({ ...holder, height: MAX_HOLDER_HEIGHT })
  const requestedModels = holder.groups.reduce((total, group) => total + group.quantity, 0)
  const fittedByGroup = useMemo(() => fittedCounts(plan.modules), [plan])
  const [spareRoom, setSpareRoom] = useState<{ holder: HolderConfig; byGroup: Map<string, number> }>()
  useEffect(() => {
    // Re-planning for spare room costs far more than a preview, so it waits for edits to settle instead of blocking a scrub.
    const timer = setTimeout(
      () => setSpareRoom({ holder, byGroup: new Map(holder.groups.map((group) => [group.id, holderSpareCapacity(holder, group.id)])) }),
      SPARE_ROOM_SETTLE_MS,
    )
    return () => clearTimeout(timer)
  }, [holder])
  const spareByGroup = spareRoom?.holder === holder ? spareRoom.byGroup : NO_SPARE_ROOM
  const holderSupportsFiveCross =
    holder.magnets.patternVersion === 1 || holder.groups.some((group) => supportsFivePocketCross(group.shape, group.width))
  const holderMagnetLayout = holderSupportsFiveCross ? holder.magnets.layout : 'balanced'
  const holderMagnetLayoutOptions = holderSupportsFiveCross ? MAGNET_LAYOUTS : MAGNET_LAYOUTS.slice(0, 1)

  return (
    <Panel page="holder" resets={resets}>
      <Section
        title="Miniatures"
        first
        aside={
          <span className="readout text-xs text-muted-foreground">
            {holderSize.slotCenters.length}/{requestedModels} fitted
          </span>
        }
      >
        <MiniatureGroupsEditor
          groups={holder.groups}
          fittedByGroup={fittedByGroup}
          spareByGroup={spareByGroup}
          onChange={(groups) => setStyledHolder({ ...holder, groups })}
        />
      </Section>

      <Section
        title="Layout"
        aside={
          <span className="readout text-xs text-muted-foreground">
            {holderSize.unitsWide} × {holderSize.unitsDeep} used
          </span>
        }
      >
        <Dimension
          label="Maximum columns"
          advanced
          value={holder.maxColumns}
          min={1}
          max={12}
          step={1}
          unit=""
          defaultValue={HOLDER_DEFAULTS.maxColumns}
          onChange={(maxColumns) => setStyledHolder({ ...holder, maxColumns: Math.round(maxColumns) })}
        />
        <Dimension
          label="Maximum rows"
          advanced
          value={holder.maxRows}
          min={1}
          max={12}
          step={1}
          unit=""
          defaultValue={HOLDER_DEFAULTS.maxRows}
          onChange={(maxRows) => setStyledHolder({ ...holder, maxRows: Math.round(maxRows) })}
        />
        <Dimension
          label="Between miniatures"
          advanced
          value={holder.spacing}
          min={0}
          max={10}
          step={0.5}
          defaultValue={HOLDER_DEFAULTS.spacing}
          onChange={(spacing) =>
            setStyledHolder({
              ...holder,
              spacing,
              edgeSpacing: holder.edgeSpacing === holder.spacing / 2 ? spacing / 2 : holder.edgeSpacing,
            })
          }
        />
        <Dimension
          label="From holder edge"
          advanced
          value={holder.edgeSpacing}
          // It follows half the spacing until set, so its reset must reach zero spacing's zero; slots keep their margin anyway.
          min={Math.min(MIN_EDGE_SPACING, holder.spacing / 2)}
          max={10}
          step={0.05}
          defaultValue={holder.spacing / 2}
          onChange={(edgeSpacing) => setStyledHolder({ ...holder, edgeSpacing })}
        />
        <ToggleSetting
          label="Split into modules"
          checked={holder.splitGroups}
          defaultChecked={HOLDER_DEFAULTS.splitGroups}
          onChange={(splitGroups) => setStyledHolder({ ...holder, splitGroups })}
        />
        <div className="space-y-1 border-y border-border py-3 text-xs">
          {plan.modules.map((module, index) => (
            <div
              key={`${module.config.groups[0].id}-${module.column}-${module.row}`}
              className="flex flex-wrap justify-between gap-x-3 gap-y-1"
            >
              <span className="text-muted-foreground">Module {index + 1}</span>
              <span className="readout text-right">
                {module.config.groups.map((group) => `${group.quantity}×${holderGroupLabel(group)}`).join(' + ')} ·{' '}
                {module.layout.unitsWide}×{module.layout.unitsDeep}
              </span>
            </div>
          ))}
        </div>
        <Dimension
          label="Holder height"
          value={holder.height}
          min={minHolderHeight(holder)}
          max={MAX_HOLDER_HEIGHT}
          step={0.05}
          defaultValue={HOLDER_DEFAULTS.height}
          onChange={(height) => setHolder({ ...holder, height })}
        />
      </Section>

      <Section
        title="Slots"
        aside={
          <span className="readout text-xs text-muted-foreground">
            {holder.slotDepth === 0 ? 'flat' : `${trimNumber(holder.slotDepth)}mm deep`}
          </span>
        }
      >
        <PictureChoice
          label="Slot style"
          value={slotStyle}
          options={SLOT_STYLES}
          onChange={(style) => setHolder(withHolderSlotStyle(holder, style))}
        />
        <Dimension
          label="Slot depth"
          value={holder.slotDepth}
          min={0}
          max={maxSlotDepth}
          step={0.1}
          defaultValue={HOLDER_DEFAULTS.slotDepth}
          onChange={(slotDepth) => setHolder({ ...holder, slotDepth })}
        />
        <Dimension
          label="Slot clearance"
          advanced
          value={holder.slotClearance}
          min={0.1}
          max={2}
          step={0.1}
          defaultValue={HOLDER_DEFAULTS.slotClearance}
          onChange={(slotClearance) => setStyledHolder({ ...holder, slotClearance })}
        />
        <ToggleSetting
          label="Labels"
          checked={holder.engraving.enabled}
          defaultChecked={HOLDER_DEFAULTS.engraving.enabled}
          onChange={setSharedLabels}
        />
        {holder.engraving.enabled && (
          <PictureChoice
            label="Label location"
            advanced
            value={holder.engraving.placement}
            defaultValue={HOLDER_DEFAULTS.engraving.placement}
            options={ENGRAVING_PLACEMENTS}
            columns={4}
            onChange={(placement) => setStyledHolder({ ...holder, engraving: { ...holder.engraving, placement } })}
          />
        )}
      </Section>

      <Section
        title="Magnets"
        aside={
          <span className="readout text-xs text-muted-foreground">
            {holder.magnets.enabled ? `${trimNumber(holder.magnets.diameter + holder.magnets.clearance)} mm hole` : 'none'}
          </span>
        }
      >
        <ToggleSetting
          label="Slot magnets"
          checked={holder.magnets.enabled}
          defaultChecked={HOLDER_DEFAULTS.magnets.enabled}
          onChange={(enabled) => setStyledHolder({ ...holder, magnets: { ...holder.magnets, enabled } })}
        />
        {holder.magnets.enabled && (
          <>
            <PictureChoice
              label="Pocket layout"
              advanced
              value={holderMagnetLayout}
              defaultValue={HOLDER_DEFAULTS.magnets.layout}
              options={holderMagnetLayoutOptions.map((layout) => ({ ...layout, picture: MAGNET_LAYOUT_PICTURES[layout.value] }))}
              columns={4}
              onChange={(layout) => setSharedMagnets({ layout })}
            />
            <MagnetSizeFields magnets={holder.magnets} maxThickness={maxSharedMagnetThickness} setSharedMagnets={setSharedMagnets} />
            <MagnetClearanceField magnets={holder.magnets} setSharedMagnets={setSharedMagnets} />
            <Dimension
              label="Magnet depth clearance"
              advanced
              value={holder.magnets.depthClearance}
              min={0}
              max={maxSharedDepthClearance}
              step={0.05}
              defaultValue={HOLDER_DEFAULTS.magnets.depthClearance}
              onChange={(depthClearance) => setSharedMagnets({ depthClearance })}
            />
            <FieldDescription>Automatic base recommendations also apply to matching holder slots.</FieldDescription>
          </>
        )}
      </Section>
    </Panel>
  )
}
