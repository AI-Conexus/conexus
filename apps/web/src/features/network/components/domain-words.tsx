import type { ReactNode } from 'react'
import { Trans, useTranslation } from 'react-i18next'

export function Fact({ children }: { children: ReactNode }) {
  return <span className="font-mono text-fact">{children}</span>
}

export function StarCoverage({ base }: { base: string }) {
  const { t } = useTranslation('network')
  return (
    <Trans
      t={t}
      i18nKey="starCoverage"
      values={{ base }}
      components={{ fact: <Fact>{null}</Fact> }}
    />
  )
}
