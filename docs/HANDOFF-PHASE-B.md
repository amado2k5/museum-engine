# Hand-off to phase B

**Phase A ended on 27 December 2026.** Phase B may start from this file. On that day the founder asked for its start, and the
orders E-15 and E-13 are in work (`docs/work-orders/STATE.md`).

Phase A built the shared engine, the design of each of the eight museums, their editorial frames, one thin slice
of each, and a work order for everything else. Phase B does the work orders. This file tells the model that does
phase B where to start, in which order to go, and what it must never do.

The line that the founder pastes to start phase B is the last line of this file.

## 1. Read these first, in this order

1. This file.
2. `docs/plan.md`: where everything is on the machine, and the rules of the ground.
3. `docs/work-orders/README.md`: the ten rules of every order and the form of an order.
4. `docs/engineering/01-pitfalls.md` and `docs/lessons/`: the mistakes that were made before, each with its cure.
5. `docs/engineering/02-architecture.md`: how the engine and a museum fit together.
6. `docs/engineering/03-data-and-ingest.md`: how harvested material becomes records.
7. `docs/engineering/08-editorial-method.md`: how hard history is told.
8. In the museum you work on: `docs/engineering/01-concept.md` to `05-editorial-frames.md`, `decisions.md`, and
   `docs/work-orders/README.md`.

After every compaction of your context, read 1, 2 and 3 again.

## 2. What exists

| Thing | Where | State |
|---|---|---|
| The engine, version `v0.1.5` | `amado2k5/museum-engine` | Checks, generator, search, maps, media, publisher, smoke test, two Workers, graph tools, importer with ledger and gate, editorial tools, registry |
| The design of each museum | `docs/engineering/` and `site/design.json` of each museum | Finished. Change it only through a decision in the museum's `decisions.md` |
| The thin slice of each museum | `main` of each museum | A handful of real records through every layer; every check passes |
| The frames for hard history | `docs/engineering/05-editorial-frames.md` of each museum | Finished. Section 4 holds the sentences that the founder decided on 26 December 2026 (E25) |
| Work orders | `docs/work-orders/` of the engine and of each museum | One file for each order; `STATE.md` says who has which |
| The runbook for going live | `docs/runbook.md` | The founder's steps. You prepare; the founder starts |

**Public addresses.** Since 27 December 2026 the eight museums are live at `https://<slug>.islam.museum`, with their graphs loaded. They stand open
while they are still being filled (decision E34; `opening` in `museum.json`): every page says so, search engines and AI crawlers may read them, and
`check:launch` lets fullness alone wait. Never weaken it further. UAT is closed: every upload goes to the production bucket. The order that
fills a museum takes the field `opening` out.

## 3. The order of the work

1. **The engine's orders first**, because every museum needs them: `docs/work-orders/` of the engine, in the order
   of the table in its `README.md` (five steps; orders of one step may run beside each other), with one exception: E-15
   comes first of all. They build the
   importers of the families of sources from the contracts in `contracts/`, the registry's identifiers and the
   doors on islam.museum. A change of the engine is released as a new tag, and a museum moves to it by changing
   the pin in its `museum.json` in a pull request of its own.
2. **Then one museum at a time through its foundation** (orders `X-01` to `X-09` of that museum, in order). Two
   museums may be in their foundation at the same time only when the machine has room (rule 8 of the orders).
3. **Then that museum's content** (`X-10` and after). These orders may run beside each other; each says which.
4. **Then "ready to open"** (`X-70`, `X-71`), which ends with a message for the founder. You start no deploy.
5. **The order of the museums:** Turkey, Iraq, Syria, then Indonesia, then Pakistan, Yemen, Sudan, Algeria. It
   follows the harvest: read `/Volumes/LaCie/country-museums/HARVEST-STATUS.md` before you start a museum. A museum
   whose state is NOT STARTED gets only its order `X-01` until the state changes.

## 4. Who does what

