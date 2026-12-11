# The card of a screen

Read only when the step creates or changes a screen.

1. Compare the screen's prototype with the study's captures of today's screen, state by state
   ([study screens](../../conexus-study/references/screens.md)).
2. The parity sheet. For each screen the step builds or changes, the card lists the approved
   prototype captures it follows, by file and prototype address (screen, state, 1366 and 390 px,
   light and dark), and under each capture the elements it draws. Each element names the unit that
   builds it, or says "fica de fora" with the founder's word or the card's decision. A path to the
   prototype's code is no substitute for its capture. The card also carries the box layouts at 1280
   and 390 px, from the two or three of different organisation the study made. Failure: the folders
   card pointed to the prototype's code; the build dropped the panel title, the path and three
   columns, and review and QA passed it. A `DESIGN.md` line that contradicts an approved capture is
   rewritten in that unit.
3. The summary of the `shape` interview, phase 3, becomes the card's screens part.
4. Use `onboard` when the step has a first time, and fill the matrix's "primeira vez" and "sem
   permissão" columns for every screen.
5. A matrix cell that declares "sem detalhe" or "não abre" for something the person sees **must**
   carry the founder's word on his page; without it the cell opens on what the tool keeps (arguments,
   result, error). An early card declared such a row; the build met the card and the person met
   "Usou uma ferramenta", and neither review nor QA could see it.
6. Piece before screen ([design V62](../../../../docs/guides/design.md)): the card lists the
   `components/` pieces each screen uses and the new ones it needs. Each new piece gets its reference
   table row, its showcase entry and its `DESIGN.md` line in the unit of the screen that uses it.
7. Replace, never beside. A unit that rebuilds a screen deletes the screen it replaces, with the
   pieces, texts, routes and tests only it used, in the same commit: no flag, no second route. Run
   a blast radius on each replaced screen first (what else its files, routes, exports and tests
   reach, measured with search and knip; pstack `blast-radius` is one way) and copy what else reads
   it into the unit's blast radius. An old address keeps opening only by the addresses card's
   redirect.
