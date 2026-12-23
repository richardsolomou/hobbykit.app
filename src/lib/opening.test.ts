import { afterEach, expect, it, vi } from 'vitest'
import { openApp } from './opening'
import { defaultWorkspace, workspaceSetup } from './workspace'

afterEach(() => vi.unstubAllGlobals())

function open(pathname: string, sharedLink?: Parameters<typeof openApp>[0], saved: string | null = null) {
  const replaceState = vi.fn()
  vi.stubGlobal('window', {
    location: { pathname, search: '?utm_source=x', hash: '' },
    history: { replaceState },
    localStorage: { getItem: () => saved },
  })
  const { model, events } = openApp(sharedLink)
  return { model, events, moved: replaceState.mock.calls.map((call: unknown[]) => call[2]) }
}

it('opens the generator the address names and stays there', () => {
  expect(open('/holders')).toEqual({ model: 'holder', events: [], moved: [] })
})

it('moves to the generator a share link was made on', () => {
  expect(open('/', { setup: { v: 1, ...workspaceSetup(defaultWorkspace(), 'holder') } })).toEqual({
    model: 'holder',
    events: [['share_link_opened', { kind: 'setup', generator: 'holder' }]],
    moved: ['/holders?utm_source=x'],
  })
})

it('opens a linked base', () => {
  expect(open('/', { base: { shape: 'round', width: 40, length: 40 } }).events).toEqual([
    ['share_link_opened', { kind: 'base', generator: 'base' }],
  ])
})

it.each([
  ['setup', { setup: undefined }],
  ['base', { base: undefined }],
  ['malformed setup', { setup: { v: 1, version: 26, part: 'base', config: {} } }],
])('reports an unreadable %s link apart from an opened one', (name, link) => {
  const kind = name === 'base' ? 'base' : 'setup'
  expect(open('/tokens', link).events).toEqual([['share_link_unreadable', { kind, generator: 'token' }]])
})

it('reports an address that is no page', () => {
  expect(open('/nope')).toEqual({ model: 'base', events: [['page_not_found', { path: '/nope' }]], moved: ['/?utm_source=x'] })
})

it('reports saved settings that start over', () => {
  expect(open('/', undefined, '{"version":31,"workspace":1}').events).toEqual([['saved_settings_lost', { saved_version: 31 }]])
})

it('does not throw before the app renders where storage is blocked', () => {
  vi.stubGlobal('window', {
    location: { pathname: '/', search: '', hash: '' },
    get localStorage() {
      throw new DOMException('denied', 'SecurityError')
    },
  })
  expect(openApp(undefined).workspace).toEqual(defaultWorkspace())
})