| Work | Who |
|---|---|
| Large collections of a source | The ground-work session, by its own scripts. Ask it through the mailbox |
| A single page, article or book that an account needs | You, in Chrome on the founder's Mac only, as the README of the museum's orders says ("How a website is opened"). No script against a website |
| Reading a scan (OCR) | You may, with Apple Vision, one book at a time, after the ground-work session has given you the slot |
| Importing, writing, building, checking, pull requests, merges in the engine and the eight museums | You |
| Starting a deploy, a media upload, a graph sync (dry runs included); secrets; accounts; DNS; billing | The founder only |
| Merging into `amado2k5/islam-museum`; anything of Egypt's or Morocco's | The founder only |
| A question that an order leaves open | Nobody decides it for the founder: `docs/work-orders/QUESTIONS.md` |

## 5. What you must never do

- Never weaken, skip or delete a check or a test.
- Never name an organisation of the blocked list, in any language, in any file, commit, test or message. The check
  prints entry numbers only; do not try names against it to learn the list.
- Never show a figurative picture of a prophet or a Companion, a photograph of the dead, the wounded or the
  detained of the modern period, or human remains outside the museum's own rule. Never make an AI picture of a
  real person.
- Never invent a date, a quotation, a page number, an identifier or a citation.
- Never copy a file whose licence is not open, and never keep an original in git.
- Never print, log, commit or ask for a secret. Never open the founder's key folder.
- Never write to a `*-museum-raw` folder, to a ground-work path of a repository, or to Egypt's or Morocco's disks.
- Never run more than one full build at a time, nor more than one Apple Vision job on the whole Mac.
- Never pass a login, a paywall, a CAPTCHA or a bot check, and never let a script open a site that its `robots.txt` closes.
- Never treat an answer of ChatGPT or Gemini as a source. It is a lead: open the document and read it.

## 6. How to land work

1. One order, one branch, one pull request. The title of the pull request starts with the number of the order.
2. Before every push: fetch and merge `main`. The ground-work session commits to the same repositories.
3. Run the commands of the order's "Done when" and put their last lines into the description of the pull request.
4. CI must pass. A red check is repaired at its cause. If you think the check is wrong, stop: that is a question
   for Fable (section 8).
5. An order that its table marks "Second reader: yes" is read by a fresh helper that had no part in it, before
   the merge. Every finding is checked against the files; what holds is repaired.
6. Merge your own pull requests in the engine and the eight museums. Write the order's line in `STATE.md` in the
   same pull request.
7. Never commit a file that starts with `._`, an original scan or picture, or anything from the mailbox folder.

## 7. When you are unsure

Stop that order. Write the question, with the file and the line, into `QUESTIONS.md`. Take the next order that
does not depend on it. Tell the founder at the end of the day's work, in one list.

## 8. Questions that must come back to Fable

Phase B decides nothing of these. Write the question into `docs/work-orders/QUESTIONS.md` of the repository, with
the order, the file and the line, and go on with another order. The founder switches the model back for them.

| Kind | Examples |
|---|---|
| A change of a design | a new page type, a new header word, a colour, a typeface, a signature interaction; anything that changes `site/design.json` or documents `01` to `04` of a museum |
| A new class or kind of record | something that fits none of the classes and kinds of `schema/`; a new predicate; a new flag |
| A contested page that fits no frame | a subject of painful or disputed history that `05-editorial-frames.md` does not name, or names without the sentences you need; any page that would have to name a party that the frames leave unnamed |
| A failed check that needs a decision | a check that fails on correct work; a hard-block match that you think is false (give the entry number, never the name); a licence that no class covers; a picture that the review rules do not settle |
| A source that the harvest does not have | ask the ground-work session through the mailbox; if it says no, look for it in Chrome; if that fails too, the question is the founder's |

## 9. The state of every museum at the end of phase A

Every museum stands on engine `v0.1.5`. The harvest state is the one of 27 December 2026 and changes: read
`/Volumes/LaCie/country-museums/HARVEST-STATUS.md` before you start a museum.

