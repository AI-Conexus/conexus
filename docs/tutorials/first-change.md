---
title: Make your first change
description: From a clean copy of the repository to a green test, through a red one you cause and undo yourself.
---

# Make your first change

In this tutorial, you run a test of Conexus, break the code it covers, watch the test fail and then
make it pass again. At the end, you have a copy of the repository that installs and runs, and you
know the command that checks your work before you push it.

The tutorial needs no database, no secret and no outside service.

## Before you start

You need:

- Git, with access to the `AI-Conexus/conexus` repository on GitHub, and your name and email set
  with `git config --global user.name` and `git config --global user.email`, because step 5 makes a
  commit.
- Node, at the version that the repository's `.nvmrc` file names.
- pnpm, at the version that `packageManager` names in the repository's root `package.json`.

[How to run it](../../knowledge/start/run.md) lists every command of the repository.

## 1. Get the code

Clone the repository and enter it:

```bash
git clone https://github.com/AI-Conexus/conexus.git
cd conexus
```

## 2. Install the packages

Switch to the Node version of `.nvmrc`. With nvm, run this in the `conexus` folder:

```bash
nvm use
```

Install every package of the repository, at the versions of the lockfile:

```bash
pnpm install --frozen-lockfile
```

The last line starts with `Done in`.

## 3. Make a branch

Your work goes on a branch of its own, never on `main`:

```bash
git switch -c first-change
```

## 4. Run a test

The test you run is `packages/app-sdk/src/client.test.ts`. It checks the code that an app imports to
call its own server. Run it with the command that checks your work before a push:

```bash
pnpm run check:local packages/app-sdk/src/client.test.ts
```

The command runs the repository's light checks first and then the test file. The end of the output,
shortened here, lists each test with a check mark and finishes green:

```text
check-local: tests packages/app-sdk (test)
✔ a chamada devolve a saída conferida (19.915053ms)
✔ a falha do app vira CallFailed com o código e a frase em português (1.944497ms)
✔ sem resposta do app, ou resposta que não é dele: UNREACHABLE (0.618068ms)
✔ uma saída fora do Zod do cliente: OUTPUT_INVALID (0.313234ms)
✔ toda falha do contrato tem a sua frase (0.234212ms)
✔ quem chama e a frase do papel (1.449449ms)
✔ a recusa da plataforma recarrega a página (2.794029ms)
ℹ tests 7
ℹ pass 7
ℹ fail 0

check-local: 9 steps over 0 changed files
check-local: green; the full typecheck and the suites are CI’s
```

The times differ on your machine. The test names are in Portuguese, as most tests of the repository
are.

## 5. Break one line

Open `packages/app-sdk/src/client.ts` and find the function `can`. It says whether a person who uses an
app holds a role:

```ts title="packages/app-sdk/src/client.ts"
export function can(access: CallerAccess, role: string): boolean {
  return access.kind === 'BUILDER' || access.role === role
}
```

Change `access.role === role` to `access.role !== role`, and save the file.

`check:local` reads only committed work, so commit the change:

```bash
git commit -am "Break the role check on purpose"
```

## 6. Watch the test fail

Run the same command again:

```bash
pnpm run check:local packages/app-sdk/src/client.test.ts
```

This time the command also checks the types of `packages/app-sdk`, because a file of it changed. Then
the test of roles fails, and the command ends red. These lines are among the last ones:

```text
✖ failing tests:

test at src/client.test.ts:84:1
✖ quem chama e a frase do papel (3.246747ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:

  false !== true

check-local: 10 steps over 1 changed files
check-local: RED tests packages/app-sdk (test): exit 1
```

Line 88 of the test file expects that a person with the role `gerente` holds the role `gerente`.
Your change made `can` answer `false`.

## 7. Undo the change

Revert your commit, so that the code is as it was:

```bash
git revert --no-edit HEAD
```

Run the command a last time:

```bash
pnpm run check:local packages/app-sdk/src/client.test.ts
```

The output ends green again, with `check-local: 9 steps over 0 changed files` and
`check-local: green`. It counts no changed file, because after the revert your branch has the same
files as `main`.

## 8. Clean up

Go back to `main` and delete the branch:

```bash
git switch main
git branch -D first-change
```

## What you did

You installed Conexus, ran one test file with `pnpm run check:local`, broke the code it covers and
saw the test catch it. Every change you push passes the same command first, with the test files the
change touches.

If a step shows something else, compare your Node and pnpm versions with `.nvmrc` and with `packageManager` in
`package.json`, and then
read [how to run it](../../knowledge/start/run.md).
