# Projetos

`projetos` lists the projects on the site the account can see, ordered by key. It takes `limite` (up to 100 a page) and `inicio` (the position of the first project of the page, from 0).

- The list ends when Jira says it is the last page.
- A row carries `id`, `key`, `name`, `style` (`classic` or `next-gen`), `simplified` (team-managed) and `projectCategory` when the project has one.
- A project the account cannot browse is not listed, so a count of projects is the account's, never the site's.
