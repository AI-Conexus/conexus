import { join } from 'node:path'
import { Template } from 'e2b'

const AGENT_BROWSER_VERSION = '0.45.0'

// Each agent keeps its skills in its own folder, and `copy` takes no path outside the file context.
export const builderTemplate = Template({
  fileContextPath: join(import.meta.dirname, '../builder'),
})
  .fromNodeImage('24')
  .npmInstall([`agent-browser@${AGENT_BROWSER_VERSION}`], { g: true })
  .runCmd('agent-browser install --with-deps', { user: 'root' })
  .runCmd('agent-browser install')
  .copy('skills', '/home/user/skills')
  .makeDir('/.mastracode/plans', { user: 'root' })
  .runCmd('chown -R user:user /.mastracode', { user: 'root' })
