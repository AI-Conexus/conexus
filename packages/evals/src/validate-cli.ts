import { readDatasetFile } from './dataset.ts'

const [path] = process.argv.slice(2)
if (!path) {
  console.error('usage: pnpm --filter @conexus/evals validate <dataset.json>')
  process.exit(2)
}
const { file, digest } = await readDatasetFile(path)
console.log(
  `DATASET_VALID ${file.name} ${file.version} items=${file.items.length} digest=${digest}`,
)
