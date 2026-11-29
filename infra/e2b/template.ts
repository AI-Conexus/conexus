// Builds the E2B template the Builder's machines start from (decisions 0051, 0055): Node 24 and git,
// the app folder, and in /opt/conexus the check program with its tools (TypeScript, esbuild,
// wrangler, Biome, Chromium's headless shell), the SDK it copies into each app, and an npm cache of the
// starter's packages. Publish runs it from the Release's commit, with the account's key in
// E2B_API_KEY (the SDK reads it); so does firstmate to try a candidate. It prints the `name:tag` the
// deploy gives the Hub as HUB_E2B_TEMPLATE. The tag is the commit, so a build never replaces the one
// production runs and the old tag is the rollback.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { defaultBuildLogger, Template } from 'e2b'
import { z } from 'zod'
import { MACHINE } from '../../packages/app/src/check/machine.ts'
import { templateLine, templateName } from './name.ts'

const ROOT = resolve(import.meta.dirname, '../..')
const OPT = '/opt/conexus'
/** The npm cache: the user's to write, so a granted package joins the starter's ones (0055). */
const CACHE = `${OPT}/npm-cache`
const BROWSERS = `${OPT}/browsers`
/** What the template copies into /opt/conexus/packages: the SDK, its contract and the kit whose types the SDK reads. */
const SDK_FOLDERS = ['packages/app', 'packages/app-contract', 'packages/connectors'] as const
/** The template's own ignore patterns; E2B adds the repository's `.dockerignore` to them. */
const IGNORED = ['**/node_modules']
/** The Builder's skills; workspace.ts reads them from SKILLS_DIR, and workspace.test.ts holds the two equal. */
const SKILLS_FROM = 'apps/server/src/mastra/agents/builder/skills'
const SKILLS_DIR = '/home/user/skills'

const Versions = z.object({
  dependencies: z.record(z.string(), z.string()).optional(),
  devDependencies: z.record(z.string(), z.string()).optional(),
})

function versionOf(packageJson: string, name: string): string {
  const { dependencies, devDependencies } = Versions.parse(
    JSON.parse(readFileSync(join(ROOT, packageJson), 'utf8')),
  )
  const version = dependencies?.[name] ?? devDependencies?.[name]
  if (version === undefined) throw new Error(`${packageJson} names no ${name}`)
  return version
}

// The tools at the versions the repository tests the check with: wrangler is the edge's, and Biome runs the
// rule that keeps module state out of a tool in code (step 24.4).
const TOOLS = JSON.stringify({
  private: true,
  workspaces: ['packages/*'],
  dependencies: {
    wrangler: versionOf('apps/edge/package.json', 'wrangler'),
    '@biomejs/biome': versionOf('package.json', '@biomejs/biome'),
    'agent-browser': versionOf('package.json', 'agent-browser'),
  },
})

// The program the server runs; the variables reach the browser and npm also when the check runs.
const CHECK = `#!/bin/sh
export PLAYWRIGHT_BROWSERS_PATH=${BROWSERS} npm_config_cache=${CACHE}
exec node ${OPT}/packages/app/src/check/main.ts --tools ${OPT}/node_modules --platform ${OPT}/packages "$@"
`

/**
 * The browser CLI under the name Mastra recognises (`/^agent-browser\b/`), aimed at the headless shell
 * the check installs: a template's `setEnvs` holds only while it builds, so the machine's commands
 * never see a variable set there, and the CLI would not find a Chrome.
 */
const BROWSER = `#!/bin/sh
export AGENT_BROWSER_EXECUTABLE_PATH="$(ls -d ${BROWSERS}/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell | head -n 1)"
exec ${OPT}/node_modules/.bin/agent-browser "$@"
`

/**
 * Debian 12's Python refuses a plain `pip install` (PEP 668); the template's build and the model's
 * commands both need it. With PIP_BREAK_SYSTEM_PACKAGES set as a template ENV, pip in the live
 * Assistant machine still refused; pip's own file holds for every user and shell, so the ENV is
 * redundant and gone.
 */
const PIP_CONFIG = '[global]\nbreak-system-packages = true\n'

const PYTHON_LIBRARIES = [
  'pandas==2.3.3',
  'numpy==2.3.4',
  'matplotlib==3.10.7',
  'openpyxl==3.1.5',
  'xlsxwriter==3.2.9',
  'python-docx==1.2.0',
  'python-pptx==1.0.2',
  'pypdf==6.1.3',
  'reportlab==4.4.4',
]

const template = SDK_FOLDERS.reduce(
  (built, folder) => built.copy(folder, `${OPT}/${folder}`, { user: 'root' }),
  Template({ fileContextPath: ROOT, fileIgnorePatterns: IGNORED })
    .fromNodeImage('24')
    .aptInstall(['git', 'python3-pip', 'poppler-utils', 'pandoc']),
)
  .copy(SKILLS_FROM, SKILLS_DIR)
  .runCmd(
    [
      `printf '${PIP_CONFIG.replace(/\n/g, '\\n')}' > /etc/pip.conf`,
      `printf '%s' '${TOOLS}' > ${OPT}/package.json`,
      `cd ${OPT} && npm install --omit=dev --no-audit --no-fund`,
      // The SDK's types as declarations, so no app's type-check re-checks the kit's sources.
      `cd ${OPT} && node packages/app/src/check/declarations.ts ${OPT}/packages`,
      `cd ${OPT} && PLAYWRIGHT_BROWSERS_PATH=${BROWSERS} npx playwright-core install --with-deps chromium-headless-shell`,
      `printf '%s' '${CHECK}' > ${OPT}/check && chmod 755 ${OPT}/check`,
      `printf '%s' '${BROWSER}' > /usr/local/bin/agent-browser && chmod 755 /usr/local/bin/agent-browser`,
      `chmod -R a+rX,go-w ${OPT}`,
      `mkdir -p ${CACHE} /home/user/app && chown user:user ${CACHE} /home/user/app`,
    ],
    { user: 'root' },
  )
  .setEnvs({
    npm_config_cache: CACHE,
    PLAYWRIGHT_BROWSERS_PATH: BROWSERS,
  })
  // The Assistant's libraries (step 24.1, U3), pinned: the Builder's machine carries them unused.
  .pipInstall(PYTHON_LIBRARIES)
  // The cache is filled from the starter's own lockfile, the way the check installs (0055).
  .runCmd(
    [
      `cp -r ${OPT}/packages/app/starter /tmp/conexus-seed`,
      'cd /tmp/conexus-seed && npm ci --ignore-scripts --no-audit --no-fund',
      'rm -rf /tmp/conexus-seed',
    ],
    { user: 'user' },
  )
  .setWorkdir('/home/user/app')

const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
  cwd: ROOT,
  encoding: 'utf8',
}).trim()
const name = templateName(commit)
await Template.build(template, name, { ...MACHINE, onBuildLogs: defaultBuildLogger() })
console.log(templateLine(name))
