# Questions of the engine's orders

An order that seems to need a decision is a fault of the order. Write the question here, stop that order, and take
the next one that does not depend on it. Fable answers; a question that only the founder can answer is passed on.

Form of a question:

```markdown
## <date> · <order id> · <one line>

**The case.** <file, line, what the order says, what was found. A matched entry of the hard block is given by its number only.>
**The options.** <each with what follows from it>
**What the work does meanwhile.** <the stricter reading, or "this order waits">
**Answer.** <empty until answered, then the answer with its date and who gave it>
```

| Date | Order | Question | Who answers | Answer |
|---|---|---|---|---|
| 27 December 2026 | E-15 | May a page link to a view of the moving map? | Fable | Yes, by option (b): 27 December 2026, session eight-countries |
| 27 December 2026 | E-11 | Under which licence are the `summary` texts in `data/` of islam.museum? | the founder | |

## 27 December 2026 · E-15 · May a page link to a view of the moving map?

**The case.** `contracts/maps.md`, section 6a, gives a view an address: `/map/#8/34.5522/38.2695`, and a museum's own form such as `/map/#coast`.
The check `links` refuses both as a link in a page: `fragmentLinks` in `tools/check/built.ts` (line 218) passes over `:~:` and `q=` alone, and
`fragmentProblems` then asks for an element with that id. The order names neither the check nor such a link.
**The options.** (a) The check passes over `<zoom>/<lat>/<lon>` on the page with `data-fills="map"`; the museum's own form stays refused.
(b) It also asks the museum's `readAddress` whether the form is one of its own: a wrong word is then still found. (c) It stays as it is:
no page links to a view, and a view is shared from the address bar alone.
**What the work does meanwhile.** The stricter reading, (c). The check is unchanged, and the reference theme links to `/map/` only.
**Answer.** (b). On the page with `data-fills="map"` a link may lead to `<zoom>/<lat>/<lon>`, with or without `/<group>`, when its numbers lie inside the
bounds of the map, or to a form that the museum's own `readAddress` accepts. A wrong word is still an error, and every other page keeps the old rule.
The rule stands in `contracts/maps.md`, section 6a. Answered by the session eight-countries, 27 December 2026.

## 27 December 2026 · E-11 · Under which licence are the `summary` texts in `data/` of islam.museum?

**The case.** `contracts/im.md` said CC0 of them, and `site/lib/meta.ts` said CC BY-SA 4.0. The files of `amado2k5/islam-museum` can be read both ways. `LICENSE-CONTENT.md` puts `data/` under CC0 1.0 and calls it
"structured facts"; it puts `content/` under CC BY-SA 4.0 and calls it "prose, all languages". `docs/sources-policy.md` says that the museum's own text is CC BY-SA 4.0 and its data CC0. A `summary` is running
text of the museum, and it stands in `data/<class>/<slug>.yaml`. No file names it.
**The options.** (a) CC0, by the folder: the descriptions stay in the main data files, and the sentences on CC BY-SA in `site/lib/licence.ts` and `contracts/im.md` go. (b) CC BY-SA 4.0, because it is prose: then it is also to be
decided whether these records go into data files of their own, as section 1a of `contracts/inscriptions.md` asks of every other text under that licence. A place with a point from OpenStreetMap could then not carry
such a description. In both cases one line in `LICENSE-CONTENT.md` that names `summary` ends the doubt.
**What the work does meanwhile.** The stricter reading, (b), without files of their own: each data file that holds such a text says so in its licence, with the credit. No record of the eight museums has one today; order E-02 brings the first.
**Answer.**
