# Vendas

## Sales

Each sale carries `numero`, `data` (the day of the sale), `cliente`, `situacao` (its `nome`: approved, cancelled, waiting for approval…), `total`, `tipo`, `origem` and the contract it came from, when one did.

- `data_alteracao_de` and `data_alteracao_ate` bring only the sales changed within the span.
- A page takes 10, 20, 50, 100, 200, 500 or 1000 sales; no other size.
- The sale's items are not in the list: read them by the sale.

## The items of a sale

By `id_venda`, the sale's `id`: each item with its `nome`, `tipo` (product, service, kit…), `quantidade`, `valor` (the unit price) and `custo`. They page as the sales do.
