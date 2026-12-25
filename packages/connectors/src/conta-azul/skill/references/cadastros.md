# Cadastros

## People

One list holds customers, suppliers and carriers: `perfis` says which each person is, and a person can be more than one. Each carries `nome`, `tipo_pessoa` (individual, company, foreign), `documento` (CPF or CNPJ), `email`, `telefone` and `ativo`.

Name the profile and the type you want. Conta Azul documents `tipo_perfil` as `Cliente` and `tipos_pessoa` as `Física` when a read sends neither, so an unnamed read may bring individual customers only. To answer about suppliers, ask `tipo_perfil: Fornecedor`; about companies, `tipos_pessoa: Jurídica`; for everyone, read each profile and type and drop the repeated `id`s. `com_endereco` is documented as "whether to return people with an address", `false` by default; what it changes is not measured yet, so never conclude a person has no address from a missing `endereco`.

## Products

Each product carries `codigo`, `nome`, `ean`, `valor_venda`, `custo_medio`, `saldo` (the stock), the minimum and maximum stock, `status` and `produtos_variacao`, its variations, each a product of its own shape.

Conta Azul documents `status` as `ATIVO` when a read sends none: ask `status: INATIVO` for the inactive ones.

People and products page up to 1000 rows.

## Services

Each service carries `codigo`, `descricao`, `preco`, `custo`, `status`, `tipo_servico` (provided, taken or both) and its municipal codes. A page takes 10 services: the page documents no larger size yet.
