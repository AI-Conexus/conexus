---
title: Glossary
description: The words of Conexus, each defined in one or two sentences with a link to the page that owns it.
---

# Glossary

The words this documentation uses for Conexus, in alphabetical order. Each entry links to the page
that owns the subject. Where the Hub's screens show the word in Portuguese, the line "On screen"
gives the exact text.

## Agent Builder

The agent that builds a company's agents and tools. A tool it writes is code it wrote and tested,
beside a tool that reads one connection. Owner: [the vision](/VISION.md).

On screen: "Conexus em Agentes", in the record of data reads.

## Agents

The Solution that puts AI to work on a company's context: it asks, analyses, automates and
writes. Owner: [the vision](/VISION.md).

## App

A program that the Builder, or a person who writes code, makes for a company inside a
[Project](#project). The Hub stores each [version](#version), and one Worker on Cloudflare runs each
version. Owner: [apps and the Builder](../knowledge/apps/overview.md).

## Apps

The Solution that turns a company's processes into screens, built by talking to the
[Builder](#builder). Owner: [the vision](/VISION.md).

## Assistant

The company's conversational agent, which answers with the role of the person who asks. Its door
to the connectors is built, and no code calls it yet. Owner:
[live calls through connectors](../knowledge/connectors/live.md).

On screen: "Conexus em Conversas", in the record of data reads.

## Builder

The coding agent that writes a Project's [app](#app). It runs inside the server program on Mastra,
with one E2B machine for each Project. Owner: [the Builder](../knowledge/apps/builder.md).

On screen: "Construir", the Project's entry where a person builds the app.

## Central

The Operations Central: Conexus's own side of the Hub, with the record of client companies. Only
the [operator](#operator) uses it. Owner: [the Central](../knowledge/platform/central.md).

## Company

One client of Conexus, with its people, connections, data and apps. A company never reads another
company's rows. Owner: [access](../knowledge/access/overview.md).

On screen: "empresa", as in "Sua empresa".

## Connection

A company's link to one of its systems through a [connector](#connector): pasted keys or an
authorization at the provider, which the Hub seals. Owner:
[connectors](../knowledge/connectors/overview.md).

## Connector

The one definition of a system, such as an ERP or a CRM, in the [kit](#kit). The Hub's live calls
and the copies to the [lake](#lake) both use it. Owner:
[connectors](../knowledge/connectors/overview.md).

On screen: "Fontes", in Dados, the place where a company links its systems.

## Copy

A run that reads a connector's tables and writes the rows into the company's [lake](#lake). It
runs as a task on AWS Fargate, on a clock or by hand. Owner:
[the lakehouse](../knowledge/lakehouse/overview.md).

On screen: "Bronze", the layer of copied tables.

## Data & Context

The Solution that owns the access contract: every agent and every app reaches a company's data only
through it. Owner: [the vision](/VISION.md).

On screen: "Dados".

## Dispatcher

The Worker on Cloudflare that receives a browser request for an app and routes it to the right
[version](#version). Owner:
[the app contract and the dispatcher](../knowledge/apps/app-contract-and-dispatcher.md).

## Door

The one entry that a caller goes through to reach a subject or a package, which admits the caller
or refuses it. For example, identity's doors admit a person before a company's data is read. Owner:
[Conexus from the inside](../knowledge/start/index.md).

## Ficha

The settings of one agent: its name, instructions, tools and model. Owner:
[the vision](/VISION.md).

## Grant

What a company allows a person, one of the person's groups or the whole company to use of a
connection or of the lake. A grant only adds. Owner:
[permissions](../knowledge/access/permissions.md).

## Hub

The part of the server program that owns companies, people, connectors, data and apps, and serves
the screens where people manage them. Owner: [Conexus from the inside](../knowledge/start/index.md).

## Kit

Two packages: `@conexus/connector-sdk`, the core a connector is written on, and
`@conexus/connectors`, with one folder for each system. It is the only definition of a
system, and it can be a layer over open-source code. Owner: [the connector kit](../knowledge/connectors/kit.md).

## Lake

Each company's copy of the systems it connects, kept on AWS as Iceberg tables. The documentation
also calls it the lakehouse. Owner: [the lakehouse](../knowledge/lakehouse/overview.md).

On screen: "Lake", after the name of a connection; "Lakehouse", the title of the block on a client's page in the Central.

## Live call

A read or a write made through a [connector](#connector) while someone waits, through the Hub's one
executor. Owner: [live calls through connectors](../knowledge/connectors/live.md).

## Ontology

The meaning of a company's data, on top of the catalog, made of concepts and rules a person
approves. On `main`, its subject holds only its tables. Owner:
[the ontology decision](decisions/memory/0064-company-ontology-in-hub-tables-by-approved-proposals.md).

## Operation

One route of the Hub's API, declared once with `defineOperation` in `@conexus/contracts` and read by
both the screen and the server. Owner: [the Hub's API](../knowledge/platform/hub-api.md).

## Operator

The person the installation marks as its administrator. The operator uses the [Central](#central),
and is a fact of the installation, not a [role](#role) in a company. Owner: [permissions](../knowledge/access/permissions.md).

## Platform

What comes with every Solution and is not sold alone: identity, companies, Projects, publishing, the
edge and metering. Owner: [the vision](/VISION.md).

## Preview

The test address where a Project's latest [version](#version) runs before it is published. Owner:
[apps in the Hub](../knowledge/apps/hub-apps.md).

On screen: "Prévia".

## Project

The place in a company where one [app](#app) is built, with its conversations, its people and the
connections released to it. Owner: [apps in the Hub](../knowledge/apps/hub-apps.md).

On screen: "Projeto".

## Role

What a member may do in a company: one of `owner`, `admin`, `developer` and `member`. Owner:
[permissions](../knowledge/access/permissions.md).

On screen: "Papel", with the four roles shown as "Dono", "Administrador", "Desenvolvedor" and
"Membro".

## Scope

What a database transaction runs as: a company, an invitation or the operator. The scope picks a
Postgres role, and row policies read its ids. Owner:
[Conexus from the inside](../knowledge/start/index.md).

## Skill

A folder with a `SKILL.md` file that an agent loads to learn one task, in the
Agent Skills format. Agents that work on this repository load the skills
in `.agents/skills/`. Owner: [app authoring](../knowledge/apps/app-authoring.md).

## Solution

One of the three products Conexus sells on the [Platform](#platform):
[Data & Context](#data--context), [Agents](#agents) and [Apps](#apps). Owner:
[the vision](/VISION.md).

## Subject

A folder of the server that holds one product theme: its routes, tables, tests and an `index.ts`.
Owner: [add a subject to the Hub](how-to/add-a-subject.md).

## Version

One build of an [app](#app) that the Hub stores. The Hub sends a version to the
[Preview](#preview) and publishes it. Owner: [apps in the Hub](../knowledge/apps/hub-apps.md).

On screen: "Versão".
