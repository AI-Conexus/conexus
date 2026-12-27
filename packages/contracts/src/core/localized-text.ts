import { z } from 'zod'

/**
 * A text a connector declares, in each language a screen shows. The owner is the kit's `text.ts`
 * (`packages/connector-sdk/src/text.ts`), which @conexus/contracts does not import: a test where both meet
 * checks the two lists are equal.
 */
export const TEXT_LANGUAGES = ['pt-BR', 'en'] as const
export const LocalizedText = z.object({
  'pt-BR': z.string().min(1),
  en: z.string().min(1),
} satisfies Record<(typeof TEXT_LANGUAGES)[number], z.ZodString>)
export type LocalizedText = z.infer<typeof LocalizedText>
