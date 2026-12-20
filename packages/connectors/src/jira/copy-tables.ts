import type { DeclaredColumn, LocalizedText, TableColumnType } from '@conexus/connector-sdk'
import { defineTables } from '@conexus/connector-sdk'

function column(
  name: string,
  type: TableColumnType,
  path: string,
  description: LocalizedText,
): DeclaredColumn {
  return { name, type, path, description }
}

// Only fields whose shape Atlassian's documentation shows: a column for a field no page shows
// (type, priority, due date, labels, parent) waits for the real recording of gate 2, and enters then
// by itself. The description and every name or e-mail stay out (card #2176, decision A1).
export const tables = defineTables({
  declared: [
    {
      name: 'tarefas',
      label: { 'pt-BR': 'Tarefas', en: 'Issues' },
      description: {
        'pt-BR':
          'Cada tarefa de todos os projetos do site, com a situação, as pessoas pelo id da conta Atlassian e os campos personalizados.',
        en: 'Each issue of every project on the site, with its status, the people by their Atlassian account id and the custom fields.',
      },
      group: 'tarefas',
      source: { kind: 'OPERATION', operation: 'tarefas', input: {} },
      key: ['id'],
      // `registry`: an issue lasts for years, so a start date never limits it.
      mode: { kind: 'CHANGED', column: 'atualizada_em', registry: true },
      // A deleted issue leaves no mark in the search: it leaves at the weekly whole read.
      deletes: { kind: 'WHOLE_READ' },
      history: false,
      columns: {
        kind: 'DECLARED',
        columns: [
          column('id', 'text', 'id', {
            'pt-BR': 'O id da tarefa no Jira',
            en: 'The issue id in Jira',
          }),
          column('chave', 'text', 'key', {
            'pt-BR': 'A chave que a pessoa vê, como EX-1',
            en: 'The key a person sees, such as EX-1',
          }),
          column('projeto_id', 'text', 'fields.project.id', {
            'pt-BR': 'O id do projeto',
            en: 'The project id',
          }),
          column('titulo', 'text', 'fields.summary', { 'pt-BR': 'O resumo', en: 'The summary' }),
          column('situacao', 'text', 'fields.status.name', {
            'pt-BR': 'O nome da situação no fluxo do projeto',
            en: "The status name in the project's workflow",
          }),
          column('situacao_grupo', 'text', 'fields.status.statusCategory.key', {
            'pt-BR': 'O grupo da situação no Jira (a fazer, em andamento, feito)',
            en: "The status's group in Jira (to do, in progress, done)",
          }),
          column('responsavel_id', 'text', 'fields.assignee', {
            'pt-BR': 'O id da conta Atlassian do responsável; vazio sem responsável',
            en: "The assignee's Atlassian account id; empty when unassigned",
          }),
          column('relator_id', 'text', 'fields.reporter', {
            'pt-BR': 'O id da conta Atlassian de quem relatou',
            en: "The reporter's Atlassian account id",
          }),
          column('criador_id', 'text', 'fields.creator', {
            'pt-BR': 'O id da conta Atlassian de quem criou',
            en: "The creator's Atlassian account id",
          }),
          column('criada_em', 'timestamp', 'fields.created', {
            'pt-BR': 'A criação',
            en: 'The creation',
          }),
          column('atualizada_em', 'timestamp', 'fields.updated', {
            'pt-BR': 'A última alteração',
            en: 'The last change',
          }),
          column('personalizados', 'json', 'personalizados', {
            'pt-BR':
              'Os campos personalizados do site, pelo id do campo (customfield_...); uma pessoa vem pelo id da conta',
            en: "The site's custom fields, by field id (customfield_...); a person comes as the account id",
          }),
        ],
      },
    },
    {
      name: 'projetos',
      label: { 'pt-BR': 'Projetos', en: 'Projects' },
      description: {
        'pt-BR': 'Cada projeto do site que a conta ligada vê.',
        en: 'Each project on the site the connected account can see.',
      },
      group: 'projetos',
      source: { kind: 'OPERATION', operation: 'projetos', input: {} },
      key: ['id'],
      mode: { kind: 'FULL' },
      deletes: { kind: 'WHOLE_READ' },
      history: false,
      columns: {
        kind: 'DECLARED',
        columns: [
          column('id', 'text', 'id', { 'pt-BR': 'O id do projeto', en: 'The project id' }),
          column('chave', 'text', 'key', {
            'pt-BR': 'A chave do projeto, como EX',
            en: 'The project key, such as EX',
          }),
          column('nome', 'text', 'name', { 'pt-BR': 'O nome', en: 'The name' }),
          column('estilo', 'text', 'style', {
            'pt-BR': 'classic ou next-gen',
            en: 'classic or next-gen',
          }),
          column('simplificado', 'boolean', 'simplified', {
            'pt-BR': 'Se é um projeto gerido pela equipe',
            en: 'Whether it is a team-managed project',
          }),
          column('categoria_id', 'text', 'projectCategory.id', {
            'pt-BR': 'O id da categoria do projeto',
            en: 'The project category id',
          }),
          column('categoria', 'text', 'projectCategory.name', {
            'pt-BR': 'O nome da categoria do projeto',
            en: 'The project category name',
          }),
        ],
      },
    },
    {
      name: 'campos',
      label: { 'pt-BR': 'Campos', en: 'Fields' },
      description: {
        'pt-BR':
          'Cada campo do site, do sistema e personalizado: o id que a tarefa usa, o nome e o tipo. Explica as chaves de personalizados.',
        en: 'Each field of the site, system and custom: the id an issue uses, the name and the type. It explains the keys of personalizados.',
      },
      group: 'campos',
      source: { kind: 'OPERATION', operation: 'campos', input: {} },
      key: ['id'],
      mode: { kind: 'FULL' },
      deletes: { kind: 'WHOLE_READ' },
      history: false,
      columns: {
        kind: 'DECLARED',
        columns: [
          column('id', 'text', 'id', {
            'pt-BR': 'O id do campo, como summary ou customfield_10010',
            en: 'The field id, such as summary or customfield_10010',
          }),
          column('nome', 'text', 'name', { 'pt-BR': 'O nome', en: 'The name' }),
          column('personalizado', 'boolean', 'custom', {
            'pt-BR': 'Se é um campo personalizado',
            en: 'Whether it is a custom field',
          }),
          column('tipo', 'text', 'schema.type', {
            'pt-BR': 'O tipo do valor, como string, user ou array',
            en: 'The value type, such as string, user or array',
          }),
          column('esquema', 'json', 'schema', {
            'pt-BR': 'O esquema inteiro do valor',
            en: 'The whole schema of the value',
          }),
          column('nomes_jql', 'json', 'clauseNames', {
            'pt-BR': 'Os nomes que a JQL aceita para o campo',
            en: 'The names JQL accepts for the field',
          }),
        ],
      },
    },
  ],
})
