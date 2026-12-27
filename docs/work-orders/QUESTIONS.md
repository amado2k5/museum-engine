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
| 27 December 2026 | E-15 | May a page link to a view of the moving map? | Fable | |
| 2026-12-27 | E-13 | The copy of the contract on the disk of the country builds is older than the one in the repository | Fable | |
| 2026-12-27 | E-13 | A picture record has one key more than the example of section 9.1 | Fable | |
| 2026-12-27 | E-13 | Princeton's 753 lines would pass the gate | Fable | |
| 2026-12-27 | E-13 | The Smithsonian's names of donors and makers have no fact key | Fable | |
| 2026-12-27 | E-13 | Chicago and Wellcome files give no page of the holder | Fable | |
| 2026-12-27 | E-13 | `Probably made in` of the Met with a country and a city | Fable | |

## 27 December 2026 · E-15 · May a page link to a view of the moving map?

**The case.** `contracts/maps.md`, section 6a, gives a view an address: `/map/#8/34.5522/38.2695`, and a museum's own form such as `/map/#coast`.
The check `links` refuses both as a link in a page: `fragmentLinks` in `tools/check/built.ts` (line 218) passes over `:~:` and `q=` alone, and
`fragmentProblems` then asks for an element with that id. The order names neither the check nor such a link.
**The options.** (a) The check passes over `<zoom>/<lat>/<lon>` on the page with `data-fills="map"`; the museum's own form stays refused.
(b) It also asks the museum's `readAddress` whether the form is one of its own: a wrong word is then still found. (c) It stays as it is:
no page links to a view, and a view is shared from the address bar alone.
**What the work does meanwhile.** The stricter reading, (c). The check is unchanged, and the reference theme links to `/map/` only.

## 2026-12-27 · E-13 · The copy of the contract on the disk of the country builds is older than the one in the repository

**The case.** `contracts/objects.md` (merged, #36) and `/Volumes/country-build/work/engine-docs/contracts/objects.md` differ: the older one turns `berlin-muenzkabinett` off and waits for the founder, the newer one turns it on with a cap of 12 (`contracts/objects.md:198`, `docs/decisions.md`).

**The options.** follow the repository; or copy the older file over it.

**What the work does meanwhile.** The importer follows the repository's copy, the order and the decision. Step 3 (copy the contract) was already done on `main`, so nothing was copied.

**Answer.**

## 2026-12-27 · E-13 · A picture record has one key more than the example of section 9.1

**The case.** The example at `contracts/objects.md:488` has no `x.sha256`; the gate adds it to every media record (`tools/ingest/lib/gate.ts:765`). So the records cannot equal the example letter for letter.

**The options.** add the key to the example; or the gate leaves it off (it is what the second reader of a framed page rests on).

**What the work does meanwhile.** The gate is not touched. Every other key of the two records of 9.1 is compared.

**Answer.**

## 2026-12-27 · E-13 · Princeton's 753 lines would pass the gate

**The case.** Section 8 (`contracts/objects.md:457`) says these lines are refused; `Gate.mayUse` (`tools/ingest/lib/gate.ts:634`) lets a line of a class that may only be linked give facts and a link.

**The options.** the importer holds every record whose line may not be copied; or it takes facts from link-only lines, as the gate allows.

**What the work does meanwhile.** The importer holds them and lists them in the report (the stricter way).

**Answer.**

## 2026-12-27 · E-13 · The Smithsonian's names of donors and makers have no fact key

**The case.** `contracts/objects.md:158` asks for `name` "as facts"; the list of fact keys in section 3 has no key for it, and the names are of living and dead persons.

**The options.** a new key (`maker`, `donor`); or leave them out.

**What the work does meanwhile.** Left out.

**Answer.**

## 2026-12-27 · E-13 · Chicago and Wellcome files give no page of the holder

**The case.** Section 3 wants `src[0].url` to be the page at the holder; neither file has one.

**The options.** the address of the manifest line (the holder's programming interface); or an address built from the number.

**What the work does meanwhile.** The address of the manifest line. No address is built.

**Answer.**

## 2026-12-27 · E-13 · `Probably made in` of the Met with a country and a city

**The case.** `contracts/objects.md:233`: a wider place given without a doubt takes `from_place`. With `geographyType` "Probably made in" the words of doubt stand over all the place fields, so it is open whether the country is "given without a doubt".

**The options.** no edge at all; or `from_place` to the wider place.

**What the work does meanwhile.** No edge (the stricter way); the words stand in the fact.
**Answer.**
