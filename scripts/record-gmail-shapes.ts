// The closed shapes a Gmail recording may keep: a value is kept only when it is one of a fixed list,
// an enum or digits (security S40). Any other value is replaced by the swap (`record-gmail-swap.ts`).
export const LABELS = [
  ...['INBOX', 'SENT', 'DRAFT', 'SPAM', 'TRASH', 'UNREAD', 'STARRED', 'IMPORTANT', 'CHAT'],
  ...['CATEGORY_PERSONAL', 'CATEGORY_SOCIAL', 'CATEGORY_PROMOTIONS'],
  ...['CATEGORY_UPDATES', 'CATEGORY_FORUMS'],
]
export const SCOPES = [
  ...['openid', 'email', 'profile'],
  ...['https://www.googleapis.com/auth/gmail.readonly'],
  ...['https://www.googleapis.com/auth/calendar.events.readonly'],
  ...['https://www.googleapis.com/auth/userinfo.email'],
  ...['https://www.googleapis.com/auth/userinfo.profile'],
]
const SUBTYPES = [
  ...[
    'plain',
    'html',
    'mixed',
    'alternative',
    'related',
    'report',
    'signed',
    'pdf',
    'octet-stream',
  ],
  ...['json', 'xml', 'zip', 'csv', 'calendar', 'rfc822', 'jpeg', 'png', 'gif', 'webp', 'mpeg'],
  ...['msword', 'rtf', 'vnd.ms-excel', 'vnd.ms-powerpoint', 'delivery-status', 'mp4'],
  ...['vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ...['vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ...['vnd.openxmlformats-officedocument.presentationml.presentation'],
]
const TYPES = ['text', 'application', 'image', 'multipart', 'message', 'audio', 'video']
const EXTENSIONS = new Set([
  ...['.pdf', '.txt', '.png', '.jpg', '.jpeg', '.gif', '.doc', '.docx', '.xls', '.xlsx', '.csv'],
  ...['.zip', '.xml', '.json', '.html', '.htm', '.ics', '.eml', '.ppt', '.pptx', '.rtf', '.mp3'],
])
const UNKNOWN_TYPE = 'application/octet-stream'
const CHARSETS = [
  ...['utf-8', 'us-ascii', 'iso-8859-1', 'iso-8859-2', 'iso-8859-15', 'windows-1250'],
  ...['windows-1251', 'windows-1252', 'utf-16', 'utf-16le', 'gb2312', 'gbk', 'big5', 'shift_jis'],
  ...['euc-jp', 'euc-kr', 'iso-2022-jp', 'koi8-r'],
]

/** A type from the fixed lists, or the one that says nothing. */
export function mimeOf(value: string): string {
  const [type = '', subtype = ''] = value.trim().toLowerCase().split('/')
  return TYPES.includes(type) && SUBTYPES.includes(subtype) ? `${type}/${subtype}` : UNKNOWN_TYPE
}

/** The charset of a known label, by the platform's one canonical name for it; none otherwise. */
export function charsetOf(value: string): string | null {
  const label = value.trim().toLowerCase()
  return CHARSETS.includes(label) ? new TextDecoder(label).encoding : null
}

/** `a; b="x;y"` as its pieces: a `;` inside quotes is no separator. */
export function paramsOf(text: string): string[] {
  const pieces: string[] = []
  let current = ''
  let quoted = false
  for (const char of text) {
    if (char === '"') quoted = !quoted
    if (char === ';' && !quoted) {
      pieces.push(current)
      current = ''
    } else current += char
  }
  return [...pieces, current]
}

export function extensionOf(name: string): string {
  const found = /\.[A-Za-z0-9]{1,6}$/.exec(name)?.[0].toLowerCase() ?? ''
  return EXTENSIONS.has(found) ? found : ''
}
