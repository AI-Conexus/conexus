import { runConformance } from '@conexus/connector-sdk/testing'
import { meuSistema } from './definition.ts'
import { meuSistemaFake } from './fake.ts'

runConformance(meuSistema, meuSistemaFake())
