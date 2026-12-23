---
name: conexus-connector
description: "The Conexus pattern for connectors: what a connector is, the one-source rule, the connector kit piece by piece with the reference each piece follows and where Conexus differs, the live path through the Hub, the lake path the card plans, the steps to add a connector, the review checklist and the known gaps. Use whenever a task adds, rebuilds, changes, studies, scopes or reviews a connector, an operation, a login, a write, a connector skill, a double or anything in a connector package (`packages/connector*`), even when the task does not say connector."
---

# Connector

## When to use

Any study, card, build or review that touches a connector or the kit. Load it beside the stage
skill ([`conexus-build`](../conexus-build/SKILL.md), [`conexus-review`](../conexus-review/SKILL.md)
or the others); it carries the pattern, the stage skill the method.

## What a connector is

A connector is one value of `defineConnector` in `packages/connectors/src/<id>/`: the login, the
operations, the writes, the double and the written part of the skill of one system. The Hub runs
every connector through one executor ([0056](../../../docs/decisions/connectors/0056-connectors-kit-and-one-executor.md)),
so a new connector adds a folder and one registration, and no Hub code.

**One source.** The kit is the only place that names a provider
([security S36](../../../docs/guides/security.md),
[0069](../../../docs/decisions/connectors/0069-connectors-one-source-the-kit.md)). A provider's id, route,
field, error code or limit never appears in `apps/server`, `apps/web` or a prompt. The live calls
and the lake copy read the same definition
([0071](../../../docs/decisions/connectors/0071-connectors-kit-live-copies-singer.md)); Python never
redeclares a system ([0074](../../../docs/decisions/lakehouse/0074-python-for-extraction-in-apps-extraction.md)).

**What is fixed.** Operation ids and the answer `{ linhas, temMais }` are a contract read in five
places ([live](../../../knowledge/connectors/live.md)). The founder kept them on 2026-11-24: "Okay, vamos manter então
e continuar o desenvolvimento". Never rename an id or reshape the answer.

## The native rule

A connector's rule rests on what is native to the system and on its official document, with the link.
What one client's base shows (custom fields, triggers, settings, counts) is a measurement, never the
rule. When no document guarantees a behaviour, choose the safer way and say so.

Before a table or list goes to the lake, answer
[four questions](references/lake.md#before-a-table-goes-to-the-lake) about it.

## Your first connector

First classify the source in [sources](references/sources.md): a way not built is a stop. Start
with `pnpm run new-connector <id> "<Name>"`, never by copying another system's folder. Then, in the
order of the work, each with its step in [add](references/add.md):

1. Make the folder (step 1).
2. Add it to `CONNECTORS` (step 9). Restart a Hub you already run
   ([run](../../../knowledge/start/run.md)) and open Integrações; without one, the
   conformance is the check.
3. Put in the real login and routes (steps 2 and 3), and get the system's app keys (step 10).
4. Record the real answers (step 4).
5. Replace what `catalog.test.ts` still lists (steps 5 to 8).
6. Declare its tables for Dados (step 6): [tables](references/tables.md).
7. Check it and open the pull request.

## Read in this order

1. [sources](references/sources.md): the source type, our example for each need, how to ask.
2. [kit](../../../knowledge/connectors/kit.md): each kit piece, its reference and the difference.
3. [live](../../../knowledge/connectors/live.md): the executor, who calls it, writes, and where the operation ids are kept;
   the [overview](../../../knowledge/connectors/overview.md) says what a connector is and its two paths.
4. [lake](references/lake.md): what a table needs proved, and whole or by date.
5. [sync strategies](references/sync-strategies.md): which read by date, and how a deleted row leaves.
6. [tables](references/tables.md): each field of a declaration and its test.
7. [passes](../../../knowledge/lakehouse/passes.md): what a copy pass keeps and removes.
8. [add](references/add.md): the steps to add a connector.
9. [checklist](references/checklist.md): what a review applies.
10. [gaps](references/gaps.md): what the kit lacks, and where each piece gets built.
11. [changes](references/changes.md): what a running copy sees when a connector in use changes.
12. [factory](references/factory.md): reads written from pinned sources.
13. [database](references/database.md): a system read through its database, and how the copy reaches it.

A build reads 1 to 3 and 8, and 4 to 7 when the card declares tables, 11 when the connector is
in use, 12 for reads from pinned sources. A review reads 9 and the parts it names. A study or card reads 1 and 10 first.

## Rules that decide most cases

- For each lake table, choose its read mode and delete strategy from
  [sync strategies](references/sync-strategies.md).
- For what the template lacks, copy the example [sources](references/sources.md) names for the need.
- Record every provider shape from the real service with invented values; never type one
  ([testing T29](../../../docs/guides/testing.md), [security S40](../../../docs/guides/security.md)).
- A credential is `EXCLUSIVE` until a measurement proves it `SHAREABLE`
  ([0077](../../../docs/decisions/lakehouse/0077-how-a-credential-reaches-the-copy-task.md)).
- A write declares what only its provider knows
  ([0062](../../../docs/decisions/connectors/0062-a-write-declares-its-provider-facts.md)). Whether it asks a
  person first is the agent tool's native `requireApproval` (below).
- Each text a person reads that the connector declares (category, summary, subjects, labels,
  descriptions, a login field's help) is written in `pt-BR` and `en`
  ([web W37](../../../docs/guides/web.md); the kit takes both from #2049 on). Ids, the system's
  name and lake names never change by language.
- A piece the kit lacks enters with the first connector that needs it, in the kit and named for no
  provider ([gaps](references/gaps.md)).

## Approval of a write tool

The first agent write tool is born with these rules (founder, 2026-11-30):

- Approval is Mastra's native `requireApproval` in the tool's `createTool` definition.
- A write tool is born with `requireApproval: true`; Mastra's own default is `false`. Whoever builds
  the app or the agent may set it `false`, and the tool then runs at once.
- No platform policy sits over that choice: no rule by group, no approval screen of Conexus's own.
- Its tests show both: by default the call waits for approval; with `false` it runs.

This does not hold in an `AgentController` with `yolo: true`: at `@mastra/core` 1.86.0 the
controller approves the paused call by itself (run on 2026-11-30). An agent that writes runs as a
plain `Agent`, or under `yolo: false` with the session's rule per tool
(`session.permissions.setForTool`). Read the installed `reference-tools-create-tool.md` before
building it.

## What the Hub never holds

- A provider's name, route, field, code or limit (S36). A Hub branch on a connector id is a defect:
  move the fact to the definition as data.
- A provider's write fact (0062), or a typed shape of an answer: the operation's `output` owns it.
- A second reader of the number: `wire.ts` reads through `parseJson` only.

## Stop and ask

Stop on each case of [sources, part 3](references/sources.md#3-when-to-stop-and-how-to-ask): a way
not built, a kit piece no card names, an unmeasured credential class treated as shareable, a
provider fact the Hub would need, a recording that needs the founder's access. Stop means no more
code: open that part's request and report it to whoever runs the stage.
