# The editorial method for contested and painful history

26 December 2026. Each museum has its own frames in its `docs/engineering/05-editorial-frames.md`. This document is
the method they share: what a frame is, which labels exist, in which order voices stand, which words the museum's own
voice uses, how the hard block is applied, and who reads a page before it is published. It binds phase B.

## 1. What a frame is

A frame is written before any page on its subject. It states:

1. **The subject and its kind** (section 2).
2. **The agreed core:** the dated facts and counted figures that the sources of all sides accept, or that a UN body
   or a court established. A figure always stands with who counted it, when, and the range where counts differ.
3. **The perspectives:** each with its label from the museum's closed list, and the sources it may be told from.
4. **The order** in which the perspectives stand, fixed and stated on the page.
5. **The words** the museum's own voice uses for this subject, and the words it leaves to the people who use them.
6. **What is not shown and not said:** pictures, names, places, details.
7. **The way out:** the calmer page that the last line of the page leads to.

A page on a framed subject may hold nothing that its frame does not provide for. A subject that fits no frame goes
back to Fable (the handoff's list of questions).

## 2. The kinds of frame

| Kind | What it is for | Shape of the page |
|---|---|---|
| A. A painful event | A massacre, a deportation, a famine, a coup, a siege | The agreed core, then the labelled perspectives, then how it is remembered |
| B. A contested land or status | A border, an occupation, a claim | The status as each party and the UN state it; every map carries the same note |
| C. A war that has not ended, or whose parties the hard block covers | Yemen since 2014, Sudan since 2023, Syria since 2011 and others | Dated facts and UN figures only, parties named as section 6 allows, then perspectives; the founder sees the exact sentences first |
| D. A community's own strand | A people or a faith told as its members and scholars describe it | The community's account first on its own page, labelled as its own; the academic account beside it |
| E. Belief and history side by side | A person or an event that scripture, tradition and archaeology each tell | Each account under its label; none is used to correct another |
| F. Difference inside Islam | A succession, a school, a movement | Sunni sources first, then the academic view, then each other view under its label (the commission) |
| G. Collections and remains | Objects taken in colonial times, human remains | The provenance as the holder states it, restitutions, and what is asked for; remains told in words |

Each museum writes one finished example page for each kind that it has.

## 3. The labels

A museum's labels are a closed list in its `schema/perspectives.json`. A page may use only those, and a check
enforces it. Every list is built from these forms:

- `Finding of <a UN body or a court>`: what an inquiry or a judgment established, with its document number.
- `Academic consensus` and `Academic debate`: the second when scholars disagree; then at least two positions are given.
- `Official position of <state>`: from a published statement of that state, dated.
- `<Community>'s own account`: from the community's own published sources.
- `As <tradition> tells it`: for scripture and sacred history.

A label is never a judgment ("the truth", "the myth", "propaganda", "denial"). A position that scholars widely reject
is still given under its holder's label, and the academic label beside it says what scholars conclude and on what
evidence.

## 4. The order

- **Ancient and non-Muslim history:** academic consensus first, then each community's own account.
- **The Islamic era:** Sunni sources first, then the academic view, then every other view.
- **Modern painful history:** the agreed core first. Then findings of UN bodies and courts; then academic work; then
  the official positions of the states involved; then the communities' own accounts. Within each of these two
  groups the order is the one that the museum's frames give for the subject, the same on every page of that
  subject; where the frames give none, it is alphabetical. The page says: "The order of these accounts is fixed and
  says nothing about their weight."
- The museum gives no verdict. Where a verdict exists in law, the page reports it as that court's finding.

## 5. The museum's own voice

- Plain verbs for acts: killed, deported, arrested, bombed, burned, expelled, starved, fled. A number with each where
  one is known.
- **A word that carries a judgment belongs to the one who uses it,** and stands inside that label: genocide,
  massacre, martyr, terrorist, traitor, liberation, occupation, conquest, uprising, rebellion, revolution, regime,
  coup, invasion, pacification, relocation. Where a UN body, a court or a parliament used the word, the page says
  which one, when, and in which document.
- The same holds for the title of an age, the heading of a page and the printed kind of an event: "Sindh in 711
  and 712", not a title with one of those words. The museum's strings and its `schema/periods.json` are checked for
  them.
- No adjectives of feeling: tragic, barbaric, heroic, glorious, shameful.
- A name of a place or a people is the one its people use, with the other names beside it on first mention.
- The dead are counted and, where a published list exists, named from it. A private living person is named only
  where a published source names them in that role.

## 6. The hard block

The rule is islam.museum's, word for word (`docs/agents/content-safety.md` on its `main`): no mention, citation or
material of a listed organisation or its media, in any language, in any record, caption, source title or address.

In a museum of this engine:

- A listed organisation is "an armed group" or "militants". It gets no name, no acronym, no flag, no slogan, no
  leader named as its leader, and no number of fighters from its own claims.
- A source whose title or address names a listed organisation cannot be cited. The writer finds another source for
  the fact, or leaves the fact out.
- **A document of the United Nations or of a court whose title names a listed organisation** is the one case with
  another way, because the founder asks for UN sources on these subjects. It is cited by the body, the date and the
  document number, at an address that does not carry the name, and the title is not given. The citation says so:
  "Human Rights Council, document A/HRC/…, 15 June 2016 (the title is not given here, because it names the group)."
  A UN body whose own name holds such a name is described by what it does and by the resolution that set it up.
  Nothing is quoted from the document that carries the name.
- Where a listed organisation governs a place, the page says "the authorities in <city>".
- A person whose biography islam.museum removed under this rule is not named in any museum.
- **The naming test.** islam.museum's list holds organisations linked to Islam. Other armed organisations of modern
  history are on official lists too, and the founder has not ruled on them. So, until he does, an armed organisation
  of the years since 1900 that is not a state's own force is named only if both of these hold:
  1. it became a state's government, army or legal party, or a state signed a published agreement with it; and
  2. none of the official lists that islam.museum's rule names holds it, and the list of the state on whose land it
     fought does not hold it either.

  An organisation that fails the test, or about which the writer is in doubt, is described and not named. Each
  museum's frames give the describing words. A party is named as a party; its armed wing is not named. The page still
  says what was done, where, when, and to how many.
- **A name that is published cannot be taken back; a name left out can be added in one line** (decision E9). Where a
  museum's frames ask the founder whether a name may be used, the name stays out until he answers.
- **Words that only look like a listed name stay free.** The check matches whole words and keeps islam.museum's list
  of non-matches, and the engine holds, each with a test, the look-alikes that these eight museums meet:
  "Muhamasheen" in Yemen, "crisis", the plain word for "students" in Urdu, Pashto and Persian, "an Islamic state" as
  a common noun. A museum cannot add one in its own files. A new look-alike is a change of the engine with a test,
  and the founder is told of it.
- `check hard-block` reads every record, page, caption, source title and address in every language of the list. It
  prints the file and the line, never the matched name. A hit is repaired by rewriting or leaving out. Nobody adds an
  exception or weakens a pattern: that is the founder's decision alone.

## 7. Pictures

- No photograph of the dead, the wounded or the detained of the modern period. No picture of war as decoration.
- A painful page may show a map, a document, a memorial, a building, a published list of names.
- Human remains: told in words. A picture stands only after a review mark, behind a notice and a blurred preview.
- No figurative picture of a prophet or a Companion, in any tradition's art. The record keeps its text.
- A page with a caution flag gets no preview card with a picture.

## 8. The tension card

Where one fact is read in two ways, a small card states it. It is data, in `content/tensions/<slug>.json`:

    { "question": "…", "agreed": "…", "open": "…",
      "readings": [ { "label": "<a label of the closed list>", "says": "…", "sources": ["<source id>"] } ] }

The kit draws it (`tensionView`); each museum gives it its own look. A card has at least two readings, each with a
source, and no reading is marked as right.

## 9. The second reader

A tool proves only that a sentence stands on its page. It cannot see what a page leaves out. So:

- Every page under a frame is read by a fresh reader with no part in writing it. The reader reads the whole page and
  its sources and answers five questions: Is anything serious left out? Does each perspective stand under the right
  label, in the frame's order? Does the museum's own voice use a word of section 5? Does anything name, quote or
  point to a listed organisation? Does any picture break section 7?
- The reader's name (a model and its role), the date and the answers are written to `content/reviews/pages.json`.
- The check `second-reader` holds each page under a frame to that file: section 11 says how.
- A protective flag is checked a second time by a tool that does not use the flag's own data (decision of Egypt's
  handover).

