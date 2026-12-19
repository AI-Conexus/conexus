import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { starterDir } from './index.ts'

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesUnder(join(dir, entry.name)) : [join(dir, entry.name)],
  )
}

const files = filesUnder(starterDir).map((file) => relative(starterDir, file))
function read(path: string): string {
  return readFileSync(join(starterDir, path), 'utf8')
}

test('o starter é um app só de telas: uma rota, os provedores, nada de servidor', () => {
  assert.ok(files.includes('src/main.tsx') && files.includes('src/router.tsx'))
  assert.ok(files.includes('src/routes/home.tsx'))
  assert.equal(files.filter((file) => /^(server|shared)\//.test(file)).length, 0)
  assert.match(read('src/routes/home.tsx'), /Este app ainda está vazio/)
  assert.match(read('src/main.tsx'), /<CSPProvider disableStyleElements>/)
  assert.match(read('src/lib/date-codec.ts'), /export const isoDate = z\.codec\(/)
})

test('o starter não injeta elemento <style>, que a política do app recusa', () => {
  const sources = files.filter((file) => /^src\/.*\.tsx?$/.test(file))
  for (const file of sources) {
    const source = read(file)
    assert.doesNotMatch(
      source,
      /<style[\s>]|createElement\(['"]style/,
      `${file}: injected style element`,
    )
  }
})

test('toda dependência do starter tem versão exata e todo componente leva a licença', () => {
  const { dependencies } = JSON.parse(read('package.json'))
  for (const [name, version] of Object.entries<string>(dependencies)) {
    assert.match(version, /^\d+\.\d+\.\d+$/, name)
  }
  assert.ok(files.includes('src/components/ui/LICENSE-shadcn-ui.txt'))
  for (const file of files.filter((each) => /^src\/components\/ui\/.*\.tsx$/.test(each))) {
    assert.match(read(file), /shadcn\/ui .*MIT License/, file)
  }
})

test('o starter traz as receitas dev, build e check, que o Construtor e o publish rodam', () => {
  assert.deepEqual(JSON.parse(read('package.json')).scripts, {
    dev: 'vite',
    build: 'vite build',
    check: 'tsc --noEmit && vite build',
  })
})

// The template's `npm ci` refuses a lock that package.json has outrun, and only the publish ran it.
test('o lock do starter está em dia com o package.json: o npm ci do modelo o aceita', () => {
  execFileSync('npm', ['ci', '--dry-run', '--offline', '--ignore-scripts'], {
    cwd: starterDir,
    stdio: 'pipe',
  })
})
