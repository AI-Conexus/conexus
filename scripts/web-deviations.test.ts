import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { after, test } from 'node:test'
import { plant, removePlanted } from './test-rules.ts'

// The deviations of apps/web/src from the structure of issue 2044, counted where no lint rule can.
// A ceiling only goes down: the change that lowers a count lowers its ceiling too. The items keep
// the numbers of the card.
after(removePlanted)

const WEB = resolve(import.meta.dirname, '../apps/web/src')
/** Where the shared pieces live. */
const PIECES = 'components'

function filesUnder(root: string): string[] {
  if (!existsSync(root)) return []
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
    .sort()
}

function name(file: string): string {
  return file.slice(file.lastIndexOf('/') + 1)
}
function isTest(file: string): boolean {
  return name(file).includes('.test.')
}
function isProduct(file: string): boolean {
  return (
    !isTest(file) &&
    !name(file).startsWith('test-') &&
    !file.includes('/showcase/') &&
    name(file) !== 'pieces-fixture.tsx'
  )
}
function isScreen(file: string): boolean {
  return isProduct(file) && file.endsWith('.tsx')
}
function outsidePieces(file: string): boolean {
  return !file.startsWith(`${PIECES}/`)
}
function inSubject(file: string): boolean {
  return file.startsWith('hub/')
}

type Tree = { files: string[]; read: (file: string) => string }

function treeAt(root: string): Tree {
  return { files: filesUnder(root), read: (file) => readFileSync(join(root, file), 'utf8') }
}

/** One hit per match, line by line, so a failure names the place. */
function matches(tree: Tree, files: string[], pattern: RegExp): string[] {
  return files.flatMap((file) =>
    tree
      .read(file)
      .split('\n')
      .flatMap((line, index) => Array.from(line.matchAll(pattern), () => `${file}:${index + 1}`)),
  )
}

function containing(tree: Tree, files: string[], pattern: RegExp): string[] {
  return files.filter((file) => pattern.test(tree.read(file)))
}

function screensOutsidePieces(tree: Tree): string[] {
  return tree.files.filter(isScreen).filter(outsidePieces)
}

type Deviation = { item: string; counts: string; ceiling: number; find: (tree: Tree) => string[] }

