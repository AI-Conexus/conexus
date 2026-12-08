# 0077. How a credential reaches the copy task

Status: Accepted (shareable class); Proposed (exclusive class)

## Context

The copy task [0076] uses the company's system for hours; the Hub keeps the sealed credential.

## Decision

- The Hub writes the run's credential to an encrypted parameter, one per run, read only by the
  company's write role and deleted at every close. The seal stays the source.
- Who renews depends on what a renewal kills, a class the kit declares per connector:
  - shareable, it kills nothing: the task gets the credential and renews by itself. Of an OAuth
    login the Hub renews at each round's start and the task gets only the access key (founder, 2026-12-07: "A: só a chave de 1 hora");
  - exclusive, it kills the previous token or refresh: only the Hub renews, and the task asks it.
- A credential is exclusive until measured shareable.

## Criterion

From the 2026-11-20 root-cause study: a shareable credential renews inside the task with no Hub;
no secret appears in the task's description or log.

## Result

Case, the Sankhya, shareable:

- its token ends at 300 s even in use, and two sessions of one user coexist (founder's Sankhya);
- the kit's adapter renewed 4 times inside one copy of the Sankhya double;
- the encrypted parameter does not show in the task's description; an environment variable does.

Case, Agenda Google, shareable: two renewals ended no earlier access key (#1852, 2026-12-07).

**Not proved.** The exclusive class: whether a Mercado Livre
renewal kills the previous token, and how the task asks the Hub. Meltano also hands each field to
the tap as an environment variable; whether that fits security S31 is the method change's.

## Consequences

Each connector's class is data in the kit, never assumed in code.

## Reopens when

A credential measured shareable kills a session after all, a round's reading outlasts its access
key (about one hour), or the parameter store's write quota blocks a start.

## State

Founder, 2026-11-20: "se realmente for o padrão das referências, vamos fazer sim". Exclusive's
channel is his decision, at the second class's study.

[0076]: 0076-a-copy-runs-as-a-fargate-task-ending-by-a-queue.md
