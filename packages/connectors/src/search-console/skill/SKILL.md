---
name: conexus-search-console
description: Reads a company's Google Search Console account through the Google Search Console connector. Teaches the ready reads, how they page, their periods and what a refusal means. Use before reading Search Console or writing code that does.
---

# Google Search Console

The connection is one Google account, authorized by the person who holds it, with read access only. It reads the sites that account can see in Search Console.

## Rules for every read

- Every read answers `{ linhas, temMais }`.
- A report asks one site, named by the `site` value the sites read returns.
- A refusal is the answer, never a thing to get around. A site the account cannot see is refused; a quota refusal asks to wait.
