import { deflateSync, strToU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { withHolderSlotStyle } from '../core/geometry/holder'
import { footprintKey } from '../core/geometry/presets'
import type { TokenImage } from '../core/geometry/types'
import { MAX_SHARE_URL_LENGTH, readShareHash, shareLink } from './shareLink'
import { applyWorkspaceSetup, defaultWorkspace, workspaceSetup, type GeneratorSettings, type WorkspaceState } from './workspace'

const PAGE = 'https://hobbykit.example/tokens'
const PARTS = Object.keys(defaultWorkspace()).filter((key) => !['shared', 'batch', 'filaments'].includes(key)) as GeneratorSettings[]

const hashOf = (url: string) => url.slice(url.indexOf('#'))
const opened = (from: WorkspaceState, part: GeneratorSettings, into = defaultWorkspace()) =>
  applyWorkspaceSetup(into, readShareHash(hashOf(shareLink(PAGE, from, part).url)))
const hashFor = (payload: unknown) =>
  `#setup=${btoa(String.fromCharCode(...deflateSync(strToU8(JSON.stringify(payload)))))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')}`

function image(pixel: (index: number) => number, side = 256): TokenImage {
  let binary = ''
  for (let i = 0; i < side * side; i += 1) binary += String.fromCharCode(pixel(i))
  return { name: 'art.png', width: side, height: side, luminance: btoa(binary) }
}

describe('share links', () => {
  it('keeps negative token relief', () => {
    const sender = defaultWorkspace()
    sender.token.emboss = -1

    expect(opened(sender, 'token')?.workspace.token.emboss).toBe(-1)
  })

  it("carries a counter's magnet size", () => {
    const sender = defaultWorkspace()
    sender.shared = { ...sender.shared, magnets: { ...sender.shared.magnets, diameter: 6, thickness: 3 } }

    expect(opened(sender, 'counter')?.workspace.counter.magnets).toMatchObject({ diameter: 6, thickness: 3 })
  })

  it('opens the shared generator with its settings', () => {
    const sender = defaultWorkspace()
    sender.base = { ...sender.base, width: 50, length: 50, height: 5, pinned: ['height'] }

    expect(opened(sender, 'base')).toMatchObject({ part: 'base', workspace: { base: { width: 50, height: 5 } } })
  })

  it.each([
    { style: 'flat' as const, slotDepth: 0, height: 7.25 },
    { style: 'micro-lip' as const, slotDepth: 0.8, height: 8.05 },
  ])('carries a $style holder exactly', ({ style, slotDepth, height }) => {
    const sender = defaultWorkspace()
    sender.holder = withHolderSlotStyle(sender.holder, style)

    expect(opened(sender, 'holder')?.workspace.holder).toMatchObject({ slotDepth, height })
  })

  it('carries the shared settings a generator depends on', () => {
    const sender = defaultWorkspace()
    sender.shared.magnets.diameter = 6

    expect(opened(sender, 'holder')?.workspace.holder.magnets.diameter).toBe(6)
  })

  it('replaces a counter from a link made before the slim caddy with the default one', () => {
    const legacy: Record<string, unknown> = { ...defaultWorkspace().counter, drumDiameter: 34, drumWidth: 12, detent: 'printed' }
    const setup = readShareHash(hashFor({ v: 1, version: 17, part: 'counter', config: legacy }))

    expect(applyWorkspaceSetup(defaultWorkspace(), setup)?.workspace.counter).toEqual(defaultWorkspace().counter)
  })

  it('leaves shared settings alone for a generator that does not use them', () => {
    const sender = defaultWorkspace()
    sender.shared.magnets.diameter = 6
    sender.stem.bodyHeight = 20

    expect(opened(sender, 'stem')?.workspace.shared.magnets.diameter).toBe(5)
  })

  it('keeps the other generators as the recipient saved them', () => {
    const recipient = defaultWorkspace()
    recipient.token.text = 'Objective'

    expect(opened(defaultWorkspace(), 'base', recipient)?.workspace.token.text).toBe('Objective')
  })

  it('replaces only the count overrides for the shared footprint', () => {
    const recipient = defaultWorkspace()
    const shared = footprintKey(recipient.base.shape, recipient.base.width, recipient.base.length)
    recipient.shared.magnetCounts = { [shared]: 4, 'round:60x60': 6 }

    expect(opened(defaultWorkspace(), 'base', recipient)?.workspace.shared.magnetCounts).toEqual({ 'round:60x60': 6 })
  })

  it("keeps a recipient's holder slot depth when a link for another part leaves out the override that made room for it", () => {
    const recipient = defaultWorkspace()
    recipient.shared.magnetCounts = { [footprintKey('round', 32, 32)]: 0 }
    recipient.holder = { ...recipient.holder, slotDepth: 36.4, height: 42 }

    const result = opened(defaultWorkspace(), 'paintingTray', recipient)
    expect(result?.workspace.shared.magnetCounts).toEqual(recipient.shared.magnetCounts)
    expect(result?.workspace.holder).toMatchObject({ slotDepth: 36.4, height: 42 })
  })

  it.each([1e9, -5, 1.5, 7])('ignores a link with a count override of %s that no picker offers', (count) => {
    const setup = workspaceSetup(defaultWorkspace(), 'holder')
    const shared = { ...setup.shared!, magnetCounts: { [footprintKey('round', 32, 32)]: count } }

    expect(applyWorkspaceSetup(defaultWorkspace(), readShareHash(hashFor({ v: 1, ...setup, shared })))).toBeUndefined()
  })

  it('keeps a small token image', () => {
    const sender = defaultWorkspace()
    sender.token.image = image((i) => (i % 256 < 128 ? 0 : 255))

    expect(opened(sender, 'token')?.workspace.token.image).toEqual(sender.token.image)
  })

  it('leaves out a token image that would make the link too long', () => {
    const sender = defaultWorkspace()
    sender.token.image = image((i) => (i * 2654435761) >>> 24)

    expect(shareLink(PAGE, sender, 'token')).toMatchObject({ imageOmitted: true })
  })

  it('keeps a link without its image under the length cap', () => {
    const sender = defaultWorkspace()
    sender.token.image = image((i) => (i * 2654435761) >>> 24)

    expect(shareLink(PAGE, sender, 'token').url.length).toBeLessThanOrEqual(MAX_SHARE_URL_LENGTH)
  })

  it('migrates a link made by an older workspace version', () => {
    const legacy = JSON.parse(JSON.stringify(defaultWorkspace().holder))
    legacy.spacing = 3
    delete legacy.edgeSpacing
    const setup = readShareHash(hashFor({ v: 1, version: 3, part: 'holder', config: legacy, shared: defaultWorkspace().shared }))

    expect(applyWorkspaceSetup(defaultWorkspace(), setup)?.workspace.holder.edgeSpacing).toBe(1.5)
  })

  it.each(PARTS)('opens a %s link on its own generator', (part) => {
    expect(opened(defaultWorkspace(), part)?.part).toBe(part)
  })

  it('leaves the base batch out of a base link', () => {
    const sender = defaultWorkspace()
    sender.batch = [{ shape: 'round', width: 28.5, length: 28.5, quantity: 10 }]

    expect(opened(sender, 'base')?.workspace.batch).toEqual([])
  })

  it('keeps the recipient batch when opening a base link', () => {
    const recipient = defaultWorkspace()
    recipient.batch = [{ shape: 'oval', width: 60, length: 35, quantity: 3 }]

    expect(opened(defaultWorkspace(), 'base', recipient)?.workspace.batch).toEqual(recipient.batch)
  })

  it('upgrades a token link made at workspace version 8', () => {
    const legacy: Record<string, unknown> = { ...defaultWorkspace().token, diameter: 32.5 }
    for (const key of ['shape', 'size', 'cornerRadius']) delete legacy[key]
    const setup = readShareHash(hashFor({ v: 1, version: 8, part: 'token', config: legacy }))

    expect(applyWorkspaceSetup(defaultWorkspace(), setup)?.workspace.token).toMatchObject({ shape: 'round', size: 32.5 })
  })

  it.each(PARTS)('opens a %s link made at workspace version 11', (part) => {
    const setup = readShareHash(hashFor({ v: 1, ...workspaceSetup(defaultWorkspace(), part), version: 11 }))

    expect(applyWorkspaceSetup(defaultWorkspace(), setup)?.part).toBe(part)
  })

  it('ignores a link for the removed adapter generator', () => {
    const adapter = {
      kind: 'adapter',
      target: { shape: 'round', width: 32, length: 32 },
      source: { shape: 'round', width: 25, length: 25 },
    }
    const setup = readShareHash(hashFor({ v: 1, version: 11, part: 'adapter', config: adapter, shared: defaultWorkspace().shared }))

    expect(applyWorkspaceSetup(defaultWorkspace(), setup)).toBeUndefined()
  })

  it('ignores a link for the removed movement tray generator', () => {
    const tray = { kind: 'movement-tray', shape: 'rect', width: 25, length: 25, columns: 5, ranks: 4 }
    const setup = readShareHash(hashFor({ v: 1, version: 15, part: 'movementTray', config: tray, shared: defaultWorkspace().shared }))

    expect(applyWorkspaceSetup(defaultWorkspace(), setup)).toBeUndefined()
  })

  it('ignores a hash that is not a share link', () => {
    expect(readShareHash('#top')).toBeUndefined()
  })

  it('ignores a garbled share link', () => {
    expect(readShareHash('#setup=not-a-real-link')).toBeUndefined()
  })

  it('ignores a share link from another link version', () => {
    expect(readShareHash(hashFor({ v: 2, version: 8, part: 'stem', config: defaultWorkspace().stem }))).toBeUndefined()
  })

  it('ignores a link from a newer workspace version', () => {
    const setup = readShareHash(hashFor({ v: 1, version: 99, part: 'stem', config: defaultWorkspace().stem }))

    expect(applyWorkspaceSetup(defaultWorkspace(), setup)).toBeUndefined()
  })

  it('ignores a link whose settings fail validation', () => {
    const setup = readShareHash(hashFor({ v: 1, version: 8, part: 'base', config: { ...defaultWorkspace().base, width: 'wide' } }))

    expect(applyWorkspaceSetup(defaultWorkspace(), setup)).toBeUndefined()
  })

  it('ignores a link for an unknown generator', () => {
    const setup = readShareHash(hashFor({ v: 1, version: 8, part: 'shield', config: defaultWorkspace().stem }))

    expect(applyWorkspaceSetup(defaultWorkspace(), setup)).toBeUndefined()
  })
})
