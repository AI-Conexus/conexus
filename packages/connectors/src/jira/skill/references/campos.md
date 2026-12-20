# Campos

`campos` lists every field of the site in one answer, the system's and the custom ones. It takes nothing and has no page.

- `id` is what an issue uses as the key: `summary`, or `customfield_10010` inside `personalizados`.
- `name` is what a person sees; `custom` says whether the site created it.
- `schema.type` is the value's type (`string`, `number`, `user`, `array`, ...). A `user` field holds an Atlassian account id in an issue, never a name.
- `clauseNames` are the names a search may use for the field.
