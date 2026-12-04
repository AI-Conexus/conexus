---
description: Build an app on your computer with Claude Code and the Conexus skills; publishing from there is not possible yet.
---

# Build an app in Claude Code with the Conexus skills

The `packages/app-authoring` folder is a Claude Code plugin. It carries the same skills that the
Builder reads (`conexus-app-plan`, `conexus-app-build` and `conexus-app-screens`) and an app's
starter template. Use this guide to make an app on your computer. Publishing from there is not
possible yet.

## Prerequisites

You need the repository cloned, Node 24 and Claude Code.

## Steps

1. Copy the starter template to a new folder, outside the repository:

   ```sh
   cp -r <repository>/packages/app-authoring/starter ~/meu-app
   ```

2. Install the packages in the new folder:

   ```sh
   cd ~/meu-app && npm ci
   ```

3. Open Claude Code in that folder, with the plugin:

   ```sh
   claude --plugin-dir <repository>/packages/app-authoring
   ```

4. Ask for the app, for example "a CRM for the sellers". Claude Code shows the skills with the name
   of the plugin, such as `conexus-app-authoring:conexus-app-plan`. It asks questions, shows the plan
   and waits for your approval before it changes the app.

## Check that it worked

Check that `npm run check` passes. To see the app, run `npm run dev` and open the address that the
terminal shows.

The app shows example data and does not keep what you type: what changes is gone when you reload the
page. The development server does not apply the security policy that a published app gets, so an app
that works here can still have something that the policy blocks.

To check the plugin without opening a conversation:

```sh
claude plugin validate <repository>/packages/app-authoring
claude --plugin-dir <repository>/packages/app-authoring plugin details conexus-app-authoring
```
