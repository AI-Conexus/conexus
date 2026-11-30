import { resolve } from 'node:path'
import micromatch from 'micromatch'
import { outsideLinks } from './outside-links.mjs'

const REPOSITORY = 'https://github.com/developmentconexus-ops/conexus'
// Docusaurus loads this file as CommonJS, so no import.meta; its scripts run in site/.
const ROOT = resolve('..')
// What the site shows, read where each file lives: paths from the repository root.
const PUBLISHED = [
  'VISION.md',
  'docs/architecture.md',
  'docs/explanation/{conceito,mapa,jornadas}.md',
  'knowledge/**/*.md',
  'packages/*/README.md',
]

export default {
  title: 'Conexus',
  url: 'https://dev.conexus.fun',
  baseUrl: '/',
  trailingSlash: true,
  onBrokenLinks: 'throw',
  onBrokenAnchors: 'throw',
  // llms.txt and each knowledge page as raw Markdown.
  staticDirectories: ['../knowledge', 'static'],
  i18n: { defaultLocale: 'pt-BR', locales: ['pt-BR'] },
  // A .md file is CommonMark, so `<T>` and `{ id }` in prose are text.
  markdown: { format: 'detect', mermaid: true, hooks: { onBrokenMarkdownLinks: 'throw' } },
  presets: [
    [
      'classic',
      {
        docs: {
          path: '..',
          include: PUBLISHED,
          routeBasePath: '/',
          sidebarPath: './sidebars.mjs',
          editUrl: ({ docPath }) => `${REPOSITORY}/blob/main/${docPath}`,
          beforeDefaultRemarkPlugins: [
            [
              outsideLinks,
              {
                root: ROOT,
                published: (path) => micromatch.isMatch(path, PUBLISHED),
                repository: REPOSITORY,
              },
            ],
          ],
        },
        blog: false,
        theme: {
          customCss: ['./src/css/custom.css', './src/css/frame.css', './src/css/reading.css'],
        },
        // The docs loader reads the whole of `..`, site/ with it, so no page may come from the pages plugin.
        pages: false,
      },
    ],
  ],
  themes: [
    '@docusaurus/theme-mermaid',
    [
      '@easyops-cn/docusaurus-search-local',
      { docsRouteBasePath: '/', indexBlog: false, language: ['en', 'pt'] },
    ],
  ],
  themeConfig: {
    colorMode: { respectPrefersColorScheme: true },
    navbar: {
      title: 'Conexus',
      logo: { alt: '', src: 'img/mark.svg' },
      // One tab per sidebar of sidebars.mjs. The search item puts the field before the theme button.
      items: [
        { type: 'docSidebar', sidebarId: 'codigo', label: 'Código' },
        { type: 'docSidebar', sidebarId: 'produto', label: 'Produto' },
        { type: 'docSidebar', sidebarId: 'referencia', label: 'Referência' },
        { type: 'search', position: 'right' },
      ],
    },
    mermaid: { options: { fontFamily: 'Hanken Grotesk, system-ui, sans-serif' } },
  },
}
