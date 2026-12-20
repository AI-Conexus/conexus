# Cadastros

## People

One list holds customers, suppliers and carriers: `perfis` says which each person is, and a person can be more than one. Each carries `nome`, `tipo_pessoa` (individual, company, foreign), `documento` (CPF or CNPJ), `email`, `telefone`, `endereco` and `ativo`.

## Products

Each product carries `codigo`, `nome`, `ean`, `valor_venda`, `custo_medio`, `saldo` (the stock), the minimum and maximum stock, `status` and `produtos_variacao`, its variations, each a product of its own shape.

People and products page up to 1000 rows.

## Services

Each service carries `codigo`, `descricao`, `preco`, `custo`, `status`, `tipo_servico` (provided, taken or both) and its municipal codes. A page takes 10 services: the page documents no larger size yet.
