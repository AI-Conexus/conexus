# Financeiro

## Receivables and payables

The receivables and the payables list installments, one row each: description, customer or supplier, total, paid and unpaid amounts, status, due date, competence date and the categories and cost centers.

- Each read asks one whole span, of at most 365 days: by due date (`data_vencimento_de` and `data_vencimento_ate`, dates) or by change (`data_alteracao_de` and `data_alteracao_ate`, instants). With no whole span Conta Azul answers 400.
- A page takes 10 installments: the page documents no larger size yet.
- `status` is Conta Azul's own (`PENDING`, `ACQUITTED`, `OVERDUE`…); `status_traduzido` says it in Portuguese (`EM_ABERTO`, `RECEBIDO`, `ATRASADO`…).

## One installment

The installment by `id` (an id from the receivables or the payables) adds what the lists leave out:

- `baixas`: each payment, with its date, its account and `valor_composicao` (gross, interest, fine, discount, fee, net). An installment paid in parts has several.
- `evento.rateio`: the split by category, each with `rateio_centro_custo`, the split by cost center. An empty split means the amount was not divided.
- `valor_composicao`, `nao_pago`, `valor_pago`, `perda` and `renegociacao`.

## Accounts, categories and cost centers

- The financial accounts carry `tipo` (current account, cash, card, investment…), the bank and `ativo`.
- The categories carry `tipo` (`RECEITA` or `DESPESA`), `categoria_pai` (empty at the root) and `entrada_dre`, the income statement line.
- The cost centers carry `codigo` and `ativo`.
- Each pages up to 1000 rows.

## The income statement

The structure comes in one answer: the first-level lines, in `posicao` order, each with `subitens` (the same shape, nested) and `categorias_financeiras`, the categories it adds. `indica_totalizador` marks a line that totals the ones above it. It is the structure only: amounts come from the installments of each category.
