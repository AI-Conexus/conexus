import { starterDir } from '@conexus/app-authoring'
import { Template } from 'e2b'
import { APP_DIR } from '../builder/modes/build.ts'

const AGENT_BROWSER_VERSION = '0.45.0'

// The app folder is born as the starter with its packages installed; the Builder's skills are not on
// the machine, since the agent reads them from the server's disk.
export function builderTemplateOf(starter: string) {
  // WORKDIR comes before COPY: E2B's WORKDIR creates the folder as the user, its COPY keeps an existing folder's owner.
  // A starter someone ran on their own machine holds both folders; neither goes to the image.
  return Template({ fileContextPath: starter, fileIgnorePatterns: ['node_modules', 'dist'] })
    .fromNodeImage('24')
    .npmInstall([`agent-browser@${AGENT_BROWSER_VERSION}`], { g: true })
    .runCmd('agent-browser install --with-deps', { user: 'root' })
    .runCmd('agent-browser install')
    .setWorkdir(APP_DIR)
    .copy('.', APP_DIR, { user: 'user' })
    .runCmd('npm ci')
    .makeDir('/.mastracode/plans', { user: 'root' })
    .runCmd('chown -R user:user /.mastracode', { user: 'root' })
}

export const builderTemplate = builderTemplateOf(starterDir)
