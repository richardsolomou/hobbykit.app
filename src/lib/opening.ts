import type { Properties } from 'posthog-js'
import { applyBase } from './baseLink'
import { generatorForPath, PAGES, type Page } from './pages'
import type { SharedLink } from './shareLink'
import { applyWorkspaceSetup, defaultWorkspace, loadWorkspace, type WorkspaceState } from './workspace'

export interface Opening {
  workspace: WorkspaceState
  model: Page['value']
  /** What happened while opening, for PostHog to send once it starts. */
  events: [name: string, properties: Properties][]
}

/** A link is untrusted, and migrating a malformed setup can throw, which here would leave the page blank. */
function readableSetup(saved: WorkspaceState, setup: unknown) {
  try {
    return applyWorkspaceSetup(saved, setup)
  } catch {
    return undefined
  }
}

/** The saved workspace with what a share or base link carried laid over it, and the generator to show. */
function openWorkspace(sharedLink: SharedLink | undefined): Opening {
  const events: Opening['events'] = []
  let saved = defaultWorkspace()
  try {
    saved = loadWorkspace(window.localStorage, (version) => events.push(['saved_settings_lost', { saved_version: version }]))
  } catch {
    // Reading `localStorage` itself throws where storage is blocked.
  }
  const fromPath = generatorForPath(window.location.pathname)
  if (!sharedLink) return { workspace: saved, model: fromPath, events }

  const kind = 'base' in sharedLink ? 'base' : 'setup'
  const shared =
    'base' in sharedLink
      ? sharedLink.base && { workspace: applyBase(saved, sharedLink.base), part: 'base' as const }
      : readableSetup(saved, sharedLink.setup)
  const model = shared ? PAGES.find((page) => page.part === shared.part)!.value : fromPath
  events.push([shared ? 'share_link_opened' : 'share_link_unreadable', { kind, generator: model }])
  return { workspace: shared?.workspace ?? saved, model, events }
}

/**
 * Settles what the app opens on and gives the page that generator's address. It runs before PostHog starts, so the
 * first pageview is the only one and names the right generator. An address that is no page is recorded here, because
 * the app then moves to the bases' address.
 */
export function openApp(sharedLink: SharedLink | undefined): Opening {
  const { pathname, search, hash } = window.location
  const opening = openWorkspace(sharedLink)
  const { href } = PAGES.find((page) => page.value === opening.model)!
  if (!PAGES.some((page) => page.href === pathname)) opening.events.push(['page_not_found', { path: pathname }])
  if (pathname !== href) window.history.replaceState(null, '', href + search + hash)
  return opening
}
