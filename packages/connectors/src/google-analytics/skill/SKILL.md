---
name: conexus-google-analytics
description: Reads a company's Google Analytics 4 account through the Google Analytics connector. Teaches the ready reads, how they page, their periods and what a refusal means. Use before reading Google Analytics or writing code that does.
---

# Google Analytics

The connection is one Google account, authorized by the person who holds it, with read access only. It reads the Google Analytics 4 properties that account can see.

## Rules for every read

- Every read answers `{ linhas, temMais }`.
- A report asks one property, named by the `propriedade` number the properties read returns.
- A refusal is the answer, never a thing to get around. A property the account cannot see is refused; a quota refusal asks to wait.
