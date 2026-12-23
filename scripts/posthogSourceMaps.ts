import posthog from '@posthog/rollup-plugin'

type Environment = Record<string, string | undefined>

const token = 'VITE_POSTHOG_PROJECT_TOKEN'

/** Why a CI build that reports to PostHog leaves its stack traces unreadable there, or undefined when it does not. */
export function missingSourceMapsWarning(env: Environment) {
  if (env.CI !== 'true' || !env[token] || env.POSTHOG_UPLOAD_SOURCEMAPS === 'false' || postHogSourceMaps(env)) return undefined
  return `${token} is set but POSTHOG_CLI_API_KEY and POSTHOG_CLI_PROJECT_ID are not both set, so no source maps are uploaded and PostHog shows minified stack traces.`
}

/**
 * PostHog's source-map upload for the browser bundle and its web workers, or undefined when this build does not upload.
 * Uploads run in CI with credentials; `POSTHOG_UPLOAD_SOURCEMAPS` forces them on (`true`) or off (`false`).
 */
export function postHogSourceMaps(env: Environment) {
  // The Cloudflare build may still set the older POSTHOG_API_KEY, POSTHOG_PROJECT_ID, and POSTHOG_HOST names.
  const personalApiKey = env.POSTHOG_CLI_API_KEY ?? env.POSTHOG_API_KEY
  const projectId = env.POSTHOG_CLI_PROJECT_ID ?? env.POSTHOG_PROJECT_ID
  const requested = env.POSTHOG_UPLOAD_SOURCEMAPS
  const upload = requested === 'true' || (requested !== 'false' && env.CI === 'true' && Boolean(personalApiKey && projectId))
  if (!upload) return undefined
  if (!personalApiKey || !projectId) throw new Error('Uploading source maps needs POSTHOG_CLI_API_KEY and POSTHOG_CLI_PROJECT_ID')
  // Hidden maps carry no `sourceMappingURL`, and deleting them after upload keeps the original source off the public site.
  const plugin = () =>
    posthog({
      personalApiKey,
      projectId,
      host: env.POSTHOG_CLI_HOST ?? env.POSTHOG_HOST,
      sourcemaps: { enabled: true, deleteAfterUpload: true },
    })
  return {
    // The server bundle is not what browsers run, and Nitro bundles it again, so its maps would describe nothing deployed.
    client: { ...plugin(), applyToEnvironment: (environment: { name: string }) => environment.name === 'client' },
    // Workers build separately, and each build needs its own instance.
    worker: plugin,
  }
}
