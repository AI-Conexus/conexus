import { FileTextIcon } from 'lucide-react'
import {
  Attachment,
  AttachmentAction,
  AttachmentContent,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
} from '../ui/attachment.tsx'
import { entry } from './kit.tsx'
import type { ShowcaseEntry } from './types.ts'

export const CHAT: readonly ShowcaseEntry[] = [
  entry('attachment.tsx', 'Conversa', 'Um arquivo anexado à mensagem.', () => (
    <AttachmentGroup>
      <Attachment>
        <AttachmentMedia>
          <FileTextIcon aria-hidden="true" />
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>pedidos.csv</AttachmentTitle>
        </AttachmentContent>
        <AttachmentAction aria-label="Tirar anexo" />
      </Attachment>
    </AttachmentGroup>
  )),
]
