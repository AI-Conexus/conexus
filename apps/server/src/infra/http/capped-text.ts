/** The body up to the cap; past it the read is cancelled and the answer is null (code C59). */
export async function cappedBytes(
  body: ReadableStream<Uint8Array> | null,
  capBytes: number,
): Promise<Uint8Array | null> {
  if (body === null) return new Uint8Array()
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of body) {
    size += chunk.byteLength
    if (size > capBytes) return null
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

/** Reads a reply's body up to the cap; past it, it stops reading and answers undefined (code C59). */
export async function cappedText(
  body: ReadableStream<Uint8Array> | null,
  capBytes: number,
): Promise<string | undefined> {
  const bytes = await cappedBytes(body, capBytes)
  return bytes === null ? undefined : Buffer.from(bytes).toString('utf8')
}
