import type { CaptureResult } from 'posthog-js'
import { expect, it } from 'vitest'
import { dropUnactionableExceptions, pageviewGenerator } from './startPostHog'

const event = (name: string, properties: Record<string, unknown>) => ({ uuid: '1', event: name, properties }) as CaptureResult
const exception = (...values: string[]) => event('$exception', { $exception_list: values.map((value) => ({ type: 'Error', value })) })

it('names a pageview by its own address, not the generator being left', () => {
  expect(pageviewGenerator(event('$pageview', { $pathname: '/holders', generator: 'base' }))?.properties.generator).toBe('holder')
})

it('leaves a guide pageview and other events with the generator they carry', () => {
  const guide = event('$pageview', { $pathname: '/guides/holders', generator: 'holder' })
  const selected = event('generator_selected', { $pathname: '/', generator: 'holder' })
  expect([pageviewGenerator(guide), pageviewGenerator(selected)]).toEqual([guide, selected])
})

it.each(['Script error.', 'ResizeObserver loop completed with undelivered notifications.'])('drops browser noise: %s', (value) => {
  expect(dropUnactionableExceptions(exception(value))).toBeNull()
})

it('keeps an exception that has a real error beside the noise', () => {
  const mixed = exception('Script error.', 'memory access out of bounds')
  expect(dropUnactionableExceptions(mixed)).toBe(mixed)
})
