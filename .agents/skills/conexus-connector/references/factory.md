# The Connector Factory

`pnpm run factory` writes the typed operation files of reads that pinned documentation or a
single-file OpenAPI describes. It is a build-time tool, offline: it never logs in, calls a provider,
writes or decides a product rule. The kit stays the definition. `pnpm run factory --help` says how
each command runs. The path, one stop per step:

1. **Pins file and brief.** You write two JSON files. The pins file fixes each source (repo, 40-character
   commit, path, SHA-256) and each operation's evidence: lines of a narrative page, or the `method` and
   `path` of an OpenAPI file. The brief gives each operation's contract. `factory snapshot` checks the
   pins and prints each operation's evidence digest.
2. **Plan.** `factory plan` binds contract to evidence. An operation with no evidence, held by the
   pins file stays `review` and writes no file. An operation whose next page is a full URL (a body
   field such as `@odata.nextLink`, or the RFC 8288 `Link` header) is ready and renders a typed
   `LINK` operation.
3. **Approval.** The founder's line on the card says "approved at <plan digest>". `factory approve`
   records it with the approver and the current `HEAD`.
4. **Compose.** `factory compose` scaffolds a new connector or copies an existing one into a staging
   folder, writes `operations/<id>.ts` for each ready operation and `factory.manifest.json`, and writes
   `change.diff`. Read the diff first. It refuses a plan edited after its digest, a moved pin, changed
   evidence and a moved `HEAD`.
5. **Publish.** `factory publish` writes the generated files and the manifest into
   `packages/connectors/src/<id>/` if `HEAD` and the live files are as composed.
6. **Wire by hand.** `definition.ts`, `operations/index.ts`, `fake.ts`, the recordings and the skill
   are never generated: wire each operation in, record its answers ([add](add.md) step 4), write the skill.
7. **Report.** `factory report` lists each operation's evidence link and lines, the diff, the staged
   test's conformance and each `.invalid` line `catalog.test.ts` still lists. The Factory marks with
   `.invalid` the values no source gave: how the provider says a key ended and a cursor's age. Fill
   those lines from the provider's page, then register the connector ([add](add.md) step 9).

Live proof is the second gate ([add](add.md#the-two-gates)). A change to a connector in use:
[changes](changes.md#a-connector-the-factory-writes).
