# The pattern card template

For a step of the pattern track ([delivery L27](../../../references/delivery.md)): a connector
through the kit, or other work that has a template. A step with a new mechanism is frontier and uses
the [full card](card.md).

The cartão is the card's GitHub body, under 2,000 words, with its units as sub-issues. The
independent Sonnet review and firstmate read it, and the founder approves its page from the chat
summary. The study is only for a new login kind or a
provider's quirk; otherwise the kit is the study.

The light method, gate by gate:

- **Unit review.** One Opus review per unit's commit, launched when the pull request opens, beside CI (delivery L9). A unit
  that only adds kit operations covered by the conformance test is read in the step review.
- **Re-review.** At most one; a second returns to the card.
- **Step review.** One Opus review of the whole step, with QA when the step has screens.
- **Closing.** Folded into the last group's pull request.
- **Ownership.** A unit stays in `packages/connectors/src/<provider>/` and its fakes; a shared
  contract in its diff goes to a frontier review.

```markdown
# <nome do card>

## O que a Ana recebe

<o que uma pessoa passa a fazer, pelo que ela vê>

## O roteiro de uso

<o [plano de teste](use-script.md), num bloco `markdown`>

## As unidades

| Unidade | O que entrega | Pastas | Depende de |
| --- | --- | --- | --- |

## Linhas da tabela de referência

<só as peças, os campos guardados e as guardas novas: arquivo do `main`, como as referências fazem, veredito nativo, embrulhado ou
remendo; o que o kit já cobre fica de fora. Com tela, as peças de `components/` que ela usa e cada peça
nova, pela design V62>

## Os critérios de aceite

<cada um observável de fora, recusas incluídas>
```
