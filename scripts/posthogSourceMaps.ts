import { execFileSync } from 'node:child_process'
import path from 'node:path'
import posthog from '@posthog/rollup-plugin'

type Environment = Record<string, string | undefined>

/**
 * Downloads PostHog's upload program when the install left it out. `posthog-cli` otherwise fetches it on first use, and
 * the page's and the worker's bundles start it at the same moment, so one ran a file the other was still writing.
 */
export function installPostHogCli() {
  // Where the plugin looks for it, in its order: pnpm links a dependency's own tools only in the second folder.
  const folders = ['node_modules/.bin', 'node_modules/.pnpm/node_modules/.bin'].map((folder) => path.resolve(folder))
  const PATH = [...folders, process.env.PATH].join(path.delimiter)
  execFileSync('posthog-cli', ['--version'], { stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, PATH } })
}

const token = 'VITE_POSTHOG_PROJECT_TOKEN'

/** Why a CI build that reports to PostHog leaves its stack traces unreadable there, or undefined when it does not. */
export function missingSourceMapsWarning(env: Environment) {
  if (env.CI !== 'true' || !env[token] || env.POSTHOG_UPLOAD_SOURCEMAPS === 'false' || postHogSourceMaps(env)) return undefined
  return `${token} is set but POSTHOG_CLI_API_KEY and POSTHOG_CLI_PROJECT_ID are not both set, so no source maps are uploaded and PostHog shows minified stack traces.`
}

/**
 * Vite writes a worker's files with the page's, as assets, so the worker's own plugin never reaches its upload step and
 * the page's skips them. Shown as chunks, each one that has a map is uploaded, and its map deleted, with the page's.
 */
function withWorkers(plugin: ReturnType<typeof posthog>) {
  const hook = plugin.writeBundle
  if (typeof hook !== 'object') throw new Error('@posthog/rollup-plugin no longer uploads in writeBundle, so workers would be missed')
  const { handler } = hook
  return {
    ...plugin,
    writeBundle: {
      sequential: true as const,
      handler(this: ThisParameterType<typeof handler>, ...[options, bundle]: Parameters<typeof handler>) {
        const workers = Object.values(bundle).flatMap((file) =>
          file.type === 'asset' && file.fileName.endsWith('.js') && `${file.fileName}.map` in bundle
            ? [[file.fileName, { type: 'chunk', fileName: file.fileName, code: String(file.source) }]]
            : [],
        )
        return handler.call(this, options, { ...bundle, ...Object.fromEntries(workers) })
      },
    },
  }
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
    client: { ...withWorkers(plugin()), applyToEnvironment: (environment: { name: string }) => environment.name === 'client' },
    // Workers build separately, and each build needs its own instance.
    worker: plugin,
  }
}
