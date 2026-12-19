# Mensagens

`mensagens` lists the ids of the mailbox, newest first, without spam and trash. It takes `maxResults` (up to 500 a page), `pageToken` (the cursor of the next page), `desde` and `ate` (instants with their offset; Gmail takes them in whole seconds, so the sub-second part is dropped). A row is `{ id, threadId }` and nothing else: the message itself is read with `mensagem`, one call per id.

- A list with no message answers no rows and no cursor.
- `desde` is the arrival date Gmail keeps (`internalDate`), not the `Date` header the sender wrote.
- Google's `resultSizeEstimate` is an estimate: do not count with it.

`mensagem` takes the `id` and answers one row:

| Field | What it holds |
| --- | --- |
| `id`, `thread_id` | Google's ids. |
| `internal_date` | When Gmail received it, an instant in UTC. |
| `size_estimate` | Bytes, an estimate, an integer. |
| `label_ids` | The labels on it (`INBOX`, `UNREAD`, or the id of a label the person made; `rotulos` gives the names). |
| `from`, `to`, `cc`, `bcc`, `reply_to`, `subject`, `date`, `message_id`, `in_reply_to` | The header of that name, as sent, or null when the mail has none. The header name is read without regard to case. |
| `text`, `html` | The first `text/plain` and the first `text/html` part, decoded from base64url by the charset the part declares (UTF-8 when it names none or one unknown). Null when the mail has no such part. |
| `attachments` | One entry per part that has a file name: `filename`, `mime_type`, `size`, `attachment_id`. The bytes are never read. `attachment_id` is null when the content came inline in the message. |

- A header can be encoded (`=?UTF-8?B?...?=`); it arrives as the sender wrote it.
- A message the person deleted after the list was read answers 404.
