import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'

const { calls, init, capture, render } = vi.hoisted(() => ({
  calls: [] as string[],
  init: vi.fn(),
  capture: vi.fn(),
  render: vi.fn(),
}))
vi.mock('react-dom/client', () => ({ createRoot: () => ({ render }) }))
vi.mock('./App', () => ({ App: () => 'application' }))
vi.mock('./lib/shareLink', () => ({ takeShareHash: () => void calls.push('takeShareHash') }))
vi.mock('@posthog/react', () => ({
  PostHogProvider: ({ children }: { children: ReactNode }) => children,
  PostHogErrorBoundary: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('posthog-js', () => ({
  posthog: {
    init: (...args: unknown[]) => {
      calls.push('init')
      init(...args)
    },
    capture: (...args: unknown[]) => {
      calls.push('capture')
      capture(...args)
    },
  },
}))

afterEach(() => {
  calls.length = 0
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  vi.resetModules()
})

async function start(token: string, pathname = '/') {
  vi.stubEnv('VITE_POSTHOG_PROJECT_TOKEN', token)
  vi.stubEnv('VITE_POSTHOG_HOST', token ? 'https://eu.i.posthog.com' : '')
  vi.stubGlobal('document', { getElementById: () => ({}) })
  vi.stubGlobal('window', {
    location: { hostname: 'hobbykit.app', pathname, search: '', hash: '' },
    history: { replaceState: () => calls.push('replaceState') },
    localStorage: { getItem: () => null },
  })
  await import('./main')
}

it('starts PostHog with the configured project', async () => {
  await start('phc_test')
  expect(init).toHaveBeenCalledWith('phc_test', expect.objectContaining({ api_host: 'https://eu.i.posthog.com' }))
})

it('takes the shared setup out of the URL before PostHog starts', async () => {
  await start('phc_test')
  expect(calls).toEqual(['takeShareHash', 'init'])
})

it('records an address that is no page once PostHog has started, after moving to one that is', async () => {
  await start('phc_test', '/nope')
  expect(calls).toEqual(['takeShareHash', 'replaceState', 'init', 'capture'])
  expect(capture).toHaveBeenCalledWith('page_not_found', { path: '/nope' })
})

it('keeps the application usable without a telemetry token', async () => {
  await start('')
  expect(renderToStaticMarkup(render.mock.lastCall?.[0])).toBe('application')
})

it('leaves PostHog off without a telemetry token', async () => {
  await start('')
  expect(init).not.toHaveBeenCalled()
})
