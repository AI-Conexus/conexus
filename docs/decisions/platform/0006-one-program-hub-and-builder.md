# 0006. The Hub and the Builder in one program, with checked boundaries

Status: Accepted

## Context

The founder asked whether the Hub and the Builder should be two programs; two studies compared both forms.

## Decision

One program, which mounts the Hub and `@conexus/agents`, where the Builder lives. The package reaches the Hub only through what the host hands it (`BuilderDeps`), and CI refuses an import that crosses: the server package exports nothing, and one program imports another only by name. Basis: purpose: fewer pieces for one person to publish and restore; the way to split stays open.

## Criterion

None written before. Brought from earlier work.

## Result

Two turns of two companies at once peaked at 23.3% of server memory. 148 of 150 cross attempts were refused by admission, 2 earlier by format. One process only was ever run.

## Consequences

A Builder defect can reach the Hub.

## Reopens when

Updates interrupt people; a Builder defect takes the Hub down; server memory passes 70%. Split, if needed, is the same image started in Builder mode.

## State

Brought. Founder, 2026-10-12: "1 A". Rewritten to the shape of today; founder, 2026-11-30: "2. Sim".
