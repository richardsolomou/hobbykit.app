import { createRoot } from 'react-dom/client'
import { App } from './App'
import { AdvancedProvider, storedAdvanced } from './lib/advanced'
import { PostHogIntegration } from './client/posthog'
import { initPostHog } from './client/startPostHog'
import { posthog } from 'posthog-js'
import { openApp } from './lib/opening'
import { takeShareHash } from './lib/shareLink'
import './styles.css'

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root')

// Taken before analytics starts, so a shared setup never reaches a captured URL.
const opening = openApp(takeShareHash())
initPostHog({ generator: opening.model, advanced_settings_shown: storedAdvanced() })
for (const [name, properties] of opening.events) posthog.capture(name, properties)

createRoot(root).render(
  <PostHogIntegration>
    <AdvancedProvider>
      <App opening={opening} />
    </AdvancedProvider>
  </PostHogIntegration>,
)
