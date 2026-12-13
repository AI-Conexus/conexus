// The invented mails of the Gmail double (`record-gmail-fake.ts`): one of each kind the session keeps.
export function b64(text: string) {
  return Buffer.from(text).toString('base64url')
}

export function mail(id: string, kind: 'text' | 'html' | 'file' | 'inline', reads: number) {
  const headers = [
    { name: 'From', value: 'Ana Silva <ana.silva@empresa-real.test>' },
    { name: 'To', value: 'Bia Souza <bia@empresa-real.test>' },
    { name: 'Cc', value: 'Carla <carla@empresa-real.test>' },
    { name: 'Bcc', value: 'Dani <dani@empresa-real.test>' },
    { name: 'Reply-To', value: 'Ana Silva <respostas@empresa-real.test>' },
    { name: 'Subject', value: `Proposta secreta ${id}` },
    { name: 'Date', value: 'Mon, 7 Dec 2026 10:00:00 -0300' },
    { name: 'Message-ID', value: `<${id}@mail.empresa-real.test>` },
    { name: 'In-Reply-To', value: '<anterior@mail.empresa-real.test>' },
    { name: 'Content-Type', value: 'multipart/mixed; boundary="Zuleica_fronteira"' },
    { name: 'Received', value: 'from mx.empresa-real.test ([203.0.113.7])' },
  ]
  function body(mimeType: string, text: string) {
    return { partId: '0', mimeType, filename: '', body: { size: text.length, data: b64(text) } }
  }
  const file = {
    partId: '1',
    mimeType: 'application/pdf',
    filename: 'Boleto Ana Silva.pdf',
    body: { size: 9, attachmentId: `real-attachment-${reads}` },
  }
  const parts = {
    text: [body('text/plain', 'Ola Ana Silva, CPF 123.456.789-00')],
    html: [body('text/html', '<p>Ola Ana Silva, tel (11) 98765-4321</p>')],
    file: [body('text/plain', 'Segue o boleto, Ana Silva'), file],
    inline: [
      body('text/plain', 'Nota de Ana Silva'),
      {
        partId: '1',
        mimeType: 'text/plain',
        filename: 'Nota Ana.txt',
        body: { size: 5, data: b64('Ana') },
      },
    ],
  }[kind]
  return {
    id,
    threadId: `real-thread-${id}`,
    historyId: '7654321',
    snippet: 'Ola Ana Silva',
    internalDate: '1796000000000',
    payload: { mimeType: 'multipart/mixed', headers, parts },
  }
}

export const KINDS = ['text', 'html', 'file', 'inline'] as const
