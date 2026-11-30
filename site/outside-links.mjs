import { existsSync, statSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { visit } from 'unist-util-visit'

// A relative link to a file or folder the site does not publish opens on GitHub. A target that does
// not exist stays as written, so the build refuses it as a broken link.
export function outsideLinks({ root, published, repository }) {
  return (tree, file) => {
    visit(tree, ['link', 'definition'], (node) => {
      if (/^([a-z]+:|#|\/)/i.test(node.url)) return
      const [path, ...fragment] = node.url.split('#')
      const target = resolve(dirname(file.path), path)
      const fromRoot = relative(root, target)
      if (published(fromRoot) || !existsSync(target)) return
      const kind = statSync(target).isDirectory() ? 'tree' : 'blob'
      node.url = [`${repository}/${kind}/main/${fromRoot}`, ...fragment].join('#')
    })
  }
}
