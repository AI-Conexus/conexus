import { writeFile } from 'node:fs/promises'
import { DATASET_SCHEMA_FILE, datasetJsonSchema } from './dataset.ts'

await writeFile(DATASET_SCHEMA_FILE, `${JSON.stringify(datasetJsonSchema(), null, 2)}\n`)
console.log('DATASET_SCHEMA_WRITTEN')