const DEVIATIONS: Deviation[] = [
  {
    item: '1',
    counts: 'files at the root of ui/',
    ceiling: 0,
    find: ({ files }) => files.filter((file) => /^ui\/[^/]+$/.test(file)),
  },
  {
    item: '2',
    counts: 'lake-* and data-tree* files outside hub/lake/',
    ceiling: 19,
    find: ({ files }) =>
      files.filter(
        (file) =>
          file.startsWith('hub/') &&
          !file.startsWith('hub/lake/') &&
          !isTest(file) &&
          /^(lake-|data-tree)/.test(name(file)),
      ),
  },
  {
    item: '4',
    counts: 'subjects with 25 or more files at their root',
    ceiling: 0,
    find: ({ files }) => {
      const atRoot = Map.groupBy(
        files.filter((file) => /^hub\/[^/]+\/[^/]+$/.test(file)),
        (file) => file.slice(0, file.lastIndexOf('/')),
      )
      return [...atRoot].filter(([, held]) => held.length >= 25).map(([subject]) => subject)
    },
  },
  {
    item: '7',
    counts: 'files outside the pieces that use PageTitle or SettingsPageTitle',
    ceiling: 0,
    find: (tree) =>
      containing(tree, screensOutsidePieces(tree), /\b(PageTitle|SettingsPageTitle)\b/),
  },
  {
    item: '8',
    counts: 'page headers drawn by hand outside the pieces',
    ceiling: 0,
    find: (tree) =>
      matches(
        tree,
        screensOutsidePieces(tree),
        /flex flex-wrap items-start justify-between gap-md/g,
      ),
  },
  {
    item: '9',
    counts: 'subject files that declare their own Back, Head or Tabbed',
    ceiling: 0,
    find: (tree) =>
      containing(
        tree,
        tree.files.filter(isScreen).filter(inSubject),
        /function (Back|Head|Tabbed)\b/,
      ),
  },
  {
    item: '10',
    counts: 'layer lists under hub/ that do not import layer-list.tsx',
    ceiling: 0,
    find: (tree) =>
      tree.files
        .filter(isScreen)
        .filter(
          (file) => file.startsWith('hub/') && /^(.*layer.*|lake-list)\.tsx$/.test(name(file)),
        )
        .filter((file) => !tree.read(file).includes('/layer-list.tsx')),
  },
  {
    item: '11',
    counts: 'files outside the pieces that import a combobox',
    ceiling: 0,
    find: (tree) =>
      containing(
        tree,
        tree.files.filter((file) => isProduct(file) && /\.tsx?$/.test(file) && outsidePieces(file)),
        /@base-ui\/react\/combobox|\/combobox\.tsx/,
      ),
  },
  {
    item: '12',
    counts: 'lines with a raw input, button, select or textarea outside the pieces',
    ceiling: 0,
    find: (tree) =>
      screensOutsidePieces(tree).flatMap((file) =>
        tree
          .read(file)
          .split('\n')
          .flatMap((line, index) =>
            /<(input|button|select|textarea)( |>|$)/.test(line) ? [`${file}:${index + 1}`] : [],
          ),
      ),
  },
  {
    item: '13',
    counts: 'border-t and border-b outside the pieces',
    ceiling: 21,
    find: (tree) => matches(tree, screensOutsidePieces(tree), /\bborder-(t|b)\b/g),
  },
  {
    item: '14',
    counts: 'spacing and size values off the grid, pieces included',
    ceiling: 4,
    find: (tree) =>
      matches(
        tree,
        tree.files.filter(isScreen),
        /\b(p|px|py|pt|pb|pl|pr|m|mx|my|gap|w|h)-\[[0-9.]+(rem|px)\]/g,
      ),
  },
  {
    item: '16a',
    counts: 'text files (text.ts, *-text.ts, *-words.ts)',
    ceiling: 11,
    find: ({ files }) => files.filter((file) => /^(.*-)?(text|words)\.ts$/.test(name(file))),
  },
  {
    item: '16b',
    counts: '.tsx files with a Portuguese phrase in JSX',
    ceiling: 25,
    find: (tree) =>
      tree.files.filter(isScreen).filter((file) =>
        tree
          .read(file)
          .split('\n')
          .some((line) => />[^<{}]*[ãõçáéíóúâêô][^<{}]*</.test(line)),
      ),
  },
]

const web = treeAt(WEB)

for (const { item, counts, ceiling, find } of DEVIATIONS) {
  test(`desvio ${item} da web não passa de ${ceiling}: ${counts}`, () => {
    const found = find(web)
    assert.ok(
      found.length <= ceiling,
      `item ${item}, ${counts}: ${found.length}, ceiling ${ceiling}\n${found.join('\n')}`,
    )
  })
}

const HAND_MADE = [
  "import { Combobox } from '@base-ui/react/combobox'",
  'function Head() {}',
  'export const a = <PageTitle />',
  'export const b = <div className="flex flex-wrap items-start justify-between gap-md" />',
  'export const c = <input className="border-t border-b p-[13px]" />',
  'export const d = <p>Não há tabelas</p>',
  '',
].join('\n')

test('cada desvio é contado, e teste, ajudante de teste e vitrine ficam de fora', () => {
  const crowded = Object.fromEntries(
    Array.from({ length: 25 }, (_, index) => [`hub/crowded/f${index}.ts`, '']),
  )
  const planted = treeAt(
    plant({
      ...crowded,
      'hub/a/lake-layer.tsx': HAND_MADE,
      'hub/a/lake-layer.test.tsx': HAND_MADE,
      'hub/a/test-screen.tsx': HAND_MADE,
      'components/showcase/entry.tsx': HAND_MADE,
      'components/ui/piece.tsx': HAND_MADE,
      'ui/old.ts': '',
      'hub/a/text.ts': '',
    }),
  )
  assert.deepEqual(
    Object.fromEntries(DEVIATIONS.map(({ item, find }) => [item, find(planted).length])),
    {
      1: 1,
      2: 1,
      4: 1,
      7: 1,
      8: 1,
      9: 1,
      10: 1,
      11: 1,
      12: 1,
      13: 2,
      // The planted screen and the planted piece.
      14: 2,
      '16a': 1,
      // The planted screen and the planted piece.
      '16b': 2,
    },
  )
})
