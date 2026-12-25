---
name: conexus-conta-azul
description: Reads a small company's Conta Azul Pro ERP through the Conta Azul connector, one connected company per connection - its receivables and payables with their payments, its sales with their items, and its records (people, products, services, financial accounts, categories, cost centers, the income statement). Teaches how each list pages, which spans a finance list asks, how dates and amounts arrive and what a refusal means. Use before reading Conta Azul or writing code that does.
---

# Conta Azul

The connection is one company of Conta Azul Pro, authorized by a user of that company. It reads; it never creates, changes or deletes anything. If the person asks to register a payment, create a sale or change a record, say that this connection only reads.

A refusal is the answer, never a thing to get around.

## Rules for every read

- Every list answers `{ linhas, temMais, total }`. `total` counts the whole list; `temMais` stays empty, because Conta Azul's page does not say it. A list pages by number: `pagina` from 1 and `tamanho_pagina` among the sizes the read accepts. There are more pages while `pagina` times `tamanho_pagina` is under `total`.
- One page per call. Read the next page only when the person's question needs it.
- Dates with a time arrive as instants with São Paulo's offset (`-03:00`), the hour Conta Azul keeps them in. A filter by change takes instants with any offset; the connector sends them in São Paulo's hour.
- Amounts keep their cents exactly: an amount with a fraction arrives as text with its digits (`"781201.79"`). Read it as a decimal, never round it.
- At most 600 calls a minute and 10 a second for each company. A 429 says how long to wait; the connector waits once.
- A refusal comes with what Conta Azul answered: `error` and, for the access check, `error_description`. A 403 means the user who authorized lacks permission for that module in the ERP: the other modules still read.

## The subjects

Each subject has a part you read on demand (`skill_read`, `references/<subject>.md`).

- `financeiro`: receivables and payables, one installment with its payments, financial accounts, categories, cost centers and the income statement structure.
- `vendas`: sales and the items of one sale.
- `cadastros`: people (customers, suppliers, carriers), products and services.
