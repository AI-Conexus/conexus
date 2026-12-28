import { render, toPlainText } from '@react-email/render'
import { Heading, Text } from 'react-email'
import {
  COLORS,
  MailAction,
  MailCard,
  MailFallbackLink,
  MailFrame,
} from '../identity/public-mail.tsx'
import type {
  renderTreatment as RenderTreatment,
  TreatmentMailProps,
} from './notification-render.mjs'

/** The sentence of the e-mail, the same in the preview and in the body; it names the table and the hour, never the data. */
function sentenceOf(props: TreatmentMailProps): string {
  switch (props.kind) {
    case 'TREATMENT_HELD':
      return `A tabela ${props.table} não trocou na execução das ${props.at}: um teste que trava falhou, ou uma tabela que ela confere não trocou. A versão anterior segue no ar.`
    case 'TREATMENT_BACK':
      return `A tabela ${props.table} voltou a trocar na execução das ${props.at}.`
    default:
      return props.kind satisfies never
  }
}

function TreatmentEmail(props: TreatmentMailProps) {
  const sentence = sentenceOf(props)
  const note = `Este aviso foi enviado para ${props.to} porque você aprova os tratamentos da empresa no Conexus.`
  return (
    <MailFrame preview={sentence} note={note}>
      <MailCard>
        <Heading
          className="text"
          style={{
            color: COLORS.text,
            fontSize: 26,
            lineHeight: '32px',
            margin: '0 0 16px',
            overflowWrap: 'anywhere',
          }}
        >
          {props.table}
        </Heading>
        <Text
          className="text"
          style={{
            color: COLORS.text,
            fontSize: 16,
            lineHeight: '25px',
            overflowWrap: 'anywhere',
          }}
        >
          {sentence}
        </Text>
        <MailAction href={props.link}>Abrir a tabela</MailAction>
        <MailFallbackLink href={props.link} />
      </MailCard>
    </MailFrame>
  )
}

export async function renderTreatment(
  props: TreatmentMailProps,
): ReturnType<typeof RenderTreatment> {
  const html = await render(<TreatmentEmail {...props} />)
  return { html, text: toPlainText(html) }
}
