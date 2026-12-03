// What an agent reads (llmstxt.org): after the build, each published Markdown file is served at its
// path from the repository root, beside llms.txt (the index knowledge-index.ts wrote) and
// llms-full.txt (every one of them, without front matter).
import { globSync } from 'node:fs'
import { cp, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const FRONT_MATTER = /^---\n[\s\S]*?\n---\n/

export function llmsPlugin(_context, { root, published }) {
  return {
    name: 'conexus-llms',
    async postBuild({ outDir }) {
      const files = published.flatMap((pattern) => globSync(pattern, { cwd: root }).sort())
      const bodies = await Promise.all(
        files.map(async (path) => {
          await cp(join(root, path), join(outDir, path))
          return (await readFile(join(root, path), 'utf8')).replace(FRONT_MATTER, '').trim()
        }),
      )
      await cp(join(root, 'knowledge/llms.txt'), join(outDir, 'llms.txt'))
      await writeFile(join(outDir, 'llms-full.txt'), `${bodies.join('\n\n')}\n`)
    },
  }
}
