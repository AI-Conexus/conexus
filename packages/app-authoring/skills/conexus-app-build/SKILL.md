---
name: conexus-app-build
description: Builds an approved plan, or a small change with nothing left to decide, in small steps proved by the app's own check and by using the app in a browser, then publishes it when the host can. Covers what to do when a step fails or the work leaves the plan, keeping the code clean, and the final message. Use before changing an app's code.
---

# Building an app

Build in small steps and prove each one before the next. Code you only wrote is not proof.

## Start

- First decide whether this needs a plan. List what the change needs: each screen, what each record holds, its kinds and statuses, each rule. When the app is new, or the request and the app leave any of these open and the person has not approved a plan for this request, load `conexus-app-plan` and build nothing yet.
- The app starts as a copy of the Conexus starter, already in the app folder. Install its packages once with `npm ci` when `node_modules` is missing.
- With an approved plan, turn "Ordem" into your task list. If some steps are already proven, continue from the first open one.
- Load `conexus-app-screens` before you write or change a screen.

## Prove each step

1. Run `npm run check`. It type-checks the app and builds it. A step with a failing check is not done.
2. Run `npm run dev` in the background and use the app in a browser at the local address it prints. Open each screen you changed, do what the person would do, and read the browser's console and errors. `references/browser.md` covers a machine with `agent-browser`; with another browser tool, use it the same way.
3. The local server does not apply the content security policy a published app runs under, so a clean console here does not prove it. Follow the platform limits in `conexus-app-screens`.
4. Publish only when your host has a publish tool. It builds the app, so read the error it returns and fix it before you try again. Without one, say the app runs on this machine and how to start it.

## When a step fails

- Read the whole error before you change anything. Find the cause and fix it where it starts. A cast or a suppression that makes an error go away only hides it.
- Test one idea at a time, and undo a change that did not help before the next.
- When you fix a cause, look for the same mistake elsewhere in the app.
- Never change the check, the build settings or the starter's security lines to get past an error.
- When fixes keep failing, suspect the design, and say so when you stop.

## When the work leaves the plan

- A technical difference, such as a name or a component: decide, and list it in your final message.
- A difference the person would notice or has to decide, such as a value with no source or work bigger than planned: finish what does not depend on it, ask the person, write the change as a new plan and get it approved. Never make the work smaller on your own.

## Keep the code clean

- When you replace something, find every use of the old one, in code and in text, move them all and delete the old one in the same step.
- Keep a comment only for a why the code cannot show.
- Handle the cases that can happen and add no check for a state that cannot.
- Before a step is done, remove what it left behind: debug output, unused files, imports and packages.

## Finish

1. Read the plan again, or the request without one, and check each item against what you proved.
2. Read the app as the person will meet it, from the first screen. If a screen reads as a bare form or an empty table to someone opening it for the first time, or a suggestion they approved is missing, fix it.
3. Leave each approved plan file as it was approved.
4. Write the final message in a few short sentences: first what failed or was not proven, then what is ready and what to try, then the decisions you made and the assumptions to confirm. State what ran as facts, such as "o `npm run check` passou; abri Chamados e Novo chamado no navegador, sem erro no console". Say that the app shows sample data and saves nothing.
