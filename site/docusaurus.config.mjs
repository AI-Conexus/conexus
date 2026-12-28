import { resolve } from 'node:path'
import micromatch from 'micromatch'
import { llmsPlugin } from './llms-plugin.mjs'
import MODULES from './modules.json'
import { outsideLinks } from './outside-links.mjs'
import PUBLISHED from './published.json'
import { DEVELOP } from './sidebars.mjs'

const REPOSITORY = 'https://github.com/AI-Conexus/conexus'
// Docusaurus loads this file as CommonJS, so no import.meta; its scripts run in site/.
const ROOT = resolve('..')
const OVERVIEWS = new Set(
  MODULES.map(({ folder, overview = 'overview' }) => `docs/explanation/${folder}/${overview}`),
)

// One Prism theme for both modes: each colour is a token that src/css/custom.css resolves per theme.
function codeColor(name, ...types) {
  return { types, style: { color: `var(--cx-code-${name})` } }
}
const CODE_THEME = {
  plain: { color: 'var(--cx-text)', backgroundColor: 'var(--cx-raised)' },
  styles: [
    codeColor('comment', 'comment', 'prolog', 'doctype', 'cdata'),
    codeColor('keyword', 'keyword', 'selector', 'important', 'atrule'),
    codeColor('string', 'string', 'attr-value', 'regex', 'url'),
    codeColor('function', 'function', 'class-name', 'maybe-class-name'),
    codeColor('constant', 'number', 'boolean', 'constant', 'symbol', 'builtin'),
    codeColor('parameter', 'parameter', 'property', 'attr-name', 'tag'),
    codeColor('expression', 'inserted'),
    { types: ['comment'], style: { fontStyle: 'italic' } },
    { types: ['operator', 'punctuation'], style: { color: 'var(--cx-text-2)' } },
  ],
}

export default {
  title: 'Conexus',
  url: 'https://dev.conexus.fun',
  baseUrl: '/',
  trailingSlash: true,
  onBrokenLinks: 'throw',
  onBrokenAnchors: 'throw',
  // What the site shows is published.json, read where each file lives: paths from the repository root.
  plugins: [[llmsPlugin, { root: ROOT, published: PUBLISHED }]],
  i18n: {
    defaultLocale: 'en',
    locales: ['en'],
    localeConfigs: { en: { htmlLang: 'en' }, 'pt-BR': { htmlLang: 'pt-BR' } },
  },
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
          // A module's overview opens by the name of its section, so it is no row inside it, and a
          // how-to of DEVELOP is no row of Operate, which takes the rest of its folder.
          async sidebarItemsGenerator({ defaultSidebarItemsGenerator, ...args }) {
            const items = await defaultSidebarItemsGenerator(args)
            return items.filter((item) => !OVERVIEWS.has(item.id) && !DEVELOP.includes(item.id))
          },
          showLastUpdateTime: true,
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
          customCss: [
            './src/css/custom.css',
            './src/css/frame.css',
            './src/css/reading.css',
            './src/css/diagrams.css',
          ],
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
        { type: 'docSidebar', sidebarId: 'start', label: 'Start' },
        { type: 'docSidebar', sidebarId: 'understand', label: 'Understand' },
        { type: 'docSidebar', sidebarId: 'do', label: 'Do' },
        { type: 'docSidebar', sidebarId: 'lookUp', label: 'Look up' },
        { type: 'docSidebar', sidebarId: 'product', label: 'Product' },
        { type: 'search', position: 'right' },
      ],
    },
    prism: { theme: CODE_THEME, additionalLanguages: ['bash'] },
    // The base theme, whose colours src/css/custom.css writes over the SVG: one drawing serves both
    // colour modes.
    mermaid: {
      theme: { light: 'base', dark: 'base' },
      options: {
        fontFamily: 'Hanken Grotesk, system-ui, sans-serif',
        flowchart: { curve: 'basis', padding: 12 },
      },
    },
  },
}
