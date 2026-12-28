# O roteiro de uso

The use script is a [Playwright test plan](https://playwright.dev/docs/test-agents), in the
Markdown the planner writes, with no field added. It is saved unchanged as `specs/<name>.md`, and
the generator turns it into tests, one per scenario. [`conexus-qa`](../../conexus-qa/SKILL.md) runs
it and says where both live. Three to six actions as a person sees them, each with what must result,
which a person could do on the test installation without a terminal. The headings stay Playwright's; the text is in Portuguese.

```markdown
# <nome> Test Plan

## Application Overview

<o que a pessoa passa a fazer>

## Test Scenarios

### 1. <grupo>

**Seed:** `<o seed test, criado pelo pull request que monta o Playwright Test>`

#### 1.1 <cenário>

**Steps:**
1. <ação, como a pessoa a faz>

**Expected Results:**
- <o que aparece>
- <o dado que chegou, lido pela superfície pública do app>
```

That data arrived is an ordinary expected result, which the test asserts with a read through the
app's public surface. The plan sets no time or cost limit.
