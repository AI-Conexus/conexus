# Plan

Adapt the sections to the work. For a change, "As telas" and "Telas" describe what changes and what stays.

```markdown
# <Nome do app, ou o que muda>

## Para a pessoa
- Para que serve: quem usa, em que momento, e o que vê primeiro.
- As telas: cada uma em uma ou duas linhas, começando pela primeira.
- O que você pediu: cada item e como o app o atende, ou "não encontrado".
- O que continua igual (numa mudança).
- Os dados: o app mostra dados de exemplo e não guarda o que for digitado.
- Sugestões: o que um bom app deste tipo tem e você não pediu, cada uma com o porquê. Aprovar o plano inclui as sugestões.
- O que eu supus, para você confirmar.
- O que fica de fora.

## Para construir
### Como está hoje (numa mudança) e o que depende disso
### Caminho: corrigir no lugar, redesenhar ou substituir, e o que se apaga
### Forma
### Telas
### Registros e dados de exemplo
### Regras
### Verificações
### Ordem
```

In "Para construir":
- Forma: page, panel or system (`conexus-app-screens`), and any library beyond the starter's, with why.
- Telas: for each, its pattern from `conexus-app-screens`, what it shows and where each value comes from, how the person finds their work, its actions, and what it says when empty or when a read fails.
- Verificações: for each thing the person asked, how you will show it works. For a change, also how what should stay the same still works.
- Ordem: remove and simplify first. Then one thin path end to end, then one slice at a time, each ending in a passing check.