## 10. What goes to the founder first

Where a country's modern history cannot be told coherently under the hard block, the frame is written with neutral
wording and the founder sees the exact sentences once, before phase B writes those pages. These are: Yemen since
2014; Syria since 2011 and since December 2024; Sudan from 1989 and since 2023; and the armed part of the Kurdish
question in Turkey. The sentences are in each museum's frames, in a section with that title.

## 11. In the engine

- **The lists.** `schema/perspectives.json` of the engine holds the forms of section 3, the orders of section 4 and the
  kinds of section 2. A museum's file of the same name holds `labels`, its closed list, and `frames`: for the id of each
  framed record or story its `frame` (the slug that the record carries in `x.frame`), `kind`, `order` (only where the
  kind may have several), `labels` in their order, `left_to_others` (the words of section 5 for this page) and `way_out`.
- **The text.** `02-architecture.md`, section 5e: the agreed core, then `:: view <label>` for each account.
- **The kit** (`site/kit/frames.ts`): `frameView`, `tensionView` and `quietNotice`; `recordView` gives a framed record
  `frame` and `quiet` in the place of `account`. The museum's template styles them.
- **`museum check frames`**: the labels, their order, the sources of the core and of each account, the words left to
  others in the museum's own voice, and the tension cards. It names a word by its number in the list.
- **`museum check second-reader`**: a line of `content/reviews/pages.json` has `id`, `reader`, `date`, `saw`, `answers`
  (`left_out`, `labels`, `own_voice`, `hard_block`, `pictures`) and `second` (`reader`, `date`). `saw` is the SHA-256 of
  the text that was read; `node tools/check/second-reader.ts <id>` prints the text and the hash. A change of the text
  makes the line stale, and the check fails. A page without a sound line is left out of the build, with no stub at its
  address and no link to it, and out of the graph database, and `museum check:launch` lists it.
- **What no tool sees:** whether two positions stand under `Academic debate`, whether a figure has its counter and its
  range, and whether something is left out. The second reader looks at these.
