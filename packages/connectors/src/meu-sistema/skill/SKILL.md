---
name: conexus-meu-sistema
description: Reads a company's Meu Sistema account through the Meu Sistema connector. Teaches the ready reads, how they page and what a refusal means. Use before reading Meu Sistema or writing code that does.
---

# Meu Sistema

The connection is one Meu Sistema account, authorized by the company itself. Written from docs.meu-sistema.invalid.

## Rules for every read

- Every read answers `{ linhas, temMais }`. When another page follows, `seguinte` is the cursor of the next one.
- A refusal is the answer, never a thing to get around.
