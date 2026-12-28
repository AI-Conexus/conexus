---
title: Glossary
description: The words of Conexus, one meaning each, with the words to avoid.
---

# Glossary

One word, one meaning. _Avoid_ lists words we do not use for that meaning. `(open)` marks a name
the founder has not settled. A word in `code` is an identifier that keeps its old spelling.

## The product

**Conexus**: The whole product: the web app, the server, the edge and the data tasks. Screens, code
and documents still say "Hub" for parts of it.
_Avoid_: Hub.

**Web app**: The screens of Conexus that run in the browser, for the people who prepare a company and
who build.
_Avoid_: Hub, dashboard, studio.

**Server**: The one program behind the web app: it serves the API and runs the agents.
_Avoid_: Hub, backend.

**Platform**: What comes with every Solution and is not sold alone: identity, companies, Projects,
publishing, the edge and metering. Metering is not built yet.
_Avoid_: core, Hub. Never a name for the whole product or for the AWS base stack.

**Solution**: One of the three products sold on the Platform: Data & Context, Agents or Apps.
_Avoid_: module, plan.

**Data & Context**: The Solution that owns the access contract, by which agents and apps describe,
read and act on company data.

**Agents**: The Solution that puts AI to work on a company's context.

**Apps**: The Solution that turns a company's processes into apps built by conversation.

**Operator console**: Where the operator manages client companies and watches the installation.
`/operations` in addresses; the screens and code say "Central".
_Avoid_: Central, Operations Central, admin console.

## People and access

**Company**: One client of Conexus, with its people, connections, data and apps.
_Avoid_: client, tenant, organization, workspace. `/api/clients` keeps its path.

