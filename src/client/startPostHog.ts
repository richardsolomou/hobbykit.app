import { posthog, type BeforeSendFn, type Properties } from 'posthog-js'
import packageJson from '../../package.json' with { type: 'json' }
import { bundledPostHog } from '../contracts/posthog'
import { PAGES } from '../lib/pages'
import { postHogOptions } from './posthogOptions'

/** Browser noise with nothing to act on: a cross-origin script hides its error, and a resize observer skips a frame. */
const UNACTIONABLE_EXCEPTIONS = [/^Script error\.?$/, /^ResizeObserver loop (completed with undelivered notifications|limit exceeded)/]

export const dropUnactionableExceptions: BeforeSendFn = (event) => {
  const list: unknown = event?.properties.$exception_list
  if (event?.event !== '$exception' || !Array.isArray(list) || list.length === 0) return event
  const unactionable = list.every(({ value }: { value?: unknown }) =>
    UNACTIONABLE_EXCEPTIONS.some((pattern) => typeof value === 'string' && pattern.test(value)),
  )
  return unactionable ? null : event
}

/**
 * Names a pageview's generator from its own address. The SDK sends the pageview as the address changes, before React
 * has registered the generator now on screen, so the super property still names the one being left.
 */
export const pageviewGenerator: BeforeSendFn = (event) => {
  if (event?.event !== '$pageview') return event
  const page = PAGES.find(({ href }) => href === event.properties.$pathname)
  return page ? { ...event, properties: { ...event.properties, generator: page.value } } : event
}

/**
 * Starts PostHog when the build has a project; call it before rendering, once anything that must not reach a captured URL
 * is gone. `properties` are registered in `loaded`, which runs before the first pageview, so that pageview carries them too.
 */
export function initPostHog(properties: Properties = {}) {
  if (bundledPostHog && !posthog.__loaded) {
    posthog.init(bundledPostHog.projectToken, {
      ...postHogOptions(bundledPostHog, window.location.hostname),
      capture_dead_clicks: true,
      // A share link pasted into an open tab changes only the hash, which nothing strips then.
      disable_capture_url_hashes: true,
      // `false` keeps request and response headers and bodies out of replay even if the project setting turns them on.
      session_recording: { maskAllInputs: true, recordHeaders: false, recordBody: false },
      before_send: [dropUnactionableExceptions, pageviewGenerator],
      loaded: (client) => client.register({ app_version: packageJson.version, ...properties }),
    })
  }
}
