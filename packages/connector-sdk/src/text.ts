import { z } from 'zod'
import { DeclarationRefused } from './refused.ts'

/** The languages a text a connector declares carries: this list is their one owner, and every one is required. */
export const TEXT_LANGUAGES = ['pt-BR', 'en'] as const
export type TextLanguage = (typeof TEXT_LANGUAGES)[number]

export const LocalizedText = z.strictObject({
  'pt-BR': z.string().trim().min(1),
  en: z.string().trim().min(1),
} satisfies Record<TextLanguage, z.ZodString>)
export type LocalizedText = Readonly<z.infer<typeof LocalizedText>>

/** What the agents, the lake and the e-mail read: the Portuguese text. */
export function portugueseOf(text: LocalizedText): string {
  return text['pt-BR']
}

/** Throws naming the field and the language (`subjects.vendas.en`) a declaration left empty. */
export function assertLocalized(owner: string, field: string, text: unknown): void {
  const read = LocalizedText.safeParse(text)
  if (read.success) return
  const path = read.error.issues[0]?.path.join('.') ?? ''
  throw new DeclarationRefused(
    `Empty or invalid text in ${owner}: ${path === '' ? field : `${field}.${path}`}`,
  )
}