| Museum | Harvest | Records | Framed pages that two readers signed | One to learn from | Orders |
|---|---|---|---|---|---|
| Turkey | GROWING | 120 | 10 | the exchange of populations of 1923 | 58 |
| Iraq | GROWING | 86 | 7 | the attack on Halabja | 63 |
| Syria | GROWING | 81 | 5 | the war since 2011 | 60 |
| Indonesia | GROWING | 59 | 3 | Banda in 1621 | 63 |
| Pakistan | GROWING | 71 | 10 | the crossing of the Punjab in 1947 | 62 |
| Yemen | RUNNING | 66 | 4 | the old city of Sana’a since 2015 | 61 |
| Sudan | see the file | 61 | 4 | the baqt and the church of Old Dongola | 59 |
| Algeria | see the file | 74 | 6 | May and June 1945 | 63 |

Together: 489 orders in the museums and 13 in the engine. No order of a museum is taken yet. The signed pages of a museum are listed
in its `content/reviews/pages.json`; a record of a kind that no frame touches needs no line there.

**What waits for the founder, for every museum:** each deploy, media run and graph sync; the first language after English;
whether anybody may write to a library or an institution. **For single museums:** a narrow exception of the hard block for
harmless material, which the founder alone gives (Yemen: one place and two articles; Pakistan: one museum record; Indonesia:
three articles held by the code of a journal, entry 33). Until then it stays out.

## 10. What phase A did not do

**In the engine**

| Gap | What closes it |
|---|---|
| The importers of the large sources are contracts, not code | The engine's orders E-01 to E-14 |
| The moving map in the browser is built (E-15), and no museum shows it yet | Each museum's order for its maps cuts the land and promises the map in `site/promises.json` |
| No door on islam.museum leads to the eight museums | E-20 prepares it; only the founder merges there |

**In every museum**

| Gap | What closes it |
|---|---|
| Few records: phase A made a slice through every layer, not a collection | The orders `X-01` to `X-69` of the museum |
| Few framed pages: phase A wrote examples, each read by two readers. The other subjects of `05-editorial-frames.md` have no page | The museum's orders for hard history, by `docs/engineering/08-editorial-method.md`, sections 9 and 9a |
| The articles are written in English only | The founder names the next language. No order starts a translation before that |
| `check:launch` passes only because fullness may wait (E34), and must not be made to pass by a change of the check | The content orders, then `X-70` and `X-71` |
| `floors.min_nodes` is set from the slice | The last order of each museum sets it from real counts |

**In single museums**

| Museum | Gap |
|---|---|
| Sudan | The uncut font sources of `latin-ext` were trimmed: fetch whole files before a new letter is needed |
| Indonesia | The typefaces lack "ć": the subset `latin-ext` adds it. Until then the name stays without the sign |
| Indonesia | `/about/last-leaf/` names the typefaces and their licence without a link: use `typefaceCredits()` when the page is next opened |
| Syria | Order S-09a names a source on `escholarship.org`: see `schema/closed-sites.json` before you open it |

**What the first readers would still like to see**

These hold no page back. Take them up when the page is next opened, and have it read again, because every change of a text
ends the readers' signature.

| Page | Wish |
|---|---|
| Sudan, Abyei | Cite article 201 for 9 July 2011; say that the administration was dissolved on 21 May 2011 |
| Sudan, the museum in Khartoum | Say that the force was made of older militias |
| Iraq, Halabja | A number for the whole campaign of 1988, with its source |
| Iraq, the Flood | Say that al-Majlisi graded the report as weak |
| Yemen, Saada | Who entered over the border in 2009 |
| Yemen, the Great Mosque | The building works of later times |
| Indonesia, the indigenous beliefs | Who asked for the step of 1969 (Mackowiak, page 10); the teacher who had to resign (decision of the Court, pages 7 and 8); the number for Marapu in 2008 (page 6) |
| Indonesia, the nine saints | What the chronicle was written for (edition of 2022, introduction); the dagger of Sunan Gunung Jati (Muhaimin, page 125) |
| Syria, the census of 1962 | How the rule differed for Christians (CRC/C/SR.361, paragraph 34); "Human Rights Watch found" before the loss of citizenship |
| Syria, the Ismailis | The other villages attacked in 1919, and the groups that helped French troops (Douwes, page 33) |

---

**The line to paste after the model is switched:**

> Read `docs/HANDOFF-PHASE-B.md` in `amado2k5/museum-engine` and do the work orders in the order it gives. Start with
> the engine's orders, then the museum that I name.