**Person**: One human with an account.
_Avoid_: user (except the sign-in library's `user` table).

**Member**: A person in a company.
_Avoid_: collaborator.

**Role**: What a member may do in a company: owner, admin, developer or member.
_Avoid_: profile, level.

**Group**: A named set of a company's members that receives grants.
_Avoid_: team (the library's `team` table).

**Operator**: The person the installation marks as its administrator. Never a role in a company.
_Avoid_: super admin, Conexus admin.

**Invitation**: How a person gets an account. The first operator is the exception, created by a
server command.
_Avoid_: sign-up.

**Grant**: What a company allows a person, a group or everyone to use. A grant only adds.
_Avoid_: permission entry, policy.

**Action**: A named thing a role may do, declared by an API operation.
_Avoid_: permission.

## Connecting systems

**System**: Software a company already uses, such as an ERP or a CRM.
_Avoid_: provider (that is who authorizes), integration.

**Connector**: The one definition of a system: sign-in, operations and tables.
_Avoid_: integration, plugin.

**Connector SDK**: The package a connector is written on. Code and documents still say "kit".
_Avoid_: kit, connector kit, Factory.

**Connector catalog**: The set of connectors that ship with Conexus.
_Avoid_: kit, catalog (alone).

**Connection**: A company's authorized link to one system through a connector.
_Avoid_: link, integration, source (for the link).

**Source**: The system a sync reads from.
_Avoid_: origin.

**Live call**: A read or write through a connector while someone waits.
_Avoid_: action, door.

**Executor**: The one server part that performs a connector operation. Some documents say "door" for
the ways into it.
_Avoid_: door.

## Data

**Lakehouse**: A company's copy of its systems, as Iceberg tables in a cloud storage bucket of its own.
`lake` in identifiers.
_Avoid_: data lake, data warehouse.

**Sync**: The scheduled or manual loading of a connection's selected tables into the lakehouse.
_Avoid_: copy, extraction, replication. `copies` stays as the database schema.

**Run**: One execution of a sync or of a transformation, with a state the server records. On screen
"execução"; the Lab keeps "rodada" for an experiment; some code says "round".
_Avoid_: round, job.

**Transformation**: A versioned, approved step that builds Silver or Gold tables. `treatment` in the
database, code and screens; `treated` in API paths.
_Avoid_: treatment.

**Bronze / Silver / Gold**: The lakehouse layers: loaded as read, cleaned, and ready for business use.
_Avoid_: raw, staging.

**Selected table**: A source table a person chose to sync. The screens and code say "marked".
_Avoid_: marked table.

**Folder**: The start of a lakehouse table's name, used to group tables, or one a person made, still
empty.
_Avoid_: schema, directory.

**Data catalog**: The list of a company's tables and what each holds.
_Avoid_: catalog (alone).

**Saved query**: A query a person keeps to run again.
_Avoid_: report.

**Ontology**: The approved meaning of a company's data: concepts and rules over the data catalog. Only
its database tables exist today.
_Avoid_: knowledge, brain, semantic layer.

**Concept**: One business term in the Ontology, approved by a person.
_Avoid_: note.

**Proposal**: A change an agent or person suggests, with no effect until a person approves it.
_Avoid_: draft, suggestion.

## Agents

The names in this section stay open until the founder's talk on agents.

**Agent**: An AI that follows instructions and uses tools, with the role of whoever asks.
_Avoid_: bot, AI.

**Agent definition** (open): One agent's name, instructions, model, tools and skills.
_Avoid_: ficha.

**Assistant** (open): The company's conversational agent, not built yet. The screens say "Conexus".

**App Builder** (open): The agent that writes a Project's app.
_Avoid_: Builder (alone).

**Agent Builder** (open): The agent that builds a company's agents and tools, not built yet.

**Tool**: One thing an agent can call.
_Avoid_: function, action.

**Skill**: A folder with a `SKILL.md` an agent loads to learn one task.

**Conversation**: One thread between a person and an agent. `thread` is Mastra's storage word.
_Avoid_: chat, session.

**Sandbox**: The isolated machine where an agent runs code.
_Avoid_: machine.

**Model account**: A company's or person's credential for a model provider.
_Avoid_: provider account.

## Apps

**Project**: The place in a company where one app is built, with its conversations and people.
_Avoid_: workspace.

**App**: A program built for a company inside a Project.

**Version**: One build of an app that the server stores.
_Avoid_: release (that is Conexus's own), deploy.

**Preview**: The address where the latest version runs before publishing.
_Avoid_: test app, staging.

**Publish**: To put a version in front of the app's users. A person does it, never Conexus; the
App Builder's `publish` tool reaches only the preview.
_Avoid_: deploy.

**Dispatcher**: The Cloudflare Worker that routes a browser request to the right app version.
_Avoid_: edge, gateway.

## Evaluation (the Lab)

**Lab**: Where the operator measures agents against datasets. It has no screen yet and runs from a
terminal.

**Dataset** (on screen "conjunto"): A versioned set of questions with their expected answers.
_Avoid_: question set, benchmark.

**Dataset item** (on screen "pergunta"): One question with its expected answer, the ground truth
("gabarito"), and traps.
_Avoid_: case.

**Experiment** (on screen "rodada"): One variant answering a dataset. A comparison ("comparação") is
two experiments side by side; the evals code calls a whole comparison a "round".
_Avoid_: round.

**Variant**: One agent configuration measured in an experiment. `arm` in the evals code.
_Avoid_: arm.

**Trace** (on screen "rastro"): What the agent read, the tools it called and its answer, for one
question.

**Scorer**: What gives one answer its score ("nota"); a judge is a scorer that uses a model.

## Code

**Module**: A server folder that owns one product theme, with its routes, tables, tests and
`index.ts`. Code and documents still say "subject".
_Avoid_: subject, domain, feature (that is the web app's folder).

**Public interface**: What a module's `index.ts` exports. Code and documents still say "door".
_Avoid_: door.

**Guard**: The check that admits or refuses a request before its handler works. The code says
"admission" or "door".
_Avoid_: door, gate.

**API operation**: One route of the API, declared once in the contracts package.
_Avoid_: endpoint, route (in prose).

**Scope**: What a database transaction runs as: a company, an invitation or the operator.

**Release**: A published version of Conexus itself.
