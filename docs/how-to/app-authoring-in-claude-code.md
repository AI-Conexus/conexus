---
description: Build an app on your computer with Claude Code and the Conexus skills; publishing from there is not possible yet.
---

# Construir um app no Claude Code com as skills do Conexus

A pasta `packages/app-authoring` é um plugin do Claude Code. Ela leva as mesmas skills que o
Construtor lê (`conexus-app-plan`, `conexus-app-build` e `conexus-app-screens`) e o modelo inicial
de um app. Use este guia para fazer um app no seu computador. Publicar daqui ainda não é possível.

Você precisa do repositório clonado, do Node 24 e do Claude Code.

1. Copie o modelo inicial para uma pasta nova, fora do repositório:

   ```sh
   cp -r <repositório>/packages/app-authoring/starter ~/meu-app
   ```

2. Instale os pacotes na pasta nova:

   ```sh
   cd ~/meu-app && npm ci
   ```

3. Abra o Claude Code nessa pasta, com o plugin:

   ```sh
   claude --plugin-dir <repositório>/packages/app-authoring
   ```

4. Peça o app, por exemplo "um CRM para os vendedores". O Claude Code mostra as skills com o nome do
   plugin, como `conexus-app-authoring:conexus-app-plan`. Ele faz perguntas, mostra o plano e espera
   a sua aprovação antes de mudar o app.

5. No fim, confira que `npm run check` passa. Para ver o app, rode `npm run dev` e abra o endereço
   que aparece no terminal.

O app mostra dados de exemplo e não guarda o que você digita: o que muda some quando a página é
recarregada. O servidor de desenvolvimento não aplica a política de segurança que um app publicado
recebe, por isso um app que funciona aqui ainda pode ter algo que ela bloqueia.

Para conferir o plugin sem abrir uma conversa:

```sh
claude plugin validate <repositório>/packages/app-authoring
claude --plugin-dir <repositório>/packages/app-authoring plugin details conexus-app-authoring
```
