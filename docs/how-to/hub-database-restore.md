---
description: Take the Hub database back to an earlier minute and check that the Hub returned correctly.
---

# Restore the Hub database

How to take the Hub database back to an earlier minute, in Neon, and check that the Hub came back
correctly. It applies to any restore, for an error or a test. The branch keeps two databases, the
Hub's and the Builder conversations': both go back together to the same minute.

## Steps

1. Choose the minute. Neon keeps only six hours of history on the free plan. Note the time in
   Brasília: Neon shows UTC, three hours ahead.
2. In Neon, open the Hub project, then Backup & Restore.
3. Choose the main branch and the minute, and confirm the restore.
4. Ask Firstmate for a new session secret on the server ([hub-server](hub-server.md), "Session
   secret"). A restored session must not be valid again: with the secret changed, every session ends
   and each person signs in again.
5. On GitHub, in Actions, run "Reiniciar o Hub". It is mandatory after every restore: the passwords
   of the Hub login and the conversations login return to those in the server files, and the
   migrations that the restore undid are applied again.

## Check that it worked

1. Within 2 minutes, sign in to the Hub again. "Último início" is the current time. "Início anterior"
   is the last start that existed before the chosen minute. The starts after that minute are gone.
2. Open the Conversa tab of a Projeto. The conversations started before the minute are there, with
   the messages up to it; those started after it are gone from the list and from the conversations
   database.

## Last step: delete the copy branch

After the check, in Neon, under Branches, delete the copy branch that the restore created: its name
ends in `_old_` and a date. The free plan accepts only ten branches.

## If the page shows an error

If the Hub shows "O banco do Conexus não respondeu" or "Algo deu errado", run "Reiniciar o Hub" again
and wait 2 minutes. If the chosen minute is earlier than the first migration, the running Hub answers
with an error until that restart applies the migrations; then the page returns.

If the error continues after the second restart, stop and tell Firstmate: do not try to fix the
database through Neon.
